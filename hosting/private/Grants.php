<?php
declare(strict_types=1);
// Application endpoints are pinned by the operator. An RPC cannot choose a token destination.
function sealGrant(array $config,array $payload): string
{
    $nonce=random_bytes(SODIUM_CRYPTO_SECRETBOX_NONCEBYTES);
    return base64_encode($nonce.sodium_crypto_secretbox(encode($payload),$nonce,base64_decode($config['vaultKey'],true)));
}
function openGrant(array $config,string $box): array
{
    $data=base64_decode($box,true);
    $n=SODIUM_CRYPTO_SECRETBOX_NONCEBYTES;
    return decode(sodium_crypto_secretbox_open(substr($data,$n),substr($data,0,$n),base64_decode($config['vaultKey'],true)));
}
function tokenRequest(string $service,array $app,array $params): array
{
    $headers=['Accept: application/json'];
    if (in_array($service,['notion','chatwork'],true)) {
        $headers[]='Authorization: Basic '.base64_encode($app['clientId'].':'.$app['clientSecret']);
    } else {
        $params['client_id']=$app['clientId'];
        $params['client_secret']=$app['clientSecret'];
    }
    if ($service==='notion') {
        $headers[]='Content-Type: application/json';
        return [$headers,encode($params)];
    }
    return [$headers,http_build_query($params)];
}

function issuedGrant(string $service,array $raw,array $params): array
{
    $token=$service==='slack' ? ($raw['authed_user']??($params['grant_type']==='refresh_token'?$raw:[])) : $raw;
    ensure(is_string($token['access_token']??null) && $token['access_token']!=='');
    $grant=['access'=>$token['access_token'],'refresh'=>$token['refresh_token']??$params['refresh_token']??'',
        'expires'=>isset($token['expires_in'])?time()+(int)$token['expires_in']:null];
    if (isset($token['scope'])) $grant['scope']=$token['scope'];
    return $grant;
}

function tokenGrant(string $service,array $app,array $params): array
{
    ensure(str_starts_with($app['token'],'https://'));
    [$headers,$body]=tokenRequest($service,$app,$params);
    $curl=curl_init($app['token']);
    curl_setopt_array($curl,[CURLOPT_RETURNTRANSFER=>true,CURLOPT_TIMEOUT=>5,
        CURLOPT_HTTPHEADER=>$headers,CURLOPT_POSTFIELDS=>$body]);
    $data=curl_exec($curl);
    providerStatus($data===false ? 0 : curl_getinfo($curl,CURLINFO_RESPONSE_CODE));
    return issuedGrant($service,decode($data),$params);
}
function saveGrants(Tenant $db,string $actor,array $secrets): void
{
    $device=$db->get('device',$actor);
    ensure($device && !$device['revoked']);
    // Membership scans never need to fetch or open the sealed account records.
    $device['connections']=count($secrets);
    $db->put('device',$actor,$device);
    if ($secrets) $db->put('secrets',$actor,$secrets);
    else $db->remove('secrets',$actor);
}

