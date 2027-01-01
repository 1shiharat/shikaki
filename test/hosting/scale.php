<?php
declare(strict_types=1);
require_once __DIR__.'/fixture.php';
require_once __DIR__.'/../../hosting/private/Rpc.php';
umask(0077);
ensure(PHP_SAPI==='cli');
[, $engine,$command]=$argv;
ensure(in_array($engine,['mysql','maria','pg'],true));
$base=getenv('TEST_PDO_DIR');
$config=fixtureConnection($engine);
$pg=$engine==='pg';
$connect=fn($c)=>new PDO($c['dsn'],$c['user'],$c['password']);
$admin=$connect($config);
$file=$base.'/scale-'.$engine.'.json';
function capacity(int $minimum): void
{
    ensure(disk_free_space(getenv('TEST_PDO_DIR'))>=$minimum*1073741824);
}
if ($command==='drop') {
    $state=decode(file_get_contents($file));
    ensure(preg_match('/^shikaki_scale_[a-f0-9]{12}$/D',$state['name'])===1);
    $admin->exec('DROP DATABASE '.$state['name']);
    unlink($file);
    exit;
}
if ($command==='replay') {
    $state=decode(file_get_contents($file));
    $store=new Storage($state['config']);
    $db=$connect($state['config']);
    $start=microtime(true);
    $store->transaction(function() use ($store,$state) {
        $tenant=$store->enter($state['device']);
        ensure(rebuild($tenant)===$state['events']);
    });
    $rows=$db->query('SELECT COUNT(*) FROM sk_day')->fetchColumn();
    echo 'replay '.round(microtime(true)-$start,2).' s, '.$rows.' groups'.PHP_EOL;
    exit;
}
ensure(!file_exists($file) && in_array($command,['small','large'],true));
$large=$command==='large';
// The small set is a few megabytes. The rest is room for the servers beside it.
capacity($large?55:20);
$name='shikaki_scale_'.bin2hex(random_bytes(6));
$admin->exec('CREATE DATABASE '.$name);
$config['dsn']=str_replace('dbname=shikaki_test','dbname='.$name,$config['dsn']);
$config['bootstrap']='';
$device=uuid();
$people=$large?5000:5;
$perPerson=$large?2000:10;
$events=$people*$perPerson;
file_put_contents($file,encode(compact('name','config','device','people','events')));
$store=new Storage($config);
$store->migrate();
$db=$connect($config);
$db->exec('CREATE TEMPORARY TABLE series (n INTEGER PRIMARY KEY)');
$db->exec('INSERT INTO series VALUES ('.implode('),(',range(1,$perPerson)).')');
$db->exec('CREATE TEMPORARY TABLE samples (prefix VARCHAR(20) PRIMARY KEY, current_day TEXT, prior_day TEXT)');
$insert=$db->prepare('INSERT INTO samples VALUES (?,?,?)');
$start=microtime(true);
$today=gmdate('Y-m-d');
$earlier=gmdate('Y-m-d',time()-86400*31);
$tenant=$store->transaction(function() use ($store,$device,$people,$insert,$today,$earlier,$large) {
    $org=$store->enter($device,true);
    $root=register($org,$device,['name'=>'Studio','person'=>'River']);
    $units=[];
    for ($i=0;$i<$people;$i++) {
        $path=[];
        foreach ($large?[2500,500,100]:[5] as $size) {
            $code=$size.'-'.intdiv($i,$size);
            if (!isset($units[$code])) {
                $id=uuid();
                $units[$code]=$id;
                $org->put('unit',$id,['id'=>$id,'kind'=>'department','path'=>[...$path,$id],
                    'name'=>'Studio '.$code,'parent'=>end($path)?:'']);
            }
            $path[]=$units[$code];
        }
        $id=$i===0?$root['id']:uuid();
        $person=['River','Sky','Morgan','Oak','Cedar'][$i]??sprintf('Sample %04d',$i);
        $team='Group '.intdiv($i,25);
        $unit=end($path);
        $org->put('device',$id,['id'=>$id,'access'=>$i===0?'owner':'member','person'=>$person,
            'revoked'=>false,'units'=>[$unit],'team'=>$team]);
        $event=['id'=>'REPLACE_ID','device'=>$id,'person'=>$person,'team'=>$team,'unit'=>$unit,
            'provider'=>'offline','model'=>'small','project'=>'Example','outcome'=>'testing','duration'=>120,
            'tokens'=>24,'failed'=>$i%32===2,'denied'=>false,'cost'=>0.00012,'skill'=>'Review@1',
            'plugin'=>'?','tool'=>'?','playbook'=>'Checks@'.(1+$i%2),'retry'=>$i%48===4];
        $insert->execute([sprintf('e%05d-',$i),encode($event+['day'=>$today]),encode($event+['day'=>$earlier])]);
    }
    return $org->id;
});
$count=0;
$cut=intdiv($perPerson,4);
$id="concat(prefix,lpad(cast(n as ".($pg?'text':'char')."),4,'0'))";
$batch=$db->prepare("INSERT INTO sk_event(tenant,item,stamp,body)
    SELECT ?, $id, CASE WHEN n>$cut THEN ? ELSE ? END,
    replace(CASE WHEN n>$cut THEN current_day ELSE prior_day END,'REPLACE_ID',$id)
    FROM samples CROSS JOIN series WHERE prefix>=? AND prefix<? ORDER BY prefix,n");
for ($i=0;$i<$people;$i+=100) {
    capacity($large?42:20);
    $batch->execute([$tenant,$today,$earlier,sprintf('e%05d-',$i),sprintf('e%05d-',$i+100)]);
    $count+=$batch->rowCount();
    if ($count%1000000===0) echo $count.' · '.floor(disk_free_space($base)/1073741824).' GiB'.PHP_EOL;
}
ensure($count===$events);
ensure((int)$db->query('SELECT COUNT(*) FROM sk_event')->fetchColumn()===$events);
echo 'inserted '.$count.' in '.round(microtime(true)-$start,2).' s'.PHP_EOL;
