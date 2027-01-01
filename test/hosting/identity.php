<?php
require __DIR__.'/../../hosting/private/Rpc.php';
require_once __DIR__.'/../../hosting/private/Identity.php';
$key=openssl_pkey_new(['private_key_bits'=>2048]);
$config=['issuer'=>'https://example.org','clientId'=>'test','domain'=>'example.invalid','publicKey'=>openssl_pkey_get_details($key)['key']];
$claim=['iss'=>$config['issuer'],'aud'=>'test','sub'=>'sample','nonce'=>'unique','email'=>'a@example.invalid',
'email_verified'=>true,'exp'=>time()+60,'iat'=>time()];
foreach ([[],['aud'=>'other'],['email_verified'=>false],['iss'=>'different'],['email'=>'a@example.org'],['nonce'=>'replay'],['exp'=>time()-5]] as $change) {
    $input=base64url(encode(['alg'=>'RS256'])).'.'.base64url(encode(array_replace($claim,$change)));
    openssl_sign($input,$signature,$key,OPENSSL_ALGO_SHA256);
    try {
        identity($config,$input.'.'.base64url($signature),'unique');
        if ($change) throw new RuntimeException();
    } catch (DomainException $e) {if (!$change) throw $e;}
}
echo "Identity and six rejection cases OK\n";

require_once __DIR__.'/../../hosting/private/Grants.php';
$config=['vaultKey'=>base64_encode(random_bytes(32))];
$data=['actor'=>uuid(),'key'=>uuid()];
$box=sealGrant($config,$data);
ensure(!str_contains($box,$data['key']) && openGrant($config,$box)===$data);
try {
    openGrant(['vaultKey'=>base64_encode(random_bytes(32))],$box);
    throw new RuntimeException();
} catch (TypeError) {}
echo "Vault isolation OK\n";

$app=['clientId'=>'test','clientSecret'=>uuid()];
$params=['grant_type'=>'authorization_code','code'=>uuid()];
foreach (['gmail','notion','chatwork','slack','issues'] as $service) {
    [$headers,$payload]=tokenRequest($service,$app,$params);
    if (in_array($service,['notion','chatwork'],true)) {
        ensure(in_array('Authorization: Basic '.base64_encode('test:'.$app['clientSecret']),$headers,true));
        ensure(!str_contains($payload,$app['clientSecret']));
    } else ensure(str_contains($payload,$app['clientSecret']));
    if ($service==='notion') ensure(decode($payload)===$params);
    $token=['access_token'=>uuid()];
    $raw=$service==='slack'?['authed_user'=>$token]:$token;
    $grant=issuedGrant($service,$raw,$params);
    ensure($grant['access']===$token['access_token'] && $grant['expires']===null);
    $fresh=issuedGrant($service,$token,['grant_type'=>'refresh_token','refresh_token'=>'rotated']);
    ensure($fresh['refresh']==='rotated');
}
echo "Five simulated registration and renewal formats OK\n";
