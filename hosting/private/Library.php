<?php
declare(strict_types=1);
function applicable(Tenant $db,array $actor,array $entry): bool
{
    $id=$entry['target'];
    return match($entry['audience']) {
        'all'=>true,
        'accessRole'=>$actor['access']===$id,
        'person'=>$actor['id']===$id,
        'department'=>in_array($id,unitPath($db,$actor),true),
        default=>false
    };
}

function canReview(Access $access,array $entry): bool
{
    if ($access->can('publish')) return true;
    foreach ($entry['origins']??[] as $unit) if ($access->can('publish',$unit)) return true;
    return false;
}

function library(Access $access,string $action,array $p): array
{
    $db=$access->db;
    $actor=$access->actor;
    $uid=$actor['id'];
    if ($action==='propose') {
        ensure(in_array('use',$access->rights,true));
        $raw=$p['artifact'];
        $entry=array_intersect_key($raw,array_flip(['name','version','kind','description','body','permissions','work']));
        $entry['name']=label($entry['name']);
        ensure(in_array($entry['kind'],['skill','tool','plugins','theme','playbook'],true));
        ensure(strlen($entry['body'])<=60000 && $entry['version']>0 && is_int($entry['version']));
        ensure(!preg_match('/(?:password|secret|api[_-]?key|token)["\s]*[:=]|-----BEGIN|:\/\/[^\s\/]+@/i',$entry['body']));
        $values=[$entry['name'],$entry['version'],$entry['kind'],$entry['description'],$entry['body'],$entry['permissions'],$entry['work']];
        $hash=digest(json_encode($values,JSON_UNESCAPED_SLASHES|JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_LINE_TERMINATORS|JSON_THROW_ON_ERROR));
        ensure(hash_equals($hash,$p['hash']));
        $tag=digest(encode([$entry['kind'],$entry['name'],$entry['version']]));
        ensure(!$db->get('tag',$tag));
        $db->put('tag',$tag,['hash'=>$hash]);
        $db->put('release',$hash,$entry+['author'=>$actor['person'],'creator'=>$uid,'origins'=>$actor['units'],'digest'=>$hash,
            'state'=>'review','mode'=>'optional','audience'=>'all','target'=>'','rollout'=>100,'votes'=>[]]);
    } elseif ($action==='publish') {
        $entry=$db->get('release',$p['hash']);
        ensure($entry && $entry['creator']!==$uid);
        $department=$p['audience']==='department'?$p['target']:'';
        ensure($access->can('publish',$department));
        if ($entry['state']==='review') ensure(canReview($access,$entry));
        if ($entry['state']!=='review') ensure($access->can('publish',$entry['audience']==='department'?$entry['target']:''));
        ensure(in_array($p['mode'],['required','recommended','optional','blocked'],true));
        ensure(in_array($p['audience'],['all','accessRole','person','department'],true));
        ensure(is_int($p['rollout']) && $p['rollout']>=0 && $p['rollout']<=100);
        foreach (['mode','audience','target','rollout'] as $key) $entry[$key]=$p[$key];
        $entry['state']=$p['stop']?'stopped':'published';
        $entry['reviewer']=$uid;
        $db->put('release',$p['hash'],$entry);
    } elseif ($action==='feedback') {
        $entry=$db->get('release',$p['hash']);
        ensure($entry && $entry['state']==='published' && applicable($db,$actor,$entry));
        ensure($entry['mode']!=='blocked' && $entry['rollout']>hexdec(substr(digest($uid.$entry['digest']),0,4))%100);
        ensure(in_array($p['rating'],[-1,0,1],true));
        if ($p['rating']===0) $entry['installed'][$uid]=true;
        else $entry['votes'][$uid]=$p['rating'];
        $db->put('release',$p['hash'],$entry);
    }
    $list=[];
    foreach ($db->page('release','',500) as $entry) {
        $applies=applicable($db,$actor,$entry);
        $bucket=hexdec(substr(digest($uid.$entry['digest']),0,4))%100;
        if ($entry['creator']!==$uid && !$access->can('publish') &&
            !($entry['state']==='review' && canReview($access,$entry)) &&
            (!$applies || $entry['state']==='review' || $entry['rollout']<=$bucket && $entry['state']!=='stopped')) continue;
        $entry['eligible']=$applies && $entry['state']==='published' && $entry['rollout']>$bucket;
        $entry['installs']=count($entry['installed']??[]);
        $votes=array_filter($entry['votes']);
        $entry['rating']=$votes?array_sum($votes)/count($votes):null;
        unset($entry['origins'],$entry['installed'],$entry['votes'],$entry['creator'],$entry['reviewer']);
        $list[]=$entry;
    }
    return ['library'=>$list];
}
