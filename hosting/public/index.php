<?php
declare(strict_types=1);
ini_set('display_errors','0');
header('Cache-Control: no-store');
header('Referrer-Policy: no-referrer');
header("Content-Security-Policy: default-src 'none'; style-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
require_once dirname(__DIR__).'/private/Rpc.php';

try {
    ensure(($_SERVER['HTTPS']??'')==='on' || PHP_SAPI==='cli-server' && $_SERVER['REMOTE_ADDR']==='127.0.0.1');
    $root = realpath($_SERVER['DOCUMENT_ROOT']);
    $private = realpath(dirname(__DIR__).'/private');
    ensure($root && $private && !str_starts_with($private.'/', $root.'/'));
    $configFile = $private.'/connection.json';
    $path = parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH);
    $method = $_SERVER['REQUEST_METHOD'];
    require_once $private.'/Limit.php';
    $counted=false;
    $limits=[];
    $store=null;
    $charge=function(?string $credential=null,bool $start=false) use ($private,$path,&$limits,&$counted,&$store,&$config) {
        $counted=true;
        if (!admitRequest($private.'/rates',$_SERVER['REMOTE_ADDR'],$start || in_array(basename($path),['login','signin','signed-in'],true),$limits,
            null,$_SERVER['HTTP_X_FORWARDED_FOR']??'',$credential,
            static function(string $key) use (&$store,&$config) {
                $store??=new Storage($config);
                return $store->quotaIdentity($key);
            })) {
            http_response_code(429);
            header('Retry-After: 60');
            exit;
        }
    };
    $maintenance = str_ends_with($path,'/maintain');
    $lock = fopen($private.'/lock','c');
    gatewayLock($lock,($maintenance || !file_exists($configFile)) ? LOCK_EX : LOCK_SH);
    if (!file_exists($configFile) || $maintenance) {
        ensure($maintenance || str_ends_with($path,'/') || str_ends_with($path,'/index.php'));
        $charge();
        require $private.'/Install.php';
        exit;
    }
    $config = decode(file_get_contents($configFile));
    $config['file']=$configFile;
    $limits=is_array($config['limits']??null)?$config['limits']:[];
    if (!($method==='GET' && str_ends_with($path,'/v1/usage')) &&
        !($method==='POST' && str_ends_with($path,'/rpc'))) $charge();
    $route=basename($path);
    if (($method==='GET' && in_array($route,['login','callback','oauth','signin','signed-in'],true)) ||
        ($method==='POST' && in_array($route,['callback','oauth'],true))) {
        require_once $private.'/Consent.php';
        ensure(!isset($_GET['error']));
        if (in_array($route,['signin','signed-in'],true)) {
            $names=array_map(fn($v)=>urldecode(explode('=',$v,2)[0]),explode('&',$_SERVER['QUERY_STRING']));
            ensure(count($names)===count(array_unique($names)));
        }
        $query=$method==='POST'
            ? ['confirm'=>label($_POST['confirm']),'confirmation'=>$_COOKIE['__Host-confirm']??'']
            : ['cookie'=>$_COOKIE['__Host-flow']??null,...array_intersect_key($_GET,['state'=>1,'code'=>1])];
        $result=browserRequest(new Storage($config),$config,['route'=>$route]+$query);
        $cookie=['path'=>'/','secure'=>true,'httponly'=>true,'samesite'=>'Lax'];
        if (isset($result['location'],$result['state'])) {
            setcookie('__Host-flow',$result['state'],$cookie+['expires'=>time()+300]);
            header('Location: '.$result['location']);
        } elseif (isset($result['html'])) {
            if (isset($result['confirmation'])) setcookie('__Host-confirm',$result['confirmation'],$cookie+['expires'=>time()+60]);
            header('Content-Type: text/html; charset=utf-8');
            header("Content-Security-Policy: default-src 'none'; base-uri 'none'; form-action ".$result['destination']."; frame-ancestors 'none'");
            echo $result['html'];
        } else {
            ensure(isset($result['code']));
            header('Content-Type: text/plain; charset=utf-8');
            echo 'Shikaki · この番号を他の人に送らない / Never share this number · '.$result['code'];
        }
        exit;
    }
    if ($method==='GET' && str_ends_with($path,'/v1/usage')) {
        ensure(preg_match('/^Bearer ([\w-]{32,150})$/D',$_SERVER['HTTP_AUTHORIZATION']??'',$match)===1);
        $charge($match[1]);
        $store??=new Storage($config);
        $response = array_intersect_key(rpc($store,'','report',['device'=>$match[1]]),array_flip(['rows','spent','version']));
    } else {
        ensure($method==='POST' && str_ends_with($path,'/rpc') && str_starts_with($_SERVER['CONTENT_TYPE']??'','application/json'));
        $raw = file_get_contents('php://input',false,null,0,4000001);
        ensure(strlen($raw)<=4000000);
        try { $input = decode($raw); }
        catch (JsonException|TypeError) { throw new InvalidArgumentException(); }
        $credential=$input['p']['device']??null;
        $action=$input['action']??'';
        $charge(!in_array($action,['register','migrate','startLogin','loginInfo','exchangeLogin'],true) && is_string($credential)
            ? $credential : null,$action==='startLogin');
        $store??=new Storage($config);
        if ($action==='startLogin') {
            $trusted=$limits['trustedProxies']??[];
            $input['p']['loginPeer']=peerKey($_SERVER['REMOTE_ADDR'],$_SERVER['HTTP_X_FORWARDED_FOR']??'',is_array($trusted)?$trusted:[]);
        }
        $response = rpc($store,$config['bootstrap'],$input['action'],$input['p'],$config);
    }
    header('Content-Type: application/json');
    echo encode($response);
} catch(Throwable $error) {
    try { if (isset($charge) && !$counted && $error instanceof LogicException) $charge(); }
    catch (Throwable $failure) { $error=$failure; }
    $status=$error instanceof DomainException ? 403 : ($error instanceof InvalidArgumentException ? 400 : 503);
    if ($error instanceof LoginCapacity) {
        $status=429;
        header('Retry-After: 60');
    }
    if ($status===503) header('Retry-After: 5');
    http_response_code($status);
    echo $status===503 ? 'Unavailable' : 'Denied';
}
