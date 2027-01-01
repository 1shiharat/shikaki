<?php
declare(strict_types=1);

// Do not cap revocation at the first page of sessions.
function memberRows(Tenant $db,string $kind): Generator
{
    $cursor='';
    do {
        $rows=$db->page($kind,$cursor,500);
        foreach ($rows as $key=>$row) {
            $cursor=(string)$key;
            yield $cursor=>$row;
        }
    } while (count($rows)===500);
}

function forgetDevices(Tenant $db,string $member): void
{
    foreach (memberRows($db,'link') as $hash=>$link)
        if ($link['id']===$member) $db->remove('link',$hash);
    foreach (memberRows($db,'applicant') as $hash=>$row)
        if ($row['member']===$member) $db->remove('applicant',$hash);
    foreach (memberRows($db,'claim') as $hash=>$claim)
        if ($claim['actor']['id']===$member) $db->remove('claim',$hash);
    foreach (memberRows($db,'flow') as $hash=>$flow)
        if (($flow['actor']??null)===$member) $db->discardFlow($hash);
    $db->remove('secrets',$member);
}

function membershipClaim(Tenant $db,array $actor,string $purpose): string
{
    $code=bin2hex(random_bytes(32));
    $db->bind($code);
    $db->put('claim',digest($code),compact('actor','purpose')+['expires'=>time()+3600]);
    return $code;
}

function restoreMember(Access $access,array $input): array
{
    $db=$access->db;
    $id=label($input['id']);
    $member=$db->get('device',$id);
    ensure($access->actor['access']==='owner' && ($input['confirmed']??false)===true);
    ensure($member && $member['revoked'] && $member['access']!=='owner');
    forgetDevices($db,$id);
    $member['revoked']=false;
    $member['connections']=0;
    $member['restored']=microtime(true);
    $db->put('device',$id,$member);
    audit($db,$access->actor,'loginRestore',$id);
    // Enrolled people must prove the same directory identity again.
    return $db->get('assigned',$id) ? [] : ['claim'=>membershipClaim($db,$member,'restore')];
}

function ownerSession(array $org,array $entry): bool
{
    return currentLogin($org,$entry) && (!isset($org['auth']) || isset($entry['epoch']));
}

function transferOwner(Access $access,array $org,array $input): array
{
    $db=$access->db;
    $owner=$access->actor;
    $target=$db->get('device',label($input['id']));
    ensure($owner['access']==='owner' && ($input['confirmed']??false)===true);
    ensure($target && !$target['revoked'] && $target['access']!=='owner');
    $active=false;
    foreach (memberRows($db,'link') as $hash=>$entry) {
        if ($entry['id']!==$target['id']) continue;
        if (ownerSession($org,$entry)) $active=true;
        else $db->remove('link',$hash);
    }
    ensure($active);
    // Only already reserved seats follow the office. Approval still checks the new issuer.
    foreach (memberRows($db,'applicant') as $hash=>$row) {
        if (($row['seat']['issuer']??null)!==$owner['id'] || $row['expires']<=time()) continue;
        $row['seat']['issuer']=$target['id'];
        $db->put('applicant',$hash,$row);
    }
    $db->put('device',$target['id'],['access'=>'owner']+$target);
    $db->put('device',$owner['id'],['access'=>'member']+$owner);
    unset($org['recovery']);
    $db->put('org','root',$org);
    audit($db,$owner,'loginTransfer',$target['id']);
    return ['status'=>'transferred'];
}
