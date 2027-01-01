<?php
declare(strict_types=1);

// Advance bounded, restartable work under the same tenant lock as ingestion.
function tick(Tenant $db,array $policy): void
{
    $clock=time();
    $cursor=$db->get('cursor','tick')??[];
    if (($cursor['next']??0)>$clock) return;
    $expiry=gmdate('Y-m-d',$clock-86400*max(1,(int)($policy['days']??90)));
    $events=$db->events($cursor['events']??'',32);
    foreach ($events as $id=>$event) {
        if ($event['day']<$expiry) {
            rollup($db,$event,-1);
            $db->forget((string)$id);
        }
    }
    $cursor['events']=count($events)===32 ? (string)array_key_last($events) : '';
    foreach (['invite','claim','oidc','flow','authorization','applicant','schedule'] as $kind) {
        $items=$db->page($kind,$cursor[$kind]??'',16);
        foreach ($items as $id=>$item) {
            if ($kind!=='schedule') {
                if ($item['expires']<$clock || ($item['left']??1)===0) {
                    if ($kind==='flow') $db->discardFlow((string)$id);
                    else $db->remove($kind,$id);
                }
                continue;
            }
            if ($item['due']>$clock || $item['state']!=='scheduled') continue;
            $item['state']='ready';
            $db->put($kind,$id,$item);
        }
        $cursor[$kind]=count($items)===16 ? array_key_last($items) : '';
    }
    $retained=$db->get('auditControl','retained')??['n'=>0];
    for ($n=0;$n<32;$n++) {
        $key=sprintf('%015d',999999999999999-$retained['n']-1);
        $row=$db->get('audit',$key);
        if (!$row || $row['ts']>=$expiry) break;
        $db->remove('audit',$key);
        $retained=['hash'=>$row['hash'],'n'=>$row['n']];
        $db->put('auditControl','retained',$retained);
    }
    $cursor['next']=$clock+10;
    $db->put('cursor','tick',$cursor);
}
