<?php
declare(strict_types=1);
require_once __DIR__.'/Identity.php';

function directoryId(string $id): bool
{
    return preg_match('/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/Di',$id)===1;
}

function loginHost(string $url): string
{
    ensure(preg_match('~^https://([a-z0-9.-]+)(?:/[a-zA-Z0-9._/-]*)?$~D',$url,$parts)===1);
    $host=$parts[1];
    ensure(filter_var($host,FILTER_VALIDATE_DOMAIN,FILTER_FLAG_HOSTNAME) && str_contains($host,'.')
        && preg_match('/[a-z]$/D',$host)===1 && !str_contains($url,'/..'));
    return $host;
}

function loginSettings(array $input): array
{
    $method=$input['method'];
    $domain=strtolower(label($input['domain'],253));
    $issuer=match ($method) {
        'google'=>'https://accounts.google.com',
        'microsoft'=>'https://login.microsoftonline.com/'.$domain.'/v2.0',
        'oidc'=>rtrim(label($input['issuer'],512),'/')
    };
    $host=loginHost($issuer);
    if ($method==='oidc') ensure(!in_array($host,['login.microsoftonline.com','accounts.google.com'],true));
    if ($method==='microsoft') ensure(directoryId($domain));
    else ensure(loginHost('https://'.$domain)===$domain);
    $callback=label($input['callback'],1024);
    // The gateway can use a non-default TLS port. Provider requests never use this address.
    ensure(preg_match('~^https://[a-zA-Z0-9.-]+(?::[0-9]{1,5})?(?:/[a-zA-Z0-9._-]+)*/signed-in$~D',$callback)===1
        && filter_var($callback,FILTER_VALIDATE_URL) && !str_contains($callback,'/..'));
    $mode=$input['mode']??'approval';
    $required=$input['required']??true;
    $days=$input['days']??7;
    ensure(in_array($mode,['approval','invite','auto'],true) && is_bool($required)
        && is_int($days) && $days>=1 && $days<=30);
    return compact('method','domain','issuer','callback','mode','required','days')
        +['clientId'=>label($input['clientId'],512),'secret'=>label($input['secret'],2048)];
}

// Pin DNS for the whole TLS request. Never follow redirects, ambient proxies or token-supplied URLs.
function providerRequest(string $url,?array $form=null): array
{
    $host=loginHost($url);
    $addresses=gethostbynamel($host);
    if (!$addresses) throw new RuntimeException();
    foreach ($addresses as $ip) {
        ensure((bool)filter_var($ip,FILTER_VALIDATE_IP,FILTER_FLAG_IPV4|FILTER_FLAG_GLOBAL_RANGE));
        $number=ip2long($ip);
        ensure(($number>>22)!==(ip2long('100.64.0.0')>>22) && ($number>>17)!==(ip2long('198.18.0.0')>>17)
            && ($number>>28)<14);
    }
    $body='';
    $handle=curl_init($url);
    curl_setopt_array($handle,[CURLOPT_RESOLVE=>[$host.':443:'.$addresses[0]],CURLOPT_PROXY=>'',
        CURLOPT_FOLLOWLOCATION=>false,CURLOPT_CONNECTTIMEOUT=>3,CURLOPT_TIMEOUT=>5,
        CURLOPT_HTTPHEADER=>['Accept: application/json'],CURLOPT_WRITEFUNCTION=>
        static function($handle,string $chunk) use (&$body): int {
            $body.=$chunk;
            return strlen($body)>1048576 ? 0 : strlen($chunk);
        }]);
    if ($form!==null) curl_setopt($handle,CURLOPT_POSTFIELDS,http_build_query($form,'','&'));
    providerStatus(curl_exec($handle)===false ? 0 : curl_getinfo($handle,CURLINFO_HTTP_CODE));
    return decode($body);
}

function discoverLogin(array $settings): array
{
    $issuer=$settings['issuer'];
    $metadata=providerRequest($issuer.'/.well-known/openid-configuration');
    ensure($metadata['issuer']===$issuer);
    $targets=['authorization_endpoint'=>'https://accounts.google.com/o/oauth2/v2/auth',
        'token_endpoint'=>'https://oauth2.googleapis.com/token','jwks_uri'=>'https://www.googleapis.com/oauth2/v3/certs'];
    foreach ($targets as $key=>$google) {
        $url=label($metadata[$key],1024);
        ensure($settings['method']==='google' ? $url===$google : loginHost($url)===loginHost($issuer));
    }
    return array_intersect_key($metadata,$targets);
}

function loginBytes(string $text): string
{
    ensure(preg_match('/^[a-zA-Z0-9_-]+$/D',$text)===1);
    $raw=base64_decode(strtr($text,'-_','+/'),true);
    ensure($raw!==false && base64url($raw)===$text);
    return $raw;
}

