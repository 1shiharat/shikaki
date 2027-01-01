<?php
declare(strict_types=1);
// Match the desktop's UTF-16 length limit without requiring mbstring on shared hosts.
function workText(mixed $value, bool $required = true): string
{
    ensure(is_string($value) && strlen($value) <= 16000);
    $text = preg_replace('/^[\s\x{FEFF}]+|[\s\x{FEFF}]+$/u', '', $value);
    ensure(is_string($text) && (!$required || $text !== ''));
    ensure(preg_match_all('/./us', $text) + preg_match_all('/[\x{10000}-\x{10ffff}]/u', $text) <= 4000);
    return $text;
}

// What somebody recorded as checked. It is their word, and no server can confirm it.
function proofs(mixed $list, int $most): array
{
    ensure(is_array($list) && array_is_list($list) && count($list)>=1 && count($list)<=$most);
    return array_map(function ($proof) {
        ensure(is_array($proof) && count($proof)===2 && in_array($proof['kind'],['testing','diff','capture'],true));
        return ['kind'=>$proof['kind'],'value'=>workText($proof['value'])];
    },$list);
}

function acceptWork(Access $access,string $action,array $input): array
{
    $db=$access->db;
    $actor=$access->actor['id'];
    if ($action==='exchange') {
        $visible=fn($item)=>in_array($actor,[$item['owner'],$item['to'],$item['approver']],true);
        return ['exchange'=>array_values(array_filter($db->page('work','',1000),$visible))];
    }
    ensure(in_array('use',$access->rights,true));
    $id=label($input['id']);
    $item=$db->get('work',$id);
    if ($action==='offer') {
        ensure(!$item);
        $to=$db->get('device',$input['to']);
        $approver=$db->get('device',$input['approver']);
        foreach ([$to,$approver] as $target) {
            ensure($target && !$target['revoked']);
            ensure($access->can('manage',$target['units'][0]??'') || $target['id']===$actor ||
                array_intersect($access->actor['units'],$target['units']) ||
                (!$access->actor['units'] && !$target['units']));
        }
        $packet=$input['packet'];
        ensure(is_array($packet) && count($packet)===10+(isset($packet['artifact'])?1:0)+(isset($packet['evidence'])?1:0));
        if (isset($packet['evidence'])) $packet['evidence']=proofs($packet['evidence'],20);
        if (isset($packet['artifact'])) {
            $doc=$packet['artifact'];
            ensure(is_array($doc) && count($doc)===4 && isset($doc['title'],$doc['language'],$doc['body'],$doc['version']));
            ensure(is_string($doc['title']) && is_string($doc['language']) && is_string($doc['body']));
            ensure(is_int($doc['version']) && $doc['version']>=1 && $doc['version']<=1000000);
            ensure(preg_match('/^[a-z0-9_+.-]{1,32}$/iD',$doc['language'])===1);
            $title=workText($doc['title']);
            ensure(preg_match_all('/./us',$title)+preg_match_all('/[\x{10000}-\x{10ffff}]/u',$title)<=120);
            ensure(strlen($doc['body'])<=128000 && preg_match_all('/./us',$doc['body'])+preg_match_all('/[\x{10000}-\x{10ffff}]/u',$doc['body'])<=32000);
        }
        ensure($packet['version']===1 && $packet['id']===$id && $packet['from']===$actor);
        foreach ([$id,$packet['work']] as $uuid) {
            ensure(is_string($uuid) && preg_match('/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/iD',$uuid)===1);
        }
        foreach (['agent','progress','decisions','unresolved','files'] as $field) {
            $packet[$field]=workText($packet[$field],false);
        }
        $packet['goal']=workText($packet['goal']);
        $item=['id'=>$id,'packet'=>$packet,'owner'=>$actor,'from'=>$actor,'to'=>$to['id'],
            'approver'=>$approver['id'],'state'=>'pending','revision'=>1,'sent'=>time(),'result'=>'','evidence'=>[]];
    } else {
        ensure($item && $item['revision']===$input['revision']);
        switch ($action) {
            case 'accept':
                ensure($item['state']==='pending' && $item['to']===$actor);
                $item['owner']=$actor;
                $item['state']='open';
                $item['accepted']=time();
                break;
            case 'cancel':
                ensure($item['state']==='pending' && $item['owner']===$actor);
                $item['state']='cancelled';
                break;
            case 'deliver':
                ensure($item['state']==='open' && $item['owner']===$actor);
                ensure($input['packet']===$id);
                $item['result']=workText($input['result']);
                $item['evidence']=proofs($input['evidence'],100);
                $item['state']='review';
                break;
            case 'decide':
                ensure($item['state']==='review' && $item['approver']===$actor);
                ensure(is_bool($input['approved']));
                $item['state']=$input['approved']===true?'done':'open';
                break;
            default: throw new DomainException();
        }
        $item['revision']++;
    }
    $db->put('work',$id,$item);
    return ['exchange'=>[$item]];
}
