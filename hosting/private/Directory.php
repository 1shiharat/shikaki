<?php
declare(strict_types=1);
function directory(Access $access): array
{
    $db=$access->db;
    $units=array_filter($db->page('unit','',10000),fn($u)=>!$access->limited || $access->can('read',$u['id']) || $access->can('manage',$u['id']));
    $people=[];
    foreach ($db->page('device','',10000) as $device) {
        if ($device['id']===$access->actor['id'] || $access->manages($device)
            || $access->can('read',$device['units'][0]??'') || !$device['revoked'] && (array_intersect($access->actor['units'],$device['units'])||(!$access->actor['units']&&!$device['units']))) {
            if (!$access->can('manage') && !$access->manages($device) && $device['id']!==$access->actor['id']) unset($device['connections']);
            $people[]=$device+['editable'=>$access->manages($device)];
        }
    }
    $roles=[];
    foreach (RIGHTS as $role=>$rights) $roles[]=['id'=>$role,'name'=>$role,'rights'=>$rights];
    return ['people'=>$people,'departments'=>array_values($units),'roles'=>[...$roles,...array_values($db->page('role'))]];
}

function organize(Access $access, string $action, array $p): array
{
    $db=$access->db;
    switch ($action) {
        case 'directory': return directory($access);
        case 'unit':
            $id=uuid();
            $parent=!empty($p['parent']) ? $db->get('unit',$p['parent']) : null;
            ensure(empty($p['parent']) || $parent!==null);
            ensure($access->can('manage',$p['parent']??'') && ($parent['kind']??'')!=='team');
            ensure(in_array($p['kind'],['department','team'],true) && count($parent['path']??[])<12);
            $db->put('unit',$id,['id'=>$id,'name'=>label($p['name']),'kind'=>$p['kind'],
                'path'=>[...($parent['path']??[]),$id]]);
            return ['created'=>$id];
        case 'role':
            ensure($access->can('administer') && is_array($p['rights']));
            $id=uuid();
            ensure(!array_diff($p['rights'],['invite','read','manage','use','publish','govern']));
            $db->put('role',$id,['id'=>$id,'name'=>label($p['name']),'rights'=>array_values($p['rights'])]);
            return ['created'=>$id];
        case 'bulk':
            ensure(count($p['entries'])>=1 && count($p['entries'])<=200);
            $links=[];
            foreach ($p['entries'] as $entry) $links[]=invite($access,$entry);
            return ['links'=>$links];
        case 'assign':
            ensure(count($p['ids'])>=1 && count($p['ids'])<=200);
            ensure(isset($p['access']) || isset($p['units']));
            foreach ($p['ids'] as $id) {
                $person=$db->get('device',$id);
                ensure($person && !$person['revoked'] && $access->manages($person));
                $units=isset($p['units']) ? array_values($p['units']) : $person['units'];
                $role=$p['access']??$person['access'];
                $access->authorizeRole($role,$units);
                $person['access']=$role;
                if (isset($p['units'])) {
                    $person['units']=$units;
                    $person['team']=$units ? $db->get('unit',$units[0])['name'] : '';
                }
                $db->put('device',$id,$person);
            }
            return [];
        case 'retire':
            $person=$db->get('device',$p['id']);
            $next=$db->get('device',$p['successor']);
            ensure($person && $next && !$next['revoked'] && $person['id']!==$next['id'] && $access->manages($person));
            ensure($access->manages($next) || $next['id']===$access->actor['id']);
            foreach (['schedule','work','share','handoff'] as $kind) {
                foreach ($db->page($kind,'',10000) as $id=>$record) {
                    foreach (['owner','to','approver','notify'] as $field) {
                        if (($record[$field]??'')!==$person['id']) continue;
                        $record[$field]=$next['id'];
                        $record['revision']=($record['revision']??0)+1;
                        $db->put($kind,$id,$record);
                    }
                }
            }
            $db->remove('secrets',$person['id']);
            $db->put('device',$person['id'],array_replace($person,['revoked'=>true,'connections'=>0]));
            return [];
        default: throw new DomainException();
    }
}
