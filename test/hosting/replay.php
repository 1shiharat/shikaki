<?php
declare(strict_types=1);
require_once __DIR__.'/fixture.php';
require_once __DIR__.'/../../hosting/private/Rpc.php';

foreach (['pg','mysql','maria'] as $source) {
    $config=fixtureConnection($source);
    $store=new Storage($config);
    $key=uuid();
    $store->transaction(function() use ($store,$key) {
        $db=$store->enter($key,true);
        $person=register($db,$key,['name'=>'Sample','person'=>'Sky']);
        $access=new Access($db,$person);
        $policy=['prices'=>['local/one'=>[2,3]]];
        $base=['ts'=>gmdate('c'),'provider'=>'local','model'=>'one','project'=>'A'];
        for ($i=0;$i<505;$i++) {
            $values=$i===504 ? [] : ['input'=>31,'output'=>21,'duration'=>100];
            ingest($access,$policy,[['id'=>'v'.$i,'retry'=>$i===2]+$base+$values]);
        }
        $org=$db->get('org','root');
        $balance=spending($access,$org);
        ensure($balance===spending($access,$org));
        $db->put('allocation',uuid(),['budget'=>2]);
        ensure(!$db->get('cache','monthly'));
        $db->remove('allocation',(string)array_key_first($db->page('allocation')));
        spending($access,$org);
        outcome($access,'v0','testing');
        ensure(!$db->get('cache','monthly'));
        ensure($balance===spending($access,$org));
        $read=fn()=>iterator_to_array($db->days('2000-01-01','2099-12-31'));
        $before=$read();
        ensure(count($before)===2 && array_sum(array_column($before,'missing_ms'))===1);
        for ($pass=0;$pass<2;$pass++) {
            ensure(rebuild($db)===505);
            ensure($read()===$before);
        }
        $day=gmdate('Y-m-d');
        $rows=statistics($access,$db->get('org','root'),['from'=>$day,'until'=>$day,'axis'=>'org'])['statistics']['rows'];
        ensure($rows[0]['ms']===null && $rows[0]['retries']===1);
    });
    echo $source." 505 events, two replays OK\n";
}
