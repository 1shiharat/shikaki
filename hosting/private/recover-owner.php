<?php
declare(strict_types=1);
if (PHP_SAPI!=='cli') exit;
require_once __DIR__.'/Rpc.php';

// Last resort on the server console. Never repurpose the identity of the departing owner.
try {
    ensure($argc===4 && directoryId($argv[2]) && $argv[3]==='--confirm');
    $store=new Storage(decode(file_get_contents($argv[1])));
    $code=$store->transaction(function() use ($store,$argv) {
        $db=$store->tenant($argv[2]);
        $org=$db->get('org','root');
        unset($org['recovery']);
        $db->put('org','root',$org);
        $operator=['id'=>$db->id,'person'=>'Local operator'];
        foreach (memberRows($db,'device') as $id=>$row) {
            if ($row['access']!=='owner') continue;
            forgetDevices($db,$id);
            $db->put('device',$id,['access'=>'member','revoked'=>true,'connections'=>0]+$row);
            audit($db,$operator,'ownerSuspended',$id);
        }
        $new=['id'=>uuid(),'revoked'=>false,'access'=>'owner','person'=>'Recovery owner','units'=>[],'team'=>''];
        $db->put('device',$new['id'],$new);
        audit($db,$operator,'ownerRecovery',$new['id']);
        return membershipClaim($db,$new,'owner');
    });
    echo $code.PHP_EOL;
} catch (Throwable) {
    fwrite(STDERR,"Recovery failed. Supply a private connection file, organization ID and --confirm.\n");
    exit(1);
}
