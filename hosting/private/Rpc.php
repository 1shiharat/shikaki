<?php
declare(strict_types=1);
require_once __DIR__.'/Storage.php';
require_once __DIR__.'/Access.php';
require_once __DIR__.'/Directory.php';
require_once __DIR__.'/Work.php';
require_once __DIR__.'/Operations.php';
require_once __DIR__.'/Library.php';
require_once __DIR__.'/Grants.php';
require_once __DIR__.'/Usage.php';
require_once __DIR__.'/Statistics.php';
require_once __DIR__.'/Maintenance.php';
require_once __DIR__.'/CompanyLogin.php';

function audit(Tenant $db, array $actor, string $action, string $target): void
{
    $head = $db->get('head','audit') ?? ['n'=>0,'hash'=>''];
    $row = ['n'=>$head['n']+1,'prev'=>$head['hash'],'ts'=>gmdate('c'),'actor'=>$actor['person'],'device'=>$actor['id'],
        'action'=>$action,'target'=>$target];
    $row['hash']=digest(encode($row));
    $db->put('audit',sprintf('%015d',999999999999999-$row['n']),$row);
    $db->put('head','audit',['n'=>$row['n'],'hash'=>$row['hash']]);
}

function rpc(Storage $store, string $bootstrap, string $action, array $p,array $config=[]): array
{
    $create = $action==='register' && empty($p['invite']);
    if ($create || $action==='migrate') ensure($bootstrap!=='' && hash_equals($bootstrap,$p['bootstrap']??''));
    if ($action==='migrate') $store->migrate();
    if (in_array($action,['check','migrate'],true)) {
        ensure($store->version()===Storage::VERSION);
        return ['version'=>1,'schema'=>Storage::VERSION];
    }
    if (in_array($action,['loginInfo','startLogin','exchangeLogin'],true)) return loginEntry($store,$config,$action,$p);
    $device = label($p['device'],150);
    ensure(strlen($device)>=32);
    return $store->transaction(function() use ($store,$action,$device,$create,$p,$config) {
        $db = $store->enter($action==='register' ? ($p['invite']??'') : $device,$create);
        if ($action==='register') {
            if (!$create && ($db->get('org','root')['auth']['required']??false))
                ensure(($db->get('claim',digest($p['invite']))['purpose']??'')==='owner');
            $actor=register($db,$device,$p);
            $link=$db->get('link',digest($device));
        }
        else {
            $link = $db->get('link',digest($device));
            ensure($link!==null);
            $actor = $db->get('device',$link['id']);
        }
        if ($actor['revoked'] && $action==='sync') return ['version'=>1,'revoked'=>true];
        $access = new Access($db,$actor);
        $org = $db->get('org','root');
        requireLogin($org,$link,$actor,$action);
        if (in_array($action,['loginAdmin','loginTest','loginEnable','loginApprove','loginReject','loginDrop','loginRestore','loginTransfer'],true))
            return ['version'=>1]+manageLogin($access,$org,$config,$action,digest($device),$p);
        tick($db,$org['policy']);
        $extra = [];
        switch ($action) {
            case 'propose': case 'publish': case 'feedback': case 'library':
                $extra=library($access,$action,$p);
                break;
            case 'history': case 'share': case 'shared': case 'resolve':
                $extra=operations($access,$action,$p);
                break;
            case 'preset':
                $extra=connectorPreset($access,$p);
                break;
            case 'connectorApp':
                ensure(in_array('use',$access->rights,true));
                $app=$config['apps'][$db->id][label($p['service'])]??null;
                $extra=['application'=>$app?array_intersect_key($app,array_flip(['base','clientId','read','write','callback'])):null];
                if ($app && ($config['manualConsent']??false)===true) $extra['application']['manual']=true;
                break;
            case 'redeem': case 'grant': case 'fetchGrant': case 'unlink':
                $extra=manageGrant($access,$config,$action,$p);
                break;
            case 'statistics':
                $extra=statistics($access,$org,$p);
                $p['id']=$p['filters']['person']??($p['mine']?$actor['id']:$p['axis']);
                break;
            case 'privacy':
                ensure($access->can('administer') && is_int($p['minimum']) && $p['minimum']>0 && $p['minimum']<=100);
                $org['minimum']=$p['minimum'];
                $db->put('org','root',$org);
                break;
            case 'allocate':
                $unit=$p['unit'];
                ensure($db->get('unit',$unit) && $access->can('govern',$unit));
                ensure(is_numeric($p['budget']) && $p['budget']>0 && $p['warning']>=0 && $p['warning']<=$p['budget']);
                $db->put('allocation',$unit,['budget'=>(float)$p['budget'],'warning'=>(float)$p['warning'],'stop'=>$p['stop']===true]);
                break;
            case 'scopeRules':
                $unit=$p['unit'];
                ensure($access->can('govern',$unit) && (!$unit||$db->get('unit',$unit)));
                validateRules($p['rules']);
                $count=0;
                foreach ($db->page('device','',10000) as $person) {
                    if (!$unit || in_array($unit,unitPath($db,$person),true)) $count++;
                }
                $extra['affected']=$count;
                if ($p['apply']===true) $db->put('rules',$unit?:'root',$p['rules']);
                break;
            case 'register': break;
            case 'invite': $extra['invite']=invite($access,$p); break;
            case 'report': $extra=report($access,$org['policy']['days']??90,($org['minimum']??1)>1); break;
            case 'revoke':
                $target = $db->get('device',$p['id']);
                ensure($target && $access->manages($target));
                saveGrants($db,$target['id'],[]);
                $db->put('device',$target['id'],array_replace($target,['revoked'=>true,'connections'=>0]));
                break;
            case 'outcome': outcome($access,$p['id'],$p['value']??null); break;
            case 'sync':
                $extra['skipped']=ingest($access,$org['policy'],$p['events']??[]);
                $extra+=library($access,'library',[]);
                $extra['turn']=count(array_filter($db->page('work'),fn($work)=>
                    $work['state']==='pending' && $work['to']===$actor['id'] ||
                    $work['state']==='review' && $work['approver']===$actor['id']));
                break;
            case 'policy':
                ensure($access->can('govern') && is_array($p['policy']));
                $org['policy']=$p['policy'];
                $org['policy']['content']=false;
                $db->put('org','root',$org);
                break;
            case 'purge':
                ensure($access->can('administer'));
                $db->purge();
                break;
            case 'exchange': case 'offer': case 'accept': case 'cancel': case 'deliver': case 'decide':
                $extra=acceptWork($access,$action,$p);
                break;
            default: $extra=organize($access,$action,$p);
        }
        if (!in_array($action,['sync','fetchGrant'],true)) audit($db,$actor,$action,label($p['id']??$actor['id']));
        $extra+=spending($access,$org);
        $layers=[];
        foreach ([...array_reverse(unitPath($db,$actor)),'root'] as $unit) {
            $rules=$db->get('rules',$unit);
            if ($rules) $layers[]=['name'=>$unit==='root'?$org['name']:$db->get('unit',$unit)['name'],'rules'=>$rules];
        }
        $extra['layers']=$layers;
        $policy = $org['policy'];
        if (isset($policy['prices'])) $policy['prices']=(object)$policy['prices'];
        return ['version'=>1,'schema'=>Storage::VERSION,'org'=>$db->id,'name'=>$org['name'],
            'person'=>$actor['person'],'team'=>$actor['team'],'access'=>$actor['access'],'self'=>$actor['id'],
            'rights'=>$access->rights,'units'=>$actor['units'],'policy'=>(object)$policy,'minimum'=>$org['minimum']??1,'login'=>loginSummary($org,$link),...$extra];
    });
}
