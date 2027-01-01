<?php
declare(strict_types=1);
require_once __DIR__.'/LoginFlow.php';
require_once __DIR__.'/MembershipRecovery.php';

function loginSummary(array $org, array $link): array
{
    $auth=$org['auth']??[];
    return ['method'=>$auth['method']??'none','mode'=>$auth['mode']??'approval','days'=>$auth['days']??7,
        'required'=>$auth['required']??false,'until'=>$link['until']??0,'recovery'=>$org['recovery']??0];
}

function currentLogin(array $org,array $link): bool
{
    if (!isset($link['epoch'])) return !($org['auth']['required']??false);
    return $link['epoch']===($org['auth']['epoch']??null) && $link['until']>time();
}

function requireLogin(array $org,array $link,array $actor,string $action): void
{
    if (currentLogin($org,$link)) return;
    ensure($actor['access']==='owner' && ($org['recovery']??0)>time()
        && in_array($action,['loginAdmin','loginTest','loginEnable'],true));
}

// Retain only a reservation for past subjects. It cannot grant a session.
function principal(Tenant $db,string $subject): ?array
{
    $current=$db->get('principal',$subject);
    if ($current && ($db->get('assigned',$current['id'])['subject']??null)!==$subject) {
        // Convert an obsolete forward mapping from an older installation under the tenant lock.
        $db->put('retired',$subject,$current);
        $db->remove('principal',$subject);
        return null;
    }
    return $current;
}

function bindPerson(Tenant $db,string $id,string $subject): void
{
    $previous=principal($db,$subject)??$db->get('retired',$subject);
    ensure(!$previous || $previous['id']===$id);
    $old=$db->get('assigned',$id)['subject']??null;
    if ($old && $old!==$subject) {
        ensure(($db->get('principal',$old)['id']??null)===$id);
        $db->remove('principal',$old);
        $db->put('retired',$old,['id'=>$id]);
    }
    $db->remove('retired',$subject);
    $db->put('principal',$subject,['id'=>$id]);
    $db->put('assigned',$id,['subject'=>$subject]);
}

function issueSession(Tenant $db,string $device,array $auth,string $id,array $flow): array
{
    ensure(preg_match('/^[a-zA-Z0-9_-]{32,150}$/D',$device)===1);
    $db->bind($device);
    $link=['id'=>$id,'session'=>uuid(),'epoch'=>$auth['epoch'],'created'=>$flow['verified'],
        'until'=>$flow['verified']+$auth['days']*86400];
    $db->put('link',digest($device),$link);
    if (isset($flow['old'])) $db->remove('link',$flow['old']);
    return $link;
}

function loginInvite(Tenant $db,string $hash): array
{
    $invite=$db->get('invite',$hash);
    ensure($invite && $invite['left']>0 && $invite['expires']>time());
    $access=new Access($db,$db->get('device',$invite['issuer']));
    $access->authorizeRole($invite['access'],$invite['units']);
    return $invite;
}

function reserveInvitation(Tenant $db,string $hash): array
{
    $invite=loginInvite($db,$hash);
    $invite['left']--;
    $db->put('invite',$hash,$invite);
    return array_intersect_key($invite,array_flip(['person','units','team','issuer','access']));
}

function addLoginMember(Tenant $db,array $identity,array $invite): array
{
    if ($invite) {
        $issuer=new Access($db,$db->get('device',$invite['issuer']));
        $issuer->authorizeRole($invite['access'],$invite['units']);
    }
    $member=['id'=>uuid(),'access'=>'member','revoked'=>false,'units'=>$invite['units']??[],
        'team'=>$invite['team']??'','person'=>$invite['person']??$identity['display']];
    $db->put('device',$member['id'],$member);
    bindPerson($db,$member['id'],$identity['subject']);
    return $member;
}

