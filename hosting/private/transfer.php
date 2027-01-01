<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit;
require_once __DIR__.'/Rpc.php';
umask(0077);
try {
    $db = new Storage(decode(file_get_contents($argv[1])));
    if ($argv[2]==='rebuild') {
        $after='';
        while ($after=$db->maintain($after,true)) echo 'Rebuilt one organization'.PHP_EOL;
        exit;
    }
    $result = match ($argv[2]) {
        'upgrade' => $db->migrate(),
        'export' => $db->transaction(fn()=>$db->dump(fopen($argv[3],'xb'))),
        'import' => $db->restore(fopen($argv[3],'rb')),
        default => throw new DomainException()
    };
    echo encode(['ok'=>$result]).PHP_EOL;
} catch (Throwable) {
    fwrite(STDERR,"Check version, file permissions, integrity and destination.\n");
    exit(1);
}