function manageGrant(Access $access,array $config,string $action,array $p): array
{
    $db=$access->db;
    $actor=$access->actor['id'];
    $id=label($p['account']);
    $all=$db->get('secrets',$actor)??[];
    $pending=digest(encode([$actor,$id]));
    if ($action==='unlink' || $action==='grant') {
        $old=$db->get('authorization',$pending);
        if (isset($old['state'])) $db->discardFlow($old['state']);
        $db->remove('authorization',$pending);
    }
    if ($action==='unlink') {
        unset($all[$id]);
        saveGrants($db,$actor,$all);
        return [];
    }
    ensure(in_array('use',$access->rights,true));
    if ($action==='grant') {
        $app=$config['apps'][$db->id][$p['service']];
        ensure($app['clientId']===$p['clientId'] && $app['base']===$p['base']);
        ensure(str_starts_with($app['authorize'],'https://') && str_starts_with($app['callback'],'https://'));
        $state=bin2hex(random_bytes(32));
        $verifier=bin2hex(random_bytes(32));
        $flow=['application'=>digest(encode($app)),'actor'=>$actor,'account'=>$id,'service'=>$p['service'],'expires'=>time()+180,'verifier'=>$verifier];
        $port=$p['port']??null;
        ensure($port===null || is_int($port) && $port>=1024 && $port<=65535);
        ensure($port!==null || ($config['manualConsent']??false)===true);
        ensure(is_bool($p['write']));
        $flow['write']=$p['write'];
        $flow['port']=$port;
        $flow['returnKey']=bin2hex(random_bytes(24));
        $db->bind($state);
        $db->put('flow',digest($state),$flow);
        $db->put('authorization',$pending,['state'=>digest($state),'expires'=>$flow['expires']]);
        unset($all[$id]);
        saveGrants($db,$actor,$all);
        $query=['client_id'=>$app['clientId'],'redirect_uri'=>$app['callback'],'response_type'=>'code',
            'state'=>$state,'code_challenge_method'=>'S256','code_challenge'=>rtrim(strtr(base64_encode(hash('sha256',$verifier,true)),'+/','-_'),'=')];
        $query[$p['service']==='slack'?'user_scope':'scope']=trim($app['read'].' '.($p['write']?$app['write']:''));
        if ($p['service']==='slack') $query['scope']='';
        if ($p['service']==='notion') $query['owner']='user';
        if (in_array($p['service'],['gmail','calendar','drive'],true)) $query['access_type']='offline';
        return ['returnKey'=>$flow['returnKey'],'authorize'=>$app['authorize'].'?'.http_build_query($query)];
    }
    if ($action==='redeem') {
        $receipt=$db->get('authorization',$pending);
        ensure(isset($receipt['box']) && $receipt['expires']>time());
        ensure(isset($receipt['digest']) && is_string($p['ticket']) && preg_match('/^(?:\d{24}|[a-f0-9]{64})$/D',$p['ticket'])===1);
        ensure(hash_equals($receipt['digest'],digest($p['ticket'])));
        $flow=openGrant($config,$receipt['box']);
        ensure($flow['port']!==null || ($config['manualConsent']??false)===true);
        ensure($flow['actor']===$actor && $flow['tenant']===$db->id && $flow['account']===$id);
        $app=$config['apps'][$db->id][$flow['service']];
        ensure($app['base']===$p['base'] && $flow['application']===digest(encode($app)));
        $token=tokenGrant($flow['service'],$app,['grant_type'=>'authorization_code','redirect_uri'=>$app['callback'],
            'code'=>$flow['code'],'code_verifier'=>$flow['verifier']]);
        $all[$id]=sealGrant($config,$token+['application'=>$flow['application'],'service'=>$flow['service'],
            'actor'=>$actor,'tenant'=>$db->id,'account'=>$id,'base'=>$app['base'],'redeemed'=>true]);
        saveGrants($db,$actor,$all);
        $db->remove('authorization',$pending);
        return ['connected'=>true,'scope'=>$token['scope']??''];
    }
    if (!isset($all[$id])) return ['connected'=>false];
    $token=openGrant($config,$all[$id]);
    if (empty($token['redeemed'])) return ['connected'=>false];
    ensure($token['actor']===$actor && $token['account']===$id && $token['tenant']===$db->id);
    $app=$config['apps'][$db->id][$token['service']];
    ensure(($token['application']??null)===digest(encode($app)));
    ensure($token['base']===$p['base'] && $token['base']===$app['base']);
    if (isset($token['expires']) && $token['expires']<time()+30) {
        ensure($token['refresh']!=='');
        $fresh=tokenGrant($token['service'],$app,['grant_type'=>'refresh_token','refresh_token'=>$token['refresh']]);
        $token=array_replace($token,$fresh);
        $all[$id]=sealGrant($config,$token);
        saveGrants($db,$actor,$all);
    }
    return ['connected'=>true,'key'=>$token['access'],'scope'=>$token['scope']??''];
}

