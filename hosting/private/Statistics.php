<?php
declare(strict_types=1);
const AXES=['org','department','team','person','project','provider','model','tool','skill','plugin','playbook','outcome','day'];

function statistics(Access $access,array $org,array $input): array
{
    $axis=$input['axis'];
    $filters=$input['filters']??[];
    $mine=$input['mine']??false;
    ensure(in_array($axis,AXES,true) && !array_diff(array_keys($filters),AXES));
    $from=strtotime($input['from'].' UTC');
    $to=strtotime($input['until'].' UTC');
    ensure($from && $to>=$from && $to-$from<=86400*366);
    $period=$to-$from+86400;
    $minimum=$mine?1:($org['minimum']??1);
    $db=$access->db;
    $units=$db->page('unit','',10000);
    $allowed=[];
    foreach (['',...array_keys($units)] as $unit) $allowed[$unit]=$access->can('read',$unit);
    $today=gmdate('Y-m-d');
    $dailyFailures=0;
    $dailyActive=[];
    $groups=[];
    $seen=[];
    foreach ($db->days(gmdate('Y-m-d',$from-$period),gmdate('Y-m-d',$to)) as $row) {
        if ($mine ? $access->actor['id']!==$row['device'] : !($allowed[$row['unit']]??false)) continue;
        $unit=$units[$row['unit']]??null;
        $path=$unit['path']??[];
        $departments=array_values(array_filter($path,fn($id)=>$units[$id]['kind']==='department'));
        $row['department']=end($departments)?:'';
        $row['org']=$db->id;
        foreach ($filters as $field=>$value) {
            if ($field==='department' && in_array($value,$departments,true)) continue;
            if (($row[$field]??'')!==$value) continue 2;
        }
        if ($row['day']===$today) {
            $dailyFailures+=$row['failures'];
            $dailyActive[$row['device']]=true;
        }
        $value=$row[$axis]??'';
        if (!isset($groups[$value])) $groups[$value]=['calls'=>0,'failures'=>0,'tokens'=>0,'cost'=>0,
            'ms'=>0,'retries'=>0,'denials'=>0,'people'=>[],'previous'=>[],'prior'=>0];
        $group=&$groups[$value];
        if ($row['day']<$input['from']) {
            $group['previous'][$row['device']]=true;
            $group['prior']+=$row['calls'];
            continue;
        }
        $seen[$row['device']]=true;
        $group['people'][$row['device']]=true;
        foreach (['calls','failures','denials','retries'] as $field) $group[$field]+=$row[$field]??0;
        foreach (['tokens','cost','ms'] as $field) {
            if ($row['missing_'.$field]??false) $group[$field]=null;
            elseif ($group[$field]!==null) $group[$field]+=$row[$field];
        }
    }
    unset($group);
    $results=[];
    $hidden=false;
    ksort($groups,SORT_NATURAL);
    foreach ($groups as $value=>$group) {
        $count=count($group['people']);
        if (!$count) continue;
        if ($count<$minimum) { $hidden=true;continue; }
        $prior=count($group['previous']);
        $group['retained']=$prior>=$minimum?count(array_intersect_key($group['people'],$group['previous'])):null;
        if ($prior<$minimum && $prior!==0) $group['prior']=null;
        unset($group['previous'],$group['people']);
        $name=match ($axis) {
            'department'=>$units[$value]['name']??'',
            'org'=>$org['name'],
            default=>(string)$value
        };
        $results[]=['value'=>(string)$value,'name'=>$name,'active'=>$count]+$group;
    }
    $seats=0;
    if (!$mine) foreach ($db->page('device','',10000) as $device) {
        if (!$device['revoked'] && ($allowed[$device['units'][0]??'']??false)) $seats++;
    }
    $attention=null;
    if (!$mine && !$filters && $axis==='org' && $access->can('manage')) {
        $attention=attention($access,$minimum);
        $attention['failed']=count($dailyActive)>=$minimum && $today>=$input['from'] && $today<=$input['until']?$dailyFailures:null;
    }
    return ['statistics'=>['attention'=>$attention,'rows'=>$results,'hidden'=>$hidden,'inactive'=>$filters||$mine||$hidden?null:max(0,$seats-count($seen))]];
}

function spending(Access $access,array $org): array
{
    $db=$access->db;
    $allocations=$db->page('allocation');
    $units=$allocations?$db->page('unit','',10000):[];
    $day=gmdate('Y-m-d');
    $cache=$db->get('cache','monthly');
    if (($cache['day']??null)===$day) {
        $totals=$cache['totals'];
        $missing=$cache['missing'];
    } else {
        $totals=['root'=>0];
        $missing=[];
        foreach ($db->days(gmdate('Y-m-01'),gmdate('Y-m-d')) as $row) {
            foreach (['root',...($units[$row['unit']]['path']??[])] as $id) {
                $totals[$id]=($totals[$id]??0)+$row['cost'];
                if ($row['missing_cost']) $missing[$id]=true;
            }
        }
        $db->put('cache','monthly',compact('day','totals','missing'));
    }
    $funds=[];
    $path=unitPath($db,$access->actor);
    $stop=false;
    foreach ($allocations as $id=>$allocation) {
        if (!in_array($id,$path,true) && !$access->can('read',$id)) continue;
        $amount=$totals[$id]??0;
        if (in_array($id,$path,true) && $allocation['stop'] && $amount>=$allocation['budget']) $stop=true;
        $funds[]=$allocation+['unit'=>$id,'name'=>$units[$id]['name'],'spent'=>$amount,'unknown'=>isset($missing[$id])];
    }
    return ['spent'=>isset($missing['root'])?null:$totals['root'],'known'=>$totals['root'],'funds'=>$funds,'halt'=>$stop];
}

function attention(Access $access,int $minimum): array
{
    $db=$access->db;
    $uid=$access->actor['id'];
    $pending=0;
    foreach ($db->page('work','',1000) as $work) {
        if ($work['state']==='pending' && $work['to']===$uid ||
            $work['state']==='review' && $work['approver']===$uid) $pending++;
    }
    $reviews=$older=0;
    $latest=[];
    $releases=$db->page('release');
    foreach ($releases as $item) {
        if ($item['state']==='review' && $item['creator']!==$uid) $reviews++;
        if ($item['state']!=='published' || $item['mode']==='blocked') continue;
        $key=$item['kind'].':'.$item['name'];
        $latest[$key]=max($latest[$key]??0,$item['version']);
    }
    foreach ($releases as $item) {
        $key=$item['kind'].':'.$item['name'];
        if ($item['state']==='published' && ($latest[$key]??0)>$item['version']) $older++;
    }
    $inbox=$remaining=$latency=$done=0;
    $owners=[];
    foreach ($db->page('share') as $entry) {
        if ($entry['kind']!=='inbox' || !visibility($access,$entry)) continue;
        $owners[$entry['owner']]=true;
        $inbox++;
        if ($entry['state']==='done') { $done++;$latency+=$entry['resolved']-$entry['created']; }
        else $remaining++;
    }
    $summary=count($owners)>=$minimum?['volume'=>$inbox,'remaining'=>$remaining,'response'=>$done?$latency/$done:null]:null;
    return ['pending'=>$pending,'reviews'=>$reviews,'older'=>$older,'inbox'=>$summary];
}
