<?php
declare(strict_types=1);
if (PHP_SAPI!=='cli') exit;
require_once __DIR__.'/Rpc.php';
require_once __DIR__.'/Summaries.php';
$lock=fopen(__DIR__.'/lock','c');
if (!flock($lock,LOCK_SH|LOCK_NB)) exit;
$cursor=fopen(__DIR__.'/progress','c+');
if (!flock($cursor,LOCK_EX|LOCK_NB)) exit;
$config=decode(file_get_contents(getenv('SHIKAKI_CONFIG')?:__DIR__.'/connection.json'));
$store=new Storage($config);
$after=stream_get_contents($cursor);
$until=microtime(true)+4;
do {
    $pending=null;
    $after=$store->maintain($after,false,function(Tenant $db) use ($config,&$pending) {
        $pending=prepareSummary($db,$config['summaries'][$db->id]??null,time());
    });
    if ($pending) {
        $status=deliverSummary($pending);
        if (!$status) fwrite(STDERR,"Summary delivery uncertain. Check receiver log.\n");
    }
    rewind($cursor);
    ftruncate($cursor,0);
    fwrite($cursor,$after);
    fflush($cursor);
} while ($after!=='' && microtime(true)<$until);