function grantCallback(Storage $store,array $config,array $query): array
{
    return $store->transaction(function() use ($store,$config,$query) {
        $db=$store->enter(label($query['state']));
        $key=digest($query['state']);
        $flow=$db->get('flow',$key);
        ensure($flow && $flow['expires']>=time());
        $actor=$flow['actor'];
        $access=new Access($db,$db->get('device',$actor));
        ensure(in_array('use',$access->rights,true));
        $app=$config['apps'][$db->id][$flow['service']];
        ensure($flow['application']===digest(encode($app)));
        $pending=digest(encode([$actor,$flow['account']]));
        ensure(($db->get('authorization',$pending)['state']??'')===$key);
        ensure(!isset($query['error']) && isset($flow['returnKey']));
        ensure(isset($flow['write']));
        $ticket=bin2hex(random_bytes(32));
        $box=sealGrant($config,$flow+['tenant'=>$db->id,'code'=>label($query['code'],2048)]);
        $db->discardFlow($key);
        $name=$access->actor['person'];
        $scope=trim($app['read'].' '.($flow['write']?$app['write']:''));
        $rights=$flow['service'].($flow['write']?' · 読み書き / read and write':' · 読み取り / read').' · '.$scope;
        if ($flow['port']===null) {
            ensure(($config['manualConsent']??false)===true);
            return manualPage($db,'oauth',$name,$rights,['pending'=>$pending],$box);
        }
        $db->put('authorization',$pending,['digest'=>digest($ticket),'expires'=>time()+60,'box'=>$box]);
        return consentPage($name,$db->get('org','root')['name'],$rights,
            'http://127.0.0.1:'.$flow['port'].'/grant/'.$flow['returnKey'],'ticket',$ticket);
    });
}

// Templates are suggestions only. An administrator cannot silently redirect anyone's traffic.
function connectorPreset(Access $access,array $p): array
{
    $db=$access->db;
    $service=label($p['service']);
    ensure(in_array($service,['slack','issues','gmail','calendar','drive','github','office','notion','chatwork','mail','webhook','custom'],true));
    $path=['root',...unitPath($db,$access->actor)];
    if (isset($p['unit'])) {
        $unit=$p['unit'];
        ensure($access->can('govern',$unit) && ($unit==='' || $db->get('unit',label($unit))));
        $id=$unit===''?'root':$unit;
        $path=[$id];
        if (array_key_exists('value',$p)) {
            $all=$db->get('preset',$id)??[];
            $value=$p['value'];
            if ($value===null) unset($all[$service]);
            else {
                ensure(is_array($value) && !array_diff(array_keys($value),['target','days','mapping']));
                ensure(is_int($value['days']) && $value['days']>=1 && $value['days']<=365);
                $target=label($value['target'],512);
                ensure(!str_contains($target,'://'));
                $mapping=$value['mapping'];
                if ($mapping!=='') {
                    ensure(strlen($mapping)<=2000);
                    $fields=decode($mapping);
                    ensure(array_is_list($fields) && count($fields)===6);
                    ensure($service!=='mail' || $fields[0]==='');
                    foreach ($fields as $i=>$field) {
                        if ($i===0 && $field==='') continue;
                        ensure(is_string($field) && strlen($field)<=128 && preg_match('/^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/D',$field)===1);
                    }
                }
                $all[$service]=['target'=>$target,'days'=>$value['days'],'mapping'=>$mapping];
            }
            $db->put('preset',$id,$all);
        }
    } else ensure(in_array('use',$access->rights,true) && !array_key_exists('value',$p));
    $choice=null;
    foreach ($path as $id) {
        $preset=$db->get('preset',$id)[$service]??null;
        if ($preset) $choice=['source'=>$id==='root'?$db->get('org','root')['name']:$db->get('unit',$id)['name'],'value'=>$preset];
    }
    return ['preset'=>$choice];
}
