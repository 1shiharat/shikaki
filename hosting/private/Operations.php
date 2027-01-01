<?php
declare(strict_types=1);
function visibility(Access $access,array $record): bool
{
    $actor=$access->actor;
    if ($record['scope']==='personal') return $record['author']===$actor['id'];
    if ($record['scope']==='org') return true;
    return in_array($record['unit'],unitPath($access->db,$actor),true) || $access->can('manage',$record['unit']);
}

function auditPage(Tenant $db): array
{
    $items=$db->page('audit','',1000);
    $cursor=$db->get('head','audit');
    $hash=$cursor['hash']??'';
    $valid=true;
    foreach ($items as $row) {
        $expected=$row['hash'];
        unset($row['hash']);
        if ($hash!==$expected || digest(encode($row))!==$expected) $valid=false;
        $hash=$row['prev'];
    }
    $cut=$db->get('auditControl','retained')['hash']??'';
    if (count($items)<1000 && $hash!==$cut) $valid=false;
    return ['history'=>array_values($items),'valid'=>$valid];
}

function operations(Access $access,string $action,array $p): array
{
    $db=$access->db;
    $actor=$access->actor;
    $uid=$actor['id'];
    if ($action==='history') {
        ensure($access->can('audit'));
        return auditPage($db);
    }
    if ($action==='share') {
        ensure(in_array('use',$access->rights,true));
        $kind=$p['kind'];
        ensure(in_array($kind,['conversation','instructions','playbook','policy','schedule','inbox'],true));
        ensure(in_array($p['scope'],['team','department','org'],true));
        $unit=$p['unit'];
        if ($p['scope']!=='org') {
            ensure($db->get('unit',$unit)['kind']===$p['scope'] && visibility($access,$p));
        }
        if ($kind==='schedule'||$kind==='inbox') {
            ensure($p['scope']!=='org');
            foreach (['owner','notify'] as $field) {
                $person=$db->get('device',$p[$field]);
                ensure($person && !$person['revoked'] && in_array($unit,unitPath($db,$person),true));
            }
        }
        $id=uuid();
        ensure(is_string($p['body']) && trim($p['body'])!=='' && strlen($p['body'])<=24000);
        $data=array_intersect_key($p,array_flip(['scope','kind','owner','unit','due','notify','body']));
        $state=$kind==='schedule'?'scheduled':'open';
        $db->put($kind==='schedule'?'schedule':'share',$id,$data+['author'=>$uid,'state'=>$state,'id'=>$id,'created'=>time(),'revision'=>1]);
    }
    if ($action==='resolve') {
        $kind=$p['schedule']?'schedule':'share';
        $item=$db->get($kind,$p['id']);
        ensure($item && visibility($access,$item) && $item['revision']===$p['revision']);
        ensure($item['owner']===$uid || $access->can('manage',$item['unit']));
        if (!empty($p['owner'])) {
            $next=$db->get('device',$p['owner']);
            ensure($next && !$next['revoked'] && in_array($item['unit'],unitPath($db,$next),true));
            $item['owner']=$next['id'];
        } else {
            ensure(in_array($p['state'],['done','failed'],true));
            $item['state']=$p['state'];
            $item['resolved']=time();
        }
        $item['revision']++;
        $db->put($kind,$item['id'],$item);
    }
    $result=[];
    foreach (['schedule','share'] as $kind) {
        foreach ($db->page($kind) as $item) {
            if (visibility($access,$item)) $result[]=$item;
        }
    }
    return ['shared'=>$result];
}
