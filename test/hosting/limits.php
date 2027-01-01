<?php
declare(strict_types=1);
require_once __DIR__.'/../../hosting/private/Rpc.php';
require_once __DIR__.'/../../hosting/private/Limit.php';
require_once __DIR__.'/fixture.php';

$file=tempnam(getenv('TEST_PDO_DIR'),'limits-');
try {
    $count=0;
    $lookup=function(string $key) use (&$count) { $count++; return null; };
    for ($i=0;$i<5;$i++) ensure(admitRequest($file,'192.0.2.1',false,['anonymous'=>2],null,'',uuid(),$lookup)===($i<2));
    ensure($count===2);
    file_put_contents($file,'');
    for ($i=0;$i<120;$i++) ensure(admitRequest($file,'192.0.2.1',true));
    ensure(!admitRequest($file,'192.0.2.1',true));
    for ($i=2;$i<=10;$i++) for ($j=0;$j<120;$j++) ensure(admitRequest($file,'192.0.2.'.$i,true));
    ensure(admitRequest($file,'192.0.2.11',true));
    file_put_contents($file,'');
    ensure(admitRequest($file,'192.0.2.1',true,['totalLogins'=>1]));
    ensure(!admitRequest($file,'192.0.2.2',true,['totalLogins'=>1]));
    file_put_contents($file,'');
    $trusted=['127.0.0.1','192.0.2.1'];
    ensure(peerKey('192.0.2.2','192.0.2.3',$trusted)===peerKey('192.0.2.2','',[]));
    ensure(peerKey('::ffff:127.0.0.1','192.0.2.4, 192.0.2.2, 192.0.2.1',$trusted)===peerKey('192.0.2.2','',[]));
    $settings=['anonymous'=>1,'peers'=>2,'trustedProxies'=>$trusted,'device'=>1];
    $charge=fn($ip)=>admitRequest($file,'127.0.0.1',false,$settings,null,$ip);
    ensure($charge('2001:db8::1') && !$charge('2001:0db8:0:0::ff'));
    ensure($charge('2001:db8:0:1::1') && $charge('192.0.2.2') && !$charge('192.0.2.2'));
    foreach (['{broken','null','{"peers":false}'] as $data) {
        file_put_contents($file,$data);
        ensure($charge('192.0.2.2') && !$charge('192.0.2.2'));
    }
    $store=new Storage(fixtureConnection('pg'));
    $store->migrate();
    $owner=uuid();
    $bootstrap=uuid();
    rpc($store,$bootstrap,'register',['device'=>$owner,'bootstrap'=>$bootstrap,'person'=>'Owner','name'=>'Sample']);
    $store->transaction(function() use ($store,$owner) {
        $db=$store->enter($owner);
        $input=['port'=>9876,'challenge'=>digest(uuid())];
        $vault=['vaultKey'=>base64_encode(random_bytes(32))];
        $other=startLogin($db,$vault,$input+['loginPeer'=>'neighbor'],[])['start'];
        for ($i=0;$i<130;$i++) $last=startLogin($db,$vault,$input+['loginPeer'=>'busy'],[])['start'];
        ensure(count($db->page('flow'))===33 && $db->get('flow',digest($other)) && $db->get('flow',digest($last)));
        for ($i=0;$i<95;$i++) startLogin($db,$vault,$input+['loginPeer'=>'source'.intdiv($i,32)],[]);
        try {
            startLogin($db,$vault,$input,[]);
            throw new RuntimeException('No bound on login rows');
        } catch (LoginCapacity) {}
        $hash=array_key_first($db->page('flow','',1));
        $db->put('flow',$hash,['expires'=>time()-1]+$db->get('flow',$hash));
        startLogin($db,$vault,$input,[]);
        ensure(count($db->page('flow'))===128 && !$db->get('flow',$hash));
    });
    $devices=[];
    for ($batch=0;$batch<2;$batch++) {
        $invite=rpc($store,'','invite',['device'=>$owner,'person'=>'Member','seats'=>500])['invite'];
        ensure($store->quotaIdentity($invite)===null);
        for ($i=0;$i<500;$i++) {
            $device=uuid();
            rpc($store,'','register',compact('device','invite'));
            $devices[]=$device;
        }
    }
    foreach ($devices as $device) {
        $id=$store->quotaIdentity($device);
        ensure($id!==null && !$charge('192.0.2.2'));
        ensure(admitRequest($file,'192.0.2.2',false,$settings,$id));
        ensure(rpc($store,'','sync',['device'=>$device,'events'=>[]])['version']===1);
    }
    ensure(!admitRequest($file,'192.0.2.2',false,$settings,$id));
    echo "PHP quotas, 1000 devices during anonymous flood, recovery and proxy checks passed\n";
} finally {
    unlink($file);
}
