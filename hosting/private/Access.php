<?php
declare(strict_types=1);
function ensure(bool $allowed): void
{
    if (!$allowed) throw new DomainException('Denied');
}

function label(mixed $value, int $limit = 128): string
{
    ensure(is_string($value) && strlen(trim($value)) > 0 && strlen($value) <= $limit && !preg_match('/[\x00-\x1f]/',$value));
    return trim($value);
}

const RIGHTS = [
    'owner'=>['manage','invite','read','audit','govern','publish','use','administer'],
    'admin'=>['manage','invite','read','audit','govern','publish','use'],
    'lead'=>['manage','invite','read','govern','publish','use'],
    'auditor'=>['read','audit'],
    'viewer'=>['read'],
    'member'=>['use']
];

final class Access
{
    public readonly array $rights;
    public readonly bool $limited;
    public function __construct(public readonly Tenant $db, public readonly array $actor)
    {
        ensure(!$actor['revoked']);
        $role = $actor['access'];
        $this->rights = RIGHTS[$role] ?? $db->get('role',$role)['rights'] ?? [];
        $this->limited = $role==='lead' || !isset(RIGHTS[$role]);
    }
    public function can(string $right, ?string $department = null): bool
    {
        if (!in_array($right,$this->rights,true)) return false;
        if (!$this->limited) return true;
        if (!$department) return false;
        $path = $this->db->get('unit',$department)['path'] ?? [];
        return (bool)array_intersect($this->actor['units'],$path);
    }
    public function manages(array $target): bool
    {
        if ($target['id']===$this->actor['id'] || $target['access']==='owner') return false;
        if ($target['access']!=='member' && !$this->can('administer')) return false;
        foreach ($target['units'] ?: [''] as $unit) if (!$this->can('manage',$unit)) return false;
        return true;
    }
    public function authorizeRole(string $role,array $units): void
    {
        ensure($role !== 'owner' && (isset(RIGHTS[$role]) || $this->db->get('role',$role)));
        ensure($role==='member' || $this->can('administer') || ($role==='viewer' && $this->can('manage')));
        ensure(count($units)<=16 && (isset(RIGHTS[$role]) && $role!=='lead' || count($units)>0));
        foreach ($units ?: [''] as $unit) {
            ensure(!$units || $this->db->get('unit',label($unit))!==null);
            ensure($this->can('invite',$unit));
        }
    }
}

function invite(Access $access,array $input): string
{
    $units = array_values($input['units'] ?? []);
    $role = label($input['access'] ?? 'member');
    $access->authorizeRole($role,$units);
    $key = bin2hex(random_bytes(32));
    $access->db->bind($key);
    $access->db->put('invite',digest($key),[
        'person'=>label($input['person']), 'team'=>substr((string)($input['team']??''),0,128),
        'access'=>$role,'units'=>$units,'issuer'=>$access->actor['id'],
        'left'=>max(1,min(500,(int)($input['seats']??1))),
        'expires'=>time()+min(2592000,max(60,(int)($input['ttl']??86400)))
    ]);
    return $key;
}

function register(Tenant $db,string $key,array $input): array
{
    if (!empty($input['invite'])) {
        $hash = digest($input['invite']);
        $claim = $db->get('claim',$hash);
        if ($claim) {
            $current=$db->get('device',$claim['actor']['id']);
            ensure($claim['expires']>time() && $current && !$current['revoked']);
            if (($claim['purpose']??'')==='restore') ensure(!$db->get('assigned',$current['id']));
            $db->remove('claim',$hash);
            $db->bind($key);
            $link=['id'=>$current['id']];
            $auth=$db->get('org','root')['auth']??null;
            if (($claim['purpose']??'')==='owner') {
                ensure($current['access']==='owner');
                if ($auth) $link+=['session'=>uuid(),'epoch'=>$auth['epoch'],'created'=>time(),'until'=>$claim['expires']];
            } else ensure(!($auth['required']??false));
            $db->put('link',digest($key),$link);
            return $current;
        }
        $invite = $db->get('invite',$hash);
        ensure($invite && $invite['left']>0 && $invite['expires']>time());
        $issuer = new Access($db,$db->get('device',$invite['issuer']));
        $issuer->authorizeRole($invite['access'],$invite['units']);
        $invite['left']--;
        $db->put('invite',$hash,$invite);
        $identity = array_intersect_key($invite,array_flip(['person','team','access','units']));
        if ($identity['units']) $identity['team']=$db->get('unit',$identity['units'][0])['name'];
    } else {
        $db->put('org','root',['name'=>label($input['name']),'policy'=>[]]);
        $identity = ['person'=>label($input['person']),'team'=>(string)($input['team']??''),'access'=>'owner','units'=>[]];
    }
    $actor = ['id'=>uuid(),'revoked'=>false,...$identity];
    $db->bind($key);
    $db->put('link',digest($key),['id'=>$actor['id']]);
    $db->put('device',$actor['id'],$actor);
    return $actor;
}

function unitPath(Tenant $db,array $actor): array
{
    $result=[];
    foreach ($actor['units'] as $id) {
        $result=array_merge($result,$db->get('unit',$id)['path']??[]);
    }
    return array_values(array_unique($result));
}

function validateRules(array $rules): void
{
    $lists=['models','tools','approvals','providers'];
    ensure(($rules['version']??null)===1 && !array_diff(array_keys($rules),[...$lists,'version','permissions','network','personal','full','browser','budget']));
    foreach ($rules as $key=>$value) {
        if (in_array($key,$lists,true)) {
            ensure(is_array($value) && array_is_list($value) && count($value)<=500);
            foreach ($value as $label) label($label,128);
        }
        if ($key==='permissions') ensure(in_array($value,['read','review','write'],true));
        if ($key==='budget') ensure((is_int($value)||is_float($value)) && $value>0);
        if (in_array($key,['network','personal','full','browser'],true)) ensure(is_bool($value));
    }
}
