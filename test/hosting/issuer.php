<?php
// Transport
function providerRequest(string $url,?array $form=null): array
{
    $mock=decode(file_get_contents(__DIR__.'/issuer.json'));
    providerStatus(isset($mock['offline']) ? 0 : 200);
    if (str_ends_with($url,'/.well-known/openid-configuration')) {
        $issuer=explode('/.well-known/',$url)[0];
        $google=str_contains($issuer,'accounts.google');
        return ['issuer'=>$issuer,'authorization_endpoint'=>$google?$issuer.'/o/oauth2/v2/auth':$issuer.'/authorize',
            'token_endpoint'=>$google?'https://oauth2.googleapis.com/token':$issuer.'/token',
            'jwks_uri'=>isset($mock['offsite'])?'https://example.org/keys':
                ($google?'https://www.googleapis.com/oauth2/v3/certs':$issuer.'/keys')];
    }
    if ($form!==null) {
        ensure($form['code']==='example' && $form['client_secret']===$mock['secret']
            && $mock['challenge']===base64url(hash('sha256',$form['code_verifier'],true)));
        return ['id_token'=>$mock['jwt']];
    }
    return ['keys'=>[$mock['public']]];
}
