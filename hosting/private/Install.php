<?php
declare(strict_types=1);
// The operator code is generated locally, never embedded in the distribution.
umask(0077);
ensure(file_exists($private.'/setup'));
$installed = file_exists($configFile);
ensure(!$installed || $maintenance);
$notice = '';
$activation = null;

if ($method==='POST') {
    ensure(hash_equals(file_get_contents($private.'/setup'),digest($_POST['code']??'')));
    $operation = $_POST['operation'];
    if (!$installed) {
        $driver = $_POST['driver'];
        ensure(in_array($driver,['mysql','pgsql'],true));
        $host = $_POST['host'];
        ensure(preg_match('/^[a-zA-Z0-9._-]+$/D',$host) || (PHP_SAPI==='cli-server' && str_starts_with($host,'/')));
        ensure(preg_match('/^[a-zA-Z0-9_-]+$/D',$_POST['database'])===1);
        $config = [
            'dsn'=>$driver.':'.(str_starts_with($host,'/') && $driver==='mysql'?'unix_socket':'host').'='.$host.';dbname='.$_POST['database'],
            'user'=>label($_POST['user']),'password'=>$_POST['password'],'bootstrap'=>bin2hex(random_bytes(32))
        ];
        $store = new Storage($config);
        ensure($operation==='install');
        $store->migrate();
        $activation=bin2hex(random_bytes(32));
        $store->transaction(function() use ($store,&$config,$activation) {
            $db=$store->enter($activation,true);
            $config['tenant']=$db->id;
            $actor=register($db,$activation,['name'=>$_POST['name'],'person'=>$_POST['person']]);
            $access=new Access($db,$actor);
            $db->remove('link',digest($activation));
            $db->put('claim',digest($activation),['actor'=>$actor,'expires'=>time()+3600]);
            audit($db,$actor,'register',$actor['id']);
        });
        // Claim the initial device once. Do not leave a permanent bootstrap credential enabled.
        $config['bootstrap']='';
        $config['vaultKey']=base64_encode(random_bytes(32));

        $text=encode($config);
        ensure(file_put_contents($configFile.'.new',$text)===strlen($text));
        ensure(rename($configFile.'.new',$configFile));
        $notice='管理者を作成しました。1時間以内に「Gateway」の招待欄にこのコードを入力してください。';
    } else {
        $config=decode(file_get_contents($configFile));
        $store = new Storage($config);
        $backup=$private.'/snapshot';
        if ($operation==='application') {
            ensure(extension_loaded('sodium') && extension_loaded('curl'));
            $tenant=$config['tenant'];
            $service=label($_POST['service'],40);
            ensure(in_array($service,['slack','gmail','calendar','drive','github','issues','office','notion','chatwork','custom'],true));
            $app=[];
            foreach (['base','authorize','token','callback'] as $field) {
                $url=label($_POST[$field],1024);
                $parts=parse_url($url);
                ensure(filter_var($url,FILTER_VALIDATE_URL)!==false && $parts['scheme']==='https');
                ensure(!array_intersect(['user','pass','fragment','query'],array_keys($parts)));
                $app[$field]=$url;
            }
            ensure(str_ends_with($app['callback'],'/oauth'));
            $app['clientId']=label($_POST['clientId'],512);
            $app['clientSecret']=label($_POST['clientSecret'],2048);
            foreach (['read','write'] as $scope) $app[$scope]=trim($_POST[$scope]??'');
            $config['vaultKey']??=base64_encode(random_bytes(SODIUM_CRYPTO_SECRETBOX_KEYBYTES));
            $config['apps'][$tenant][$service]=$app;
            $text=encode($config);
            ensure(file_put_contents($configFile.'.new',$text)===strlen($text));
            ensure(rename($configFile.'.new',$configFile));
            $notice='アプリを登録しました。各利用者はサービス連携から認証してください。';
        } elseif ($operation==='restore') {
            ensure(($_POST['confirm']??'')==='RESTORE');
            $store->restore(fopen($backup,'rb'),true);
            $notice='控えからデータを復元しました。追加した空の表は残ります。';
        } elseif ($operation==='upgrade') {
            $output=fopen($backup.'.next','wb');
            $store->transaction(fn()=>$store->dump($output));
            ensure(fclose($output) && rename($backup.'.next',$backup));
            try {
                $store->migrate();
                $notice='控えを作り、更新しました。';
            } catch(Throwable) {
                $store->restore(fopen($backup,'rb'),true);
                $notice='更新に失敗したためデータを戻しました。';
            }
        } else throw new DomainException();
    }
}
?>
<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Shikaki · 導入</title><link rel="stylesheet" href="setup.css">
<main><small>SHIKAKI　/　SERVER</small>
<h1><?= $installed?'控えと更新':'組織の窓口を開く' ?></h1>
<p>✓ 設定の保存先は公開フォルダの外です。別の公開設定や別名の有無は設置者が確認してください。</p>
<?php if ($notice): ?><p role="status"><?= $notice ?></p><?php endif; ?>
<?php if ($activation): ?><output><?= $activation ?></output>
<?php else: ?>
<form method="post" autocomplete="off">
<label>運用コード <input type="password" name="code" required></label>
<?php if ($installed): ?>
<button name="operation" value="upgrade">控えを取って更新する</button>
<details><summary>組織の OAuth アプリを登録・更新</summary>
<p>運用コードを入力し、提供元の管理画面で確認した値だけを使ってください。変更すると同じサービスの登録を置き換えます。</p>
<label>サービス<select name="service"><?php foreach (['slack','gmail','calendar','drive','github','issues','office','notion','chatwork','custom'] as $service): ?><option><?= $service ?></option><?php endforeach; ?></select></label>
<label>Client ID <input name="clientId"></label>
<label>Client secret <input type="password" name="clientSecret"></label>
<label>API の基点 <input type="url" name="base"></label>
<label>認可 URL <input type="url" name="authorize"></label>
<label>トークン交換 URL <input type="url" name="token"></label>
<label>戻り先 URL（末尾 /oauth）<input type="url" name="callback"></label>
<label>読み取りの範囲 <input name="read"></label>
<label>書き込み時に追加する範囲 <input name="write"></label>
<button name="operation" value="application">アプリを登録する</button></details>
<hr><p>復元すると控えの後の変更を失います。</p>
<label>確認のため RESTORE と入力 <input name="confirm"></label>
<button name="operation" value="restore">最後の控えから復元する</button>
<?php else: ?>
<h2>保存先</h2>
<label>種類<select name="driver"><option value="mysql">MySQL / MariaDB</option><option value="pgsql">PostgreSQL</option></select></label>
<label>ホスト<input name="host" required></label>
<label>データベース名<input name="database" required></label>
<label>ユーザー名<input name="user" required></label>
<label>パスワード<input type="password" name="password"></label>
<h2>最初の管理者</h2>
<label>組織<input name="name" required></label>
<label>表示名<input name="person" required></label>
<button name="operation" value="install">接続と権限を確かめて導入</button>
<?php endif; ?></form><?php endif; ?></main></html>
