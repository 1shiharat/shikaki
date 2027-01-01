<?php
declare(strict_types=1);

function normalizedIp(string $address): string
{
    $packed=@inet_pton($address);
    if (!$packed) return '';
    if (strlen($packed)===16 && substr($packed,0,12)===str_repeat("\0",10)."\xff\xff")
        $packed=substr($packed,12);
    return $packed;
}

// Walk from the transport peer towards the client. Stop at the first untrusted hop.
function peerKey(string $address,string $forwarded,array $trusted): string
{
    $ip=normalizedIp($address);
    $proxies=array_filter(array_map('normalizedIp',array_filter($trusted,'is_string')));
    foreach (array_reverse(explode(',',$forwarded)) as $hop) {
        if (!in_array($ip,$proxies,true)) break;
        $next=normalizedIp(trim($hop));
        if ($next==='') break;
        $ip=$next;
    }
    return digest(substr($ip,0,8));
}

function rateLimit(mixed $number,int $default): int
{
    return is_int($number) && $number>=1 && $number<=1000000 ? $number : $default;
}

function readRates(string $raw,int $now): array
{
    $empty=['until'=>$now+60,'logins'=>0,'verified'=>[],'peers'=>[],'devices'=>[]];
    $s=json_decode($raw,true,6);
    if (!is_array($s) || !is_int($s['until']??null) || $s['until']<=$now || $s['until']>$now+60 ||
        !is_int($s['logins']??null) || $s['logins']<0 || $s['logins']>1000000) return $empty;
    foreach (['peers','devices'] as $group) {
        if (!is_array($s[$group]??null) || count($s[$group])>16384) return $empty;
        foreach ($s[$group] as $key=>$pair) {
            if (!is_string($key) || strlen($key)!==64 || !is_array($pair) || count($pair)!==2 ||
                !is_int($pair[0]??null) || !is_int($pair[1]??null) || min($pair)<0 || max($pair)>1000000)
                return $empty;
        }
    }
    $s['verified']??=[];
    if (!is_array($s['verified']) || count($s['verified'])>16384) return $empty;
    foreach($s['verified'] as $hash=>$identity)
        if (!is_string($hash) || strlen($hash)!==64 || !is_string($identity) || strlen($identity)!==64) return $empty;
    return $s;
}

// Bound contention without rejecting brief overlaps between ordinary requests.
function gatewayLock($handle,int $mode): void
{
    if (!$handle) throw new RuntimeException();
    $until=hrtime(true)+250000000;
    do {
        if (flock($handle,$mode|LOCK_NB,$busy)) return;
        if (!$busy) break;
        usleep(5000);
    } while (hrtime(true)<$until);
    throw new RuntimeException();
}

// Never hold the shared quota file lock across a database operation.
function changeRates(string $file,Closure $edit): bool
{
    $handle=fopen($file,'c+');
    if (!$handle) throw new RuntimeException();
    try {
        gatewayLock($handle,LOCK_EX);
        $state=readRates(stream_get_contents($handle,6000000),time());
        $ok=$edit($state);
        if ($ok) {
            $value=encode($state);
            if (!rewind($handle) || !ftruncate($handle,0) || fwrite($handle,$value)!==strlen($value) || !fflush($handle))
                throw new RuntimeException();
        }
        return $ok;
    } finally { fclose($handle); }
}

function countDevice(array &$state,string $identity,array $config): bool
{
    $used=$state['devices'][$identity][0]??0;
    if ($used>=rateLimit($config['device']??null,600)) return false;
    if (!$used && count($state['devices'])>=16384) unset($state['devices'][array_key_first($state['devices'])]);
    $state['devices'][$identity]=[$used+1,0];
    return true;
}

function admitRequest(string $file,string $peer,bool $login,array $config=[],?string $identity=null,string $forwarded='',
    ?string $credential=null,?Closure $identify=null): bool
{
    $proxies=$config['trustedProxies']??[];
    $key=peerKey($peer,$forwarded,is_array($proxies)?$proxies:[]);
    $hash=$identify && is_string($credential) && preg_match('/^[a-zA-Z0-9_-]{32,150}$/D',$credential)
        ?digest($credential):null;
    $window=null;
    $ok=changeRates($file,function(array &$s) use ($key,$config,$identity,$login,$hash,&$window) {
        $known=$identity??($hash?($s['verified'][$hash]??null):null);
        if ($known) return countDevice($s,$known,$config);
        [$requests,$count]=$s['peers'][$key]??[0,0];
        if ($requests>=rateLimit($config['anonymous']??null,600) ||
            ($login && ($count>=rateLimit($config['logins']??null,120) ||
            $s['logins']>=rateLimit($config['totalLogins']??null,12000)))) return false;
        $max=min(16384,rateLimit($config['peers']??null,4096));
        if (!isset($s['peers'][$key])) while (count($s['peers'])>=$max) unset($s['peers'][array_key_first($s['peers'])]);
        $s['peers'][$key]=[$requests+1,$count+(int)$login];
        $s['logins']+=(int)$login;
        $window=$s['until'];
        return true;
    });
    if (!$ok || !$hash || !$window) return $ok;
    $verified=$identify($credential);
    if (!$verified) return true;
    return changeRates($file,function(array &$s) use ($key,$window,$verified,$hash,$config) {
        if ($window===$s['until'] && ($s['peers'][$key][0]??0)>0) $s['peers'][$key][0]--;
        if (count($s['verified'])>=16384) unset($s['verified'][array_key_first($s['verified'])]);
        $s['verified'][$hash]=$verified;
        return countDevice($s,$verified,$config);
    });
}
