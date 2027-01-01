<?php
declare(strict_types=1);
require __DIR__.'/../../hosting/private/Rpc.php';
require_once __DIR__.'/../../hosting/private/OidcProvider.php';

function signingPair(): array
{
    $key=openssl_pkey_new(['private_key_bits'=>2048]);
    $rsa=openssl_pkey_get_details($key)['rsa'];
    return [$key,['kty'=>'RSA','kid'=>uuid(),'n'=>base64url($rsa['n']),'e'=>base64url($rsa['e'])]];
}

function signedPerson(array $pair,array $claims): string
{
    [$private,$public]=$pair;
    $input=base64url(encode(['kid'=>$public['kid'],'alg'=>'RS256'])).'.'.base64url(encode($claims));
    openssl_sign($input,$signature,$private,OPENSSL_ALGO_SHA256);
    return $input.'.'.base64url($signature);
}

function refuses(Closure $test): void
{
    try { $test(); } catch (DomainException) {return;}
    throw new RuntimeException('Unexpected acceptance');
}

foreach ([0,408,429,500,503] as $status) {
    try { providerStatus($status); }
    catch (RuntimeException) { continue; }
    throw new LogicException('Temporary failure expected');
}
refuses(fn()=>providerStatus(401));
providerStatus(200);
$first=signingPair();
$next=signingPair();
$input=['domain'=>'example.org','callback'=>'https://example.org/signed-in','clientId'=>'sample','secret'=>uuid()];
$settings=loginSettings(['method'=>'google']+$input);
ensure($settings['required'] && $settings['days']===7 && $settings['mode']==='approval');
$claims=['iss'=>$settings['issuer'],'aud'=>'sample','nonce'=>'once','sub'=>'abc','email'=>'a@example.org',
    'hd'=>'example.org','email_verified'=>true,'exp'=>time()+60,'iat'=>time()];
$verify=fn($pair,$data)=>verifiedPerson($settings,[$pair[1]],signedPerson($pair,$data),'once');
$me=$verify($first,$claims);
ensure($verify($next,$claims)===$me);
ensure($verify($first,['sub'=>'other']+$claims)['subject']!==$me['subject']);
foreach ([['hd'=>null],['hd'=>'example.invalid'],['email'=>'a@example.invalid'],['email_verified'=>false],
    ['iss'=>'other'],['nonce'=>'again'],['aud'=>'other'],['aud'=>['sample','another']],['azp'=>'other'],
    ['exp'=>time()],['iat'=>time()+600],['nbf'=>time()+600]] as $bad) refuses(fn()=>$verify($first,$bad+$claims));
refuses(fn()=>$verify([$next[0],$first[1]],$claims));
refuses(fn()=>verifiedPerson($settings,[$next[1]],signedPerson($first,$claims),'once'));
$tenant=uuid();
$ms=['method'=>'microsoft','domain'=>$tenant]+$input;
$entra=loginSettings($ms);
$account=['iss'=>$entra['issuer'],'tid'=>$tenant,'oid'=>uuid()]+$claims;
$check=fn($data)=>verifiedPerson($entra,[$first[1]],signedPerson($first,$data+$account),'once');
$named=$check(['sub'=>'different','email'=>null,'preferred_username'=>'anything']);
ensure($check([])['subject']===$named['subject']);
ensure(str_contains($named['display'],'anything') && str_contains($named['display'],$account['oid']));
$display=$check(['name'=>"A\nB\u{202e}C".str_repeat('字',100)])['display'];
ensure(str_contains($display,'A B C') && str_contains($display,'未確認') && str_contains($display,'Unverified'));
ensure(strlen($display)<=128 && preg_match('/\p{C}/u',$display)===0);
ensure($check(['name'=>[]])['display']===$check([])['display']);
ensure($check([])!==$check(['oid'=>uuid()]));
refuses(fn()=>$check(['tid'=>uuid()]));
refuses(fn()=>loginSettings(['domain'=>'common']+$ms));
foreach (['http://example.org','https://127.0.0.1','https://example.org:443','https://example.org?x=1'] as $bad)
    refuses(fn()=>loginHost($bad));
echo "Provider claims, rollover, signature and endpoint checks OK\n";
