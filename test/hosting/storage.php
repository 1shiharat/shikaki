<?php
declare(strict_types=1);
require_once __DIR__.'/fixture.php';
require_once __DIR__.'/../../hosting/private/Storage.php';
function check(bool $ok): void { if (!$ok) throw new RuntimeException(); }
function clearDatabase(array $config): void {
    if (!str_ends_with($config['dsn'],';dbname=shikaki_test')) throw new DomainException();
    $db = new PDO($config['dsn'],$config['user'],$config['password']);
    foreach (['sk_version','sk_route','sk_item','sk_event','sk_day'] as $name)
        $db->exec("DROP TABLE IF EXISTS $name");
}
foreach ([
    ['pg','pgsql:host=localhost;port=5432;dbname=shikaki_test'],
    ['pg','pgsql:host=/socket;port=5432;dbname=other'],
    ['mysql','mysql:unix_socket=/socket;host=remote;dbname=shikaki_test'],
    ['maria','mysql:unix_socket=/socket;dbname=shikaki_test;']
] as [$engine, $dsn]) {
    try {
        fixtureEndpoint($engine, $dsn);
        throw new RuntimeException('Unexpected test destination');
    } catch (DomainException) {
        // Invalid targets must fail before PDO opens a connection.
    }
}
$keys = [uuid(),uuid()];
$dump = null;
foreach (['pg','mysql','maria','pg'] as $name) {
    $config = fixtureConnection($name);
    clearDatabase($config);
    $storage = new Storage($config);
    $storage->migrate(1);
    check($storage->version() === 1);
    $storage->migrate();
    $storage->migrate();
    if ($dump) {
        rewind($dump);
        $bad = fopen('php://temp','w+b');
        fwrite($bad,str_replace('東京','京都',stream_get_contents($dump)));
        rewind($bad);
        try { $storage->restore($bad); throw new RuntimeException(); } catch (DomainException) {}
        rewind($dump);
        check($storage->restore($dump) === $footer);
    } else {
        $storage->transaction(function() use ($storage,$keys) {
            foreach ($keys as $index=>$key) {
                $org = $storage->enter($key,true);
                $org->bind($key);
                $org->put('org','root',['name'=>'東京🌙','index'=>$index]);
                $org->record('same',['day'=>'2026-12-27','index'=>$index]);
                for ($i=1;$i<=300;$i++) $org->bucket('2026-12-27',sprintf('%03d',$i),fn()=>['index'=>$index]);
            }
        });
    }
    $storage->transaction(function() use ($storage,$keys) {
        foreach ($keys as $index=>$key) {
            $tenant = $storage->enter($key);
            check($tenant->get('org','root')['index'] === $index);
            check($tenant->event('same')['index'] === $index);
            $rows = iterator_to_array($tenant->days('2026-01-01','2026-12-31'));
            check(count($rows)===300 && array_unique(array_column($rows,'index'))===[$index]);
        }
    });
    $dump = fopen('php://temp','w+b');
    $result = $storage->transaction(fn()=>$storage->dump($dump));
    check(!isset($footer) || $footer === $result);
    $footer = $result;
    echo $name.' '.encode($result).PHP_EOL;
    clearDatabase($config);
}
