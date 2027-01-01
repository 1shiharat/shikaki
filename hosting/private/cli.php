<?php
declare(strict_types=1);
if (PHP_SAPI!=='cli') exit;
require_once __DIR__.'/Rpc.php';
ini_set('display_errors','0');
try {
    $config = decode(file_get_contents(getenv('SHIKAKI_CONFIG')));
    $config['file']=getenv('SHIKAKI_CONFIG');
    $data = decode(stream_get_contents(STDIN,4000001));
    if ($data['action']==='quotaIdentity') {
        echo encode(['version'=>1,'identity'=>(new Storage($config))->quotaIdentity($data['p']['device'])]);
        exit;
    }
    if ($data['action']==='loginCallback') {
        require_once __DIR__.'/Consent.php';
        echo encode(browserRequest(new Storage($config),$config,$data['p']));
        exit;
    }
    echo encode(rpc(new Storage($config),getenv('SHIKAKI_BOOTSTRAP')?:'',$data['action'],$data['p'],$config));
} catch (DomainException) { exit(3); }
catch (LoginCapacity) { exit(4); }
catch (InvalidArgumentException) { exit(5); }
catch (Throwable) { exit(1); }
