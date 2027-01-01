<?php
require_once __DIR__.'/fixture.php';
require __DIR__.'/../../hosting/private/Rpc.php';
foreach (['mysql','maria','pg'] as $name) {
    $storage=new Storage(fixtureConnection($name));
    $key=uuid();
    $storage->transaction(function() use ($key,$storage) {
        $tenant=$storage->enter($key,true);
        $tenant->bind($key);
        $tenant->put('org','root',['policy'=>[]]);
        $tenant->put('schedule','due',['due'=>time(),'state'=>'scheduled']);
        $tenant->put('invite','old',['expires'=>time()-1]);
    });
    for ($i=0;$i<2;$i++) {
        $after='';
        while ($after=$storage->maintain($after)) {}
    }
    $storage->transaction(function() use ($key,$storage) {
        $tenant=$storage->enter($key);
        ensure(count($tenant->page('schedule'))===1);
        ensure($tenant->get('schedule','due')['state']==='ready');
        ensure(!$tenant->page('invite'));
    });
    echo $name." repeated tick OK\n";
}
