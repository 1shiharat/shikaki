<?php
declare(strict_types=1);
if (PHP_SAPI!=='cli') exit;
require_once __DIR__.'/Rpc.php';

function recoverLogin(Storage $store,string $id): void
{
    ensure(directoryId($id));
    $store->transaction(function() use ($store,$id) {
        $db=$store->tenant($id);
        $org=$db->get('org','root');
        ensure(isset($org['auth']));
        $org['recovery']=time()+3600;
        $db->put('org','root',$org);
        audit($db,['id'=>$id,'person'=>'Local operator'],'loginRecovery',gmdate('c',$org['recovery']));
    });
}

try {
    ensure($argc===3);
    recoverLogin(new Storage(decode(file_get_contents($argv[1]))),$argv[2]);
    echo "Owner login settings available for one hour. Other access remains restricted.\n";
} catch (Throwable) {
    fwrite(STDERR,"Recovery failed. Supply a private connection file and an organization ID.\n");
    exit(1);
}
