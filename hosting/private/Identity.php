<?php
declare(strict_types=1);
// A transport failure or a busy issuer is not an authentication decision.
function providerStatus(int $status): void
{
    if ($status===0 || $status===408 || $status===429 || $status>=500) throw new RuntimeException();
    ensure($status===200);
}

// The operator pins one issuer and its public signing key outside the web root.
function base64url(string $value): string
{
    return rtrim(strtr(base64_encode($value),'+/','-_'),'=');
}

function identity(array $config,string $token,string $nonce): string
{
    $segments=explode('.',$token);
    ensure(count($segments)===3);
    [$header,$body,$signature]=$segments;
    $parse=fn($value)=>base64_decode(strtr($value,'-_','+/'),true);
    ensure(decode($parse($header))['alg']==='RS256');
    ensure(openssl_verify("$header.$body",$parse($signature),$config['publicKey'],OPENSSL_ALGO_SHA256)===1);
    $claims=decode($parse($body));
    ensure($claims['iss']===$config['issuer'] && $claims['aud']===$config['clientId']);
    ensure(!isset($claims['azp']) || $claims['azp']===$config['clientId']);
    ensure($claims['exp']>time() && $claims['iat']<=time()+30 && ($claims['nbf']??0)<=time());
    ensure(hash_equals($nonce,$claims['nonce']) && !empty($claims['sub']));
    ensure($claims['email_verified']===true && filter_var($claims['email'],FILTER_VALIDATE_EMAIL));
    ensure(strtolower(explode('@',$claims['email'])[1])===$config['domain']);
    return $claims['email'];
}

function login(Storage $storage,array $oidc,string $route,array $query): array
{
    ensure(($oidc['manualConsent']??false)===true);
    $device=$oidc['inviter'];
    foreach (['issuer','authorize','token','callback'] as $field) ensure(str_starts_with($oidc[$field],'https://'));
    if ($route==='login') {
        $state=bin2hex(random_bytes(32));
        $flow=['verifier'=>bin2hex(random_bytes(32)),'nonce'=>uuid(),'expires'=>time()+300];
        $storage->transaction(function() use ($storage,$device,$flow,$state) {
            $tenant=$storage->enter($device);
            foreach ($tenant->page('oidc','',320) as $key=>$pending) {
                if ($pending['expires']<=time()) $tenant->remove('oidc',$key);
            }
            $tenant->put('oidc',digest($state),$flow);
        });
        $params=['client_id'=>$oidc['clientId'],'response_type'=>'code','redirect_uri'=>$oidc['callback'],
            'scope'=>'openid email','state'=>$state,'nonce'=>$flow['nonce'],'code_challenge_method'=>'S256',
            'code_challenge'=>base64url(hash('sha256',$flow['verifier'],true))];
        return ['version'=>1,'location'=>$oidc['authorize'].'?'.http_build_query($params),'state'=>$state];
    }
    ensure($route==='callback' && hash_equals($query['cookie'],$query['state']));
    $flow=$storage->transaction(function() use ($storage,$device,$query) {
        $tenant=$storage->enter($device);
        $key=digest($query['state']);
        $flow=$tenant->get('oidc',$key);
        ensure($flow && $flow['expires']>=time());
        $tenant->remove('oidc',$key);
        return $flow;
    });
    $curl=curl_init($oidc['token']);
    curl_setopt_array($curl,[CURLOPT_RETURNTRANSFER=>true,CURLOPT_TIMEOUT=>5,CURLOPT_POSTFIELDS=>http_build_query([
        'grant_type'=>'authorization_code','code'=>label($query['code'],2048),'redirect_uri'=>$oidc['callback'],
        'client_id'=>$oidc['clientId'],'client_secret'=>$oidc['clientSecret'],'code_verifier'=>$flow['verifier']
    ])]);
    $result=curl_exec($curl);
    providerStatus($result===false ? 0 : curl_getinfo($curl,CURLINFO_RESPONSE_CODE));
    $email=identity($oidc,decode($result)['id_token'],$flow['nonce']);
    $proof='shikaki='.digest($oidc['issuer'].'/'.$oidc['clientId'].'/'.$oidc['tenant']);
    $records=dns_get_record('_shikaki.'.$oidc['domain'],DNS_TXT);
    ensure($records && in_array($proof,array_column($records,'txt'),true));
    return $storage->transaction(function() use ($storage,$device,$oidc,$email) {
        $db=$storage->enter($device);
        ensure($db->id===$oidc['tenant']);
        $actor=$db->get('device',$db->get('link',digest($device))['id']);
        $units=array_map(fn($id)=>$db->get('unit',$id)['name'],$oidc['units']??[]);
        return manualPage($db,'callback',$actor['person'],'OIDC · '.$email.' · メンバー / member · '.implode(', ',$units),
            ['email'=>$email,'configuration'=>digest(encode($oidc))]);
    });
}