function finishLogin(Tenant $db,array $config,array $p): array
{
    $vault=loginVault($config);
    $flow=takeLoginFlow($db,$vault,'ticket',$p['ticket']);
    ensure(hash_equals($flow['challenge'],digest(label($p['verifier'],128))));
    $org=$db->get('org','root');
    ensure($flow['epoch']===($org['auth']['epoch']??null));
    $prior=null;
    if (isset($flow['old'])) {
        $link=$db->get('link',$flow['old']);
        ensure($link!==null);
        $prior=$db->get('device',$link['id']);
        ensure(!$prior['revoked']);
    }
    if (isset($flow['restore'])) {
        $claim=$db->get('claim',$flow['restore']);
        ensure(($claim['purpose']??'')==='restore' && $claim['expires']>time());
        $prior=$db->get('device',$claim['actor']['id']);
        ensure(!$prior['revoked'] && !$db->get('assigned',$prior['id']));
        $db->remove('claim',$flow['restore']);
    }
    $identity=$flow['identity'];
    $subject=$identity['subject'];
    $known=principal($db,$subject);
    $reserved=$db->get('retired',$subject);
    if ($reserved) {
        ensure(!$prior || $prior['id']===$reserved['id']);
        $prior=$db->get('device',$reserved['id']);
        ensure(!$prior['revoked'] && ($flow['began']??0)>=($prior['restored']??0));
    }
    if ($flow['test']) {
        ensure(isset($link) && $prior && $prior['access']==='owner' && (!$known || $known['id']===$prior['id']));
        requireLogin($org,$link,$prior,'loginTest');
        $proof=storeLoginFlow($db,$vault,'tested',$flow,300);
        audit($db,$prior,'loginTested',$prior['id']);
        return ['status'=>'tested','proof'=>$proof,'display'=>$identity['display']];
    }
    $auth=$org['auth'];
    if ($known) {
        $member=$db->get('device',$known['id']);
        ensure(($flow['began']??0)>=($member['restored']??0));
        ensure(!$member['revoked'] && (!$prior || $prior['id']===$member['id']));
        ensure($db->get('assigned',$member['id'])['subject']===$subject);
    } else {
        if ($prior) {
            ensure($prior['access']!=='owner');
            // Only migrate a legacy device or one invalidated by a login configuration change.
            if (!$reserved && $db->get('assigned',$prior['id']))
                ensure(isset($link['epoch']) && empty($link['replaced']) && $link['epoch']!==$auth['epoch']);
        }
        $invite=$flow['invite']??null;
        if ($invite) loginInvite($db,$invite);
        if (!$prior && $auth['mode']==='invite') ensure($invite!==null);
        if ($prior || $auth['mode']==='approval') {
            $id=digest(encode([$subject,$prior['id']??'',$auth['epoch']]));
            $waiting=$db->get('applicant',$id);
            if ($waiting && $waiting['expires']>time()) return ['status'=>'pending','org'=>$db->id];
            $seat=$invite ? reserveInvitation($db,$invite) : [];
            $db->put('applicant',$id,$identity+['id'=>$id,'member'=>$prior['id']??null,'seat'=>$seat,
                'previous'=>$prior ? $db->get('assigned',$prior['id']) : null,
                'epoch'=>$auth['epoch'],'expires'=>time()+604800]);
            return ['status'=>'pending','org'=>$db->id];
        }
        $member=addLoginMember($db,$identity,$invite ? reserveInvitation($db,$invite) : []);
    }
    issueSession($db,$p['next'],$auth,$member['id'],$flow);
    audit($db,$member,'signedIn',$member['id']);
    return ['status'=>'joined','org'=>$db->id,'self'=>$member['id']];
}

// The only unauthenticated organization lookup returns a method, never a directory or a credential.
function loginEntry(Storage $store,array $config,string $action,array $p): array
{
    return $store->transaction(function() use ($store,$config,$action,$p) {
        $result=['version'=>1];
        if ($action==='exchangeLogin')
            return $result+finishLogin($store->enter(label($p['ticket'])),$config,$p);
        $context=['test'=>false,'began'=>microtime(true)];
        if (!empty($p['device'])) {
            $db=$store->enter(label($p['device'],150));
            $context['old']=digest($p['device']);
            $link=$db->get('link',$context['old']);
            ensure($link && !$db->get('device',$link['id'])['revoked']);
        } elseif (!empty($p['invite'])) {
            $db=$store->enter(label($p['invite']));
            $key=digest($p['invite']);
            $claim=$db->get('claim',$key);
            if (($claim['purpose']??'')==='restore' && $claim['expires']>time()) $context['restore']=$key;
            else {
                loginInvite($db,$key);
                $context['invite']=$key;
            }
        } else {
            ensure(directoryId($p['org']));
            $db=$store->tenant($p['org']);
        }
        $auth=$db->get('org','root')['auth']??null;
        if ($action==='loginInfo') return $result+['method'=>$auth['method']??'none'];
        ensure($auth!==null);
        $context['settings']=openGrant(loginVault($config),$db->get('sso','settings')['box']);
        $context['epoch']=$auth['epoch'];
        return $result+startLogin($db,$config,$p,$context);
    });
}