// Encode only the public RSA modulus and exponent. OpenSSL performs signature verification.
function loginPublicKey(array $jwk): string
{
    ensure($jwk['kty']==='RSA' && ($jwk['alg']??'RS256')==='RS256' && ($jwk['use']??'sig')==='sig');
    $der=static function(string $tag,string $bytes): string {
        $length=strlen($bytes);
        return $tag.($length<128 ? chr($length) : ($length<256 ? "\x81".chr($length) : "\x82".pack('n',$length))).$bytes;
    };
    $integer=static function(string $text) use ($der): string {
        $bytes=loginBytes($text);
        return $der("\x02",(ord($bytes[0])>=128 ? "\0" : '').$bytes);
    };
    ensure(strlen(loginBytes($jwk['n']))>=256 && strlen($jwk['n'])<=1400 && strlen($jwk['e'])<=12);
    $rsa=$der("\x30",$integer($jwk['n']).$integer($jwk['e']));
    $key=$der("\x30",hex2bin('300d06092a864886f70d0101010500').$der("\x03","\0".$rsa));
    return "-----BEGIN PUBLIC KEY-----\n".chunk_split(base64_encode($key),64,"\n")."-----END PUBLIC KEY-----\n";
}

// Display only. Keep the complete directory ID first, even for bidirectional names.
function directoryDisplay(string $oid,array $claims): string
{
    foreach (['name','preferred_username'] as $field) {
        $value=$claims[$field]??null;
        if (!is_string($value)) continue;
        $name=trim(preg_replace('/[\p{C}\p{Z}]+/u',' ',$value)??'');
        if ($name==='') continue;
        $prefix=$oid.' · 未確認 / Unverified · ';
        $short=substr($name,0,128-strlen($prefix));
        while (!preg_match('//u',$short)) $short=substr($short,0,-1);
        return $prefix.rtrim($short);
    }
    return $oid;
}

function verifiedPerson(array $settings,array $keys,string $jwt,string $nonce): array
{
    $parts=explode('.',$jwt);
    ensure(count($parts)===3 && strlen($jwt)<=32768);
    [$head,$body,$signature]=$parts;
    $header=decode(loginBytes($head));
    ensure($header['alg']==='RS256' && !isset($header['crit']));
    $kid=label($header['kid'],256);
    $matches=array_filter($keys,fn($key)=>($key['kid']??null)===$kid);
    ensure(count($matches)===1);
    $key=reset($matches);
    if ($settings['method']==='microsoft' && isset($key['issuer']))
        ensure(str_replace('{tenantid}',$settings['domain'],$key['issuer'])===$settings['issuer']);
    ensure(openssl_verify($head.'.'.$body,loginBytes($signature),loginPublicKey($key),OPENSSL_ALGO_SHA256)===1);
    $claims=decode(loginBytes($body));
    $aud=$claims['aud'];
    $client=$settings['clientId'];
    ensure($claims['iss']===$settings['issuer'] && ($aud===$client ||
        (is_array($aud) && in_array($client,$aud,true) && (count($aud)===1 || isset($claims['azp']))))
        && ($claims['azp']??$client)===$client && hash_equals($nonce,$claims['nonce']));
    $now=time();
    ensure(is_int($claims['exp']) && $claims['exp']>$now && is_int($claims['iat'])
        && $claims['iat']<=$now+60 && $claims['iat']>=$now-600 && ($claims['nbf']??0)<=$now+60);
    $subject=label($claims['sub'],255);
    ensure($subject===$claims['sub']);
    if ($settings['method']==='microsoft') {
        ensure($claims['tid']===$settings['domain'] && directoryId($claims['oid']));
        $subject=strtolower($claims['oid']);
        $display=directoryDisplay($subject,$claims);
    } else {
        ensure(($claims['email_verified']??false)===true);
        $display=label($claims['email']);
        ensure(filter_var($display,FILTER_VALIDATE_EMAIL) && str_ends_with(strtolower($display),'@'.$settings['domain']));
        if ($settings['method']==='google') ensure(strtolower($claims['hd']??'')===$settings['domain']);
    }
    return ['issued'=>min($now,$claims['iat']),'subject'=>digest(encode([$settings['method'],$settings['issuer'],$subject])),'display'=>$display];
}

function providerPerson(array $settings,array $flow,string $code): array
{
    $result=providerRequest($flow['endpoints']['token_endpoint'],[
        'grant_type'=>'authorization_code','client_id'=>$settings['clientId'],'client_secret'=>$settings['secret'],
        'redirect_uri'=>$settings['callback'],'code'=>$code,'code_verifier'=>$flow['verifier']]);
    $keys=providerRequest($flow['endpoints']['jwks_uri']);
    return verifiedPerson($settings,$keys['keys'],$result['id_token'],$flow['nonce']);
}
