<?php
declare(strict_types=1);
require_once __DIR__.'/fixture.php';
require_once __DIR__.'/../../hosting/private/Rpc.php';
require_once __DIR__.'/../../hosting/private/Summaries.php';
foreach (['pg','mysql','maria'] as $source) {
    $config=fixtureConnection($source);
    $store=new Storage($config);
    $store->transaction(function() use ($store) {
        $key=uuid();
        $db=$store->enter($key,true);
        $actor=register($db,$key,['name'=>'Example','person'=>'River']);
        $now=time();
        $target=['url'=>'https://example.org/summary','actor'=>$actor['id']];
        ingest(new Access($db,$actor),[],[['id'=>'one','ts'=>gmdate('c',$now-604800),'provider'=>'offline','model'=>'small']]);
        ensure(!prepareSummary($db,null,$now));
        ensure(!prepareSummary($db,['url'=>'http://example.org']+$target,$now));
        $result=prepareSummary($db,$target,$now);
        ensure($result['payload']['calls']===1 && !str_contains(encode($result),'River'));
        ensure(!prepareSummary($db,$target,$now));
        $db->put('org','root',['policy'=>[],'name'=>'Example','minimum'=>2]);
        ingest(new Access($db,$actor),[],[['id'=>'two','ts'=>gmdate('c'),'provider'=>'offline','model'=>'small']]);
        ensure(!prepareSummary($db,$target,$now+604800));
    });
    echo $source." weekly summary, suppression and replay OK\n";
}