function activateLogin(Tenant $db,array $config,array $org,array $actor,string $old,array $p): array
{
    $vault=loginVault($config);
    $flow=takeLoginFlow($db,$vault,'tested',label($p['proof']));
    ensure($flow['test'] && $flow['old']===$old && $flow['epoch']===($org['auth']['epoch']??null));
    $settings=$flow['settings'];
    $auth=array_intersect_key($settings,array_flip(['method','mode','required','days']))+['epoch'=>uuid()];
    bindPerson($db,$actor['id'],$flow['identity']['subject']);
    $link=issueSession($db,$p['next'],$auth,$actor['id'],$flow);
    $db->put('sso','settings',['box'=>sealGrant($vault,$settings)]);
    $org['auth']=$auth;
    unset($org['recovery']);
    $db->put('org','root',$org);
    audit($db,$actor,'loginEnabled',$auth['method'].'/'.$auth['mode'].'/'.$auth['days'].'/'.($auth['required']?'required':'optional'));
    return ['status'=>'joined','org'=>$db->id,'self'=>$actor['id'],'login'=>loginSummary($org,$link)];
}

function manageLogin(Access $access,array $org,array $config,string $action,string $key,array $p): array
{
    $db=$access->db;
    $actor=$access->actor;
    ensure($actor['access']==='owner');
    $epoch=$org['auth']['epoch']??null;
    if ($action==='loginTransfer') return transferOwner($access,$org,$p);
    $result=$action==='loginRestore' ? restoreMember($access,$p) : [];
    if ($action==='loginTest') {
        $data=['settings'=>loginSettings($p['settings']),'old'=>$key,'test'=>true,'epoch'=>$epoch];
        return startLogin($db,$config,$p,$data);
    }
    if ($action==='loginEnable') return activateLogin($db,$config,$org,$actor,$key,$p);
    if ($action==='loginApprove' || $action==='loginReject') {
        $id=label($p['id']);
        $candidate=$db->get('applicant',$id);
        ensure($candidate && $candidate['expires']>time() && $candidate['epoch']===$epoch);
        $db->remove('applicant',$id);
        $subject=$candidate['subject'];
        $target=$candidate['member'];
        if ($action==='loginApprove') {
            ensure(!principal($db,$subject));
            $reserved=$db->get('retired',$subject);
            ensure(!$reserved || $reserved['id']===$target);
            if ($target) {
                $member=$db->get('device',$target);
                ensure(!$member['revoked'] && $member['access']!=='owner' && $db->get('assigned',$target)===$candidate['previous']);
                if ($candidate['previous']) {
                    // An approved identity replacement must also invalidate every existing sign-in.
                    foreach (memberRows($db,'link') as $hash=>$entry) {
                        if ($entry['id']!==$target) continue;
                        if (!isset($entry['epoch'])) $db->remove('link',$hash);
                        else $db->put('link',$hash,['until'=>0,'replaced'=>true]+$entry);
                    }
                    saveGrants($db,$target,[]);
                }
                bindPerson($db,$target,$subject);
            } else {
                // Older applications predate seat reservations.
                $seat=$candidate['seat']??(!empty($candidate['invite']) ? reserveInvitation($db,$candidate['invite']) : []);
                $target=addLoginMember($db,$candidate,$seat)['id'];
            }
        }
        audit($db,$actor,$action,$target??$id);
    }
    $pending=[];
    foreach ($db->page('applicant','',10000) as $row) {
        if ($row['expires']>time() && $row['epoch']===$epoch && !$db->get('principal',$row['subject'])
            && (!$row['member'] || $db->get('assigned',$row['member'])===$row['previous'])) {
            $item=array_intersect_key($row,array_flip(['id','display','member']));
            $seat=$row['seat']??(!empty($row['invite']) ? $db->get('invite',$row['invite']) : null);
            if (!empty($seat['person'])) $item['invitee']=$seat['person'];
            $pending[]=$item;
        }
    }
    $sessions=[];
    $eligible=[];
    $removed=false;
    $people=$db->page('device','',10000);
    foreach ($db->page('link','',10000) as $hash=>$entry) {
        $id=$entry['session']??digest('session/'.$hash);
        if ($action==='loginDrop' && $p['id']===$id) {
            ensure($hash!==$key);
            $db->remove('link',(string)$hash);
            audit($db,$actor,$action,$id);
            $removed=true;
            continue;
        }
        $member=$people[$entry['id']]??null;
        if ($member && !$member['revoked'] && ownerSession($org,$entry)) $eligible[$member['id']]=true;
        if ($member && !$member['revoked']) $sessions[]=['id'=>$id,'member'=>$member['id'],'current'=>$hash===$key,
            'valid'=>currentLogin($org,$entry),'created'=>$entry['created']??0,'until'=>$entry['until']??0];
    }
    ensure($action!=='loginDrop' || $removed);
    $members=[];
    foreach ($people as $member)
        $members[]=['eligible'=>isset($eligible[$member['id']])]+array_intersect_key($member,array_flip(['id','person','access','revoked']));
    return $result+['login'=>loginSummary($org,$db->get('link',$key)),'pending'=>$pending,'sessions'=>$sessions,'members'=>$members];
}
