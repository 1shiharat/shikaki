<?php
declare(strict_types=1);
require_once __DIR__.'/Identity.php';

// Both gateways use the same script-free confirmation page, including the exact form destination.
function consentPage(string $person,string $org,string $rights,string $action,string $field,string $value): array
{
    $escape=fn(string $v)=>htmlspecialchars($v,ENT_QUOTES|ENT_SUBSTITUTE,'UTF-8');
    $manual=$field==='confirm';
    $destination="'self'";
    if (!$manual) {
        ensure(preg_match('~^('.preg_quote('http://127.0.0.1:','~').'\d{4,5})/grant/[a-f0-9]{48}$~D',$action,$match)===1);
        $destination=$match[1];
    }
    $html='<!doctype html><html lang="ja"><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
        .'<title>Shikaki · 接続の確認</title><main><h1>Shikaki · 接続の確認</h1>'
        .'<p><strong>自分で始めた覚えがなければ、この画面を閉じてください。</strong></p>'
        .'<p>Close this page unless you started this request. Never share a code.</p>'
        .'<dl><dt>依頼した人 / Requested by</dt><dd><bdi>'.$escape($person).'</bdi></dd>'
        .'<dt>組織 / Organization</dt><dd><bdi>'.$escape($org).'</bdi></dd>'
        .'<dt>渡す権限 / Access</dt><dd><bdi>'.$escape($rights).'</bdi></dd></dl>'
        .'<p>本人と組織を確認してください。番号や画面を他の人に送らないでください。</p>'
        .'<form method="post" autocomplete="off" action="'.$escape($action).'">'
        .'<input type="hidden" name="'.$field.'" value="'.$escape($value).'">'
        .'<button type="submit">'.($manual?'自分の端末用に番号を表示 / Show my code':'この端末に渡す / Send to this device').'</button></form></main></html>';
    return ['version'=>1,'html'=>$html,'destination'=>$destination];
}

// The code is not present in the review page. Its one-time request requires the same browser.
function manualPage(Tenant $db,string $route,string $person,string $rights,array $request,?string $box=null): array
{
    $cookie=bin2hex(random_bytes(32));
    $nonce=bin2hex(random_bytes(32));
    $db->bind($nonce);
    $db->put('flow',digest($nonce),['review'=>$route,'cookie'=>digest($cookie),
        'expires'=>time()+60,'request'=>$request]);
    if ($route==='oauth') $db->put('authorization',$request['pending'],[
        'box'=>$box,'review'=>digest($nonce),'expires'=>time()+60]);
    return consentPage($person,$db->get('org','root')['name'],$rights,$route,'confirm',$nonce)+['confirmation'=>$cookie];
}

function confirmCode(Storage $store,array $config,array $query): array
{
    $route=$query['route'];
    $request=$store->transaction(function() use ($store,$query,$route,$config) {
        $nonce=label($query['confirm']);
        $db=$store->enter($nonce);
        $review=$db->get('flow',digest($nonce));
        ensure(($review['review']??null)===$route && $review['expires']>time()
            && hash_equals($review['cookie'],digest(label($query['confirmation']))));
        $db->discardFlow(digest($nonce));
        $request=$review['request'];
        if ($route==='oauth') {
            ensure(($config['manualConsent']??false)===true);
            $auth=$db->get('authorization',$request['pending']);
            ensure(($auth['review']??null)===digest($nonce));
            $flow=openGrant($config,$auth['box']);
            ensure($flow['port']===null && $flow['tenant']===$db->id);
            $access=new Access($db,$db->get('device',$flow['actor']));
            ensure(in_array('use',$access->rights,true));
            $ticket=sprintf('%08d%08d%08d',random_int(0,99999999),random_int(0,99999999),random_int(0,99999999));
            $db->put('authorization',$request['pending'],['digest'=>digest($ticket),'box'=>$auth['box'],'expires'=>time()+60]);
            return ['code'=>$ticket];
        }
        ensure($route==='callback' && ($config['oidc']['manualConsent']??false)===true);
        ensure($request['configuration']===digest(encode($config['oidc'])) && $config['oidc']['tenant']===$db->id);
        return $request;
    });
    if ($route==='oauth') return ['version'=>1,'code'=>$request['code']];
    $oidc=$config['oidc'];
    $result=rpc($store,'','invite',['device'=>$oidc['inviter'],'access'=>'member','person'=>$request['email'],
        'ttl'=>300,'units'=>$oidc['units']??[]]);
    ensure($result['org']===$oidc['tenant']);
    return ['version'=>1,'code'=>$result['invite']];
}

function browserRequest(Storage $store,array $config,array $query): array
{
    if (isset($query['confirm'])) return confirmCode($store,$config,$query);
    if (in_array($query['route'],['signin','signed-in'],true)) return loginBrowser($store,$config,$query);
    if ($query['route']==='oauth') return grantCallback($store,$config,$query);
    return login($store,$config['oidc'],$query['route'],$query);
}
