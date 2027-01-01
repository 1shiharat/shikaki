<?php
declare(strict_types=1);
// Dimensions are stable when a counter changes. Keep the incremental and replay paths identical.
function dimensions(array $event): array
{
    return array_diff_key($event,array_flip(['id','duration','cost','tokens','failed','denied','content','retry']));
}

function accumulate(?array $row,array $axes,array $event,int $sign): array
{
    $row ??= $axes + ['calls'=>0,'ms'=>0,'failures'=>0,'denials'=>0,'cost'=>0,'tokens'=>0,'missing_cost'=>0,'missing_tokens'=>0];
    $row['calls'] += $sign;
    $row['ms'] += $sign*($event['duration']??0);
    $row['missing_ms']=($row['missing_ms']??0)+$sign*(int)!isset($event['duration']);
    $row['retries']=($row['retries']??0)+$sign*(int)($event['retry']??false);
    $row['failures'] += $sign*(int)$event['failed'];
    $row['denials'] += $sign*(int)$event['denied'];
    foreach (['cost','tokens'] as $key) {
        if ($event[$key]===null) $row['missing_'.$key]+=$sign;
        else $row[$key]=round($row[$key]+$sign*$event[$key],9);
    }
    return $row;
}

function rollup(Tenant $db,array $event,int $sign): void
{
    $axes=dimensions($event);
    $db->bucket($event['day'],digest(encode($axes)),function($row) use ($event,$axes,$sign) {
        $row=accumulate($row,$axes,$event,$sign);
        return $row['calls']>0 ? $row : null;
    });
}

// A transaction retains the old totals until the last page succeeds.
function rebuild(Tenant $db): int
{
    $db->clearDays();
    $after='';
    $count=0;
    while ($events=$db->events($after,500)) {
        $groups=[];
        foreach ($events as $event) {
            $axes=dimensions($event);
            $key=digest(encode($axes));
            $groups[$key]=accumulate($groups[$key]??null,$axes,$event,1);
            $count++;
        }
        foreach ($groups as $key=>$batch) {
            $db->bucket($batch['day'],$key,function($row) use ($batch) {
                if (!$row) return $batch;
                foreach (['calls','ms','missing_ms','retries','failures','denials','cost','tokens','missing_tokens','missing_cost'] as $field)
                    $row[$field]+=$batch[$field];
                $row['cost']=round($row['cost'],9);
                return $row;
            });
        }
        $after=(string)array_key_last($events);
    }
    return $count;
}

function usageEvent(array $actor,array $policy,array $data): array
{
    $id=label($data['id']??null,96);
    $time=strtotime(label($data['ts']??null));
    ensure($time!==false && $time>=0 && $time<=time()+300);
    foreach (['input','output','duration'] as $key)
        if (isset($data[$key])) ensure(is_int($data[$key]) && $data[$key]>=0 && $data[$key]<=1e12);
    foreach (['retry','failed','denied'] as $key)
        if (isset($data[$key])) ensure(is_bool($data[$key]));
    $axes=[];
    foreach (['provider','model','project','tool','skill','plugin','playbook'] as $key) {
        $value=$data[$key]??'';
        $axes[$key]=label($value==='' ? '?' : $value,256);
    }
    if (isset($data['accountKind'])) {
        ensure(in_array($data['accountKind'],['work','personal','default'],true));
        $axes['accountKind']=$data['accountKind'];
    }
    $price=$policy['prices'][$axes['provider'].'/'.$axes['model']]??null;
    $tokens=isset($data['input'],$data['output']) ? $data['input']+$data['output'] : null;
    $cost=$price && $tokens!==null ? round(($data['input']*$price[0]+$data['output']*$price[1])/1e6,9) : null;
    return ['id'=>$id,'day'=>gmdate('Y-m-d',$time),'device'=>$actor['id'],'person'=>$actor['person'],
        'team'=>$actor['team'],'unit'=>$actor['units'][0]??'','outcome'=>'none','duration'=>$data['duration']??null,
        'retry'=>$data['retry']??false,'tokens'=>$tokens,'cost'=>$cost,'failed'=>$data['failed']??false,
        'denied'=>$data['denied']??false]+$axes;
}

// Only validation failures are local to an event. Storage failures must roll back the batch.
function ingest(Access $access,array $policy,mixed $events): int
{
    if (!is_array($events) || !array_is_list($events)) return 1;
    if (!in_array('use',$access->rights,true)) return count($events);
    $db=$access->db;
    $skipped=max(0,count($events)-100);
    foreach (array_slice($events,0,100) as $data) {
        try {
            ensure(is_array($data));
            $event=usageEvent($access->actor,$policy,$data);
        } catch (DomainException) {
            $skipped++;
            continue;
        }
        if ($db->event($event['id'])) continue;
        $db->record($event['id'],$event);
        rollup($db,$event,1);
    }
    return $skipped;
}

function outcome(Access $access,string $id,mixed $value): void
{
    $db = $access->db;
    $event = $db->event($id);
    ensure($event && $event['device']===$access->actor['id']);
    if (!in_array($value,['coding','testing','reviewing','learning','none'],true)) throw new InvalidArgumentException();
    rollup($db,$event,-1);
    $db->forget($id);
    $event['outcome']=$value;
    $db->record($id,$event);
    rollup($db,$event,1);
}

function report(Access $access, int $days,bool $private): array
{
    $rows = [];
    $db = $access->db;
    foreach ($db->days(gmdate('Y-m-d',time()-86400*$days),gmdate('Y-m-d')) as $row) {
        if (($private || !$access->can('read',$row['unit'])) && $row['device']!==$access->actor['id']) continue;
        foreach (['tokens','cost'] as $key) if ($row['missing_'.$key]) $row[$key]=null;
        $rows[]=$row;
        if (count($rows)>=5000) break;
    }
    $extra = [];
    if ($access->can('manage')) $extra['devices']=array_values($db->page('device', '', 10000));
    if ($access->can('audit')) $extra['audit']=array_values($db->page('audit','',100));
    return ['rows'=>$rows,...$extra];
}
