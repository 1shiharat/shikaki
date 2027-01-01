<?php
declare(strict_types=1);
require_once __DIR__.'/OidcProvider.php';
require_once __DIR__.'/Limit.php';

// Installations predating the vault can enroll without editing the database configuration.
function loginVault(array $config): array
{
    $path=($config['file']??'').'.login-key';
    if (isset($config['vaultKey']) && !is_file($path)) return $config;
    ensure(isset($config['file']));
    $mask=umask(0077);
    try {
        $file=fopen($path,'c+');
        gatewayLock($file,LOCK_EX);
        $key=stream_get_contents($file);
        if ($key==='') {
            $key=base64_encode(random_bytes(32));
            ensure(fwrite($file,$key)===strlen($key) && fflush($file));
        }
        fclose($file);
        ensure(strlen(base64_decode($key,true))===32);
        return ['vaultKey'=>$key];
    } finally { umask($mask); }
}

function storeLoginFlow(Tenant $db,array $vault,string $step,array $data,int $ttl=300): string
{
    $slot=[];
    if (isset($data['peer'])) {
        $slot=['peer'=>$data['peer'],'began'=>$data['began']];
        reserveLogin($db,$slot);
    }
    $key=bin2hex(random_bytes(32));
    $db->bind($key);
    $db->put('flow',digest($key),$slot+['step'=>$step,'expires'=>time()+$ttl,
        'box'=>sealGrant($vault,['tenant'=>$db->id,'stage'=>$step]+$data)]);
    return $key;
}

function takeLoginFlow(Tenant $db,array $vault,string $step,string $key): array
{
    $row=$db->get('flow',digest($key));
    ensure(($row['step']??null)===$step && $row['expires']>time());
    $data=openGrant($vault,$row['box']);
    ensure($data['tenant']===$db->id && $data['stage']===$step);
    $db->discardFlow(digest($key));
    unset($data['stage']);
    return $data;
}

final class LoginCapacity extends RuntimeException {}

// The tenant lock protects admission, including returns from the issuer outside the transaction.
function reserveLogin(Tenant $db,array $slot): void
{
    $active=0;
    $same=[];
    $cursor='';
    do {
        $rows=$db->page('flow',$cursor,128);
        foreach ($rows as $key=>$row) {
            $cursor=(string)$key;
            if (!isset($row['step'])) continue;
            if ($row['expires']<=time()) {
                $db->discardFlow($cursor);
                continue;
            }
            if (!isset($row['peer'])) continue;
            $active++;
            if ($row['peer']===$slot['peer']) $same[$cursor]=$row['began'];
        }
    } while (count($rows)===128);
    if (count($same)>=32) {
        asort($same,SORT_NUMERIC);
        $oldest=array_key_first($same);
        if ($same[$oldest]>$slot['began']) throw new LoginCapacity();
        $db->discardFlow($oldest);
    } elseif ($active>=128) throw new LoginCapacity();
}

function startLogin(Tenant $db,array $config,array $input,array $context): array
{
    $port=$input['port'];
    $challenge=$input['challenge'];
    ensure(is_int($port) && $port>=1024 && $port<=65535 && preg_match('/^[a-f0-9]{64}$/D',$challenge)===1);
    ensure(!isset($input['redirect']) && !isset($input['returnUrl']) && !isset($input['callback']));
    if (empty($context['test'])) {
        $context['peer']=digest($input['loginPeer']??'unknown');
        $context['began']??=microtime(true);
    }
    $returnKey=bin2hex(random_bytes(24));
    $start=storeLoginFlow($db,loginVault($config),'start',$context+compact('port','challenge','returnKey'),60);
    return compact('start','returnKey');
}

// Commit consumption of browser state before contacting the issuer, even on failed exchanges.
function loginBrowser(Storage $store,array $config,array $query): array
{
    $vault=loginVault($config);
    $state=label($query['state']);
    $begin=$query['route']==='signin';
    $flow=$store->transaction(function() use ($store,$vault,$state,$begin,$query) {
        $db=$store->enter($state);
        $flow=takeLoginFlow($db,$vault,$begin?'start':'browser',$state);
        if (!$begin) ensure(hash_equals($flow['cookie'],digest(label($query['cookie']))));
        return $flow;
    });
    $settings=$flow['settings'];
    if ($begin) {
        $endpoints=discoverLogin($settings);
        $nonce=bin2hex(random_bytes(32));
        $verifier=base64url(random_bytes(48));
        $cookie=bin2hex(random_bytes(32));
        $current=$flow+compact('endpoints','nonce','verifier')+['cookie'=>digest($cookie)];
        $state=$store->transaction(fn()=>storeLoginFlow($store->tenant($flow['tenant']),$vault,'browser',$current));
        $params=['client_id'=>$settings['clientId'],'redirect_uri'=>$settings['callback'],'response_type'=>'code',
            'scope'=>'openid profile email','state'=>$state,'nonce'=>$nonce,'code_challenge_method'=>'S256',
            'code_challenge'=>base64url(hash('sha256',$verifier,true))];
        if ($settings['method']==='google') $params['hd']=$settings['domain'];
        return ['version'=>1,'location'=>$endpoints['authorization_endpoint'].'?'.http_build_query($params,'','&'),'state'=>$cookie];
    }
    $identity=providerPerson($settings,$flow,label($query['code'],8192));
    unset($flow['cookie'],$flow['nonce'],$flow['endpoints'],$flow['verifier']);
    return $store->transaction(function() use ($store,$vault,$flow,$identity) {
        $db=$store->tenant($flow['tenant']);
        $ticket=storeLoginFlow($db,$vault,'ticket',$flow+['identity'=>$identity,'verified'=>$identity['issued']],60);
        $destination='http://127.0.0.1:'.$flow['port'].'/grant/'.$flow['returnKey'];
        return consentPage($identity['display'],$db->get('org','root')['name'],'ログイン / Sign in',$destination,'ticket',$ticket);
    });
}
