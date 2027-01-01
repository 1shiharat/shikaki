<?php
declare(strict_types=1);

// Claim the reporting period under the tenant lock. Network I/O follows commit.
function prepareSummary(Tenant $db,?array $destination,int $now): ?array
{
    if (!$destination) return null;
    $url=$destination['url']??'';
    $parts=parse_url($url);
    if (($parts['scheme']??null)!=='https' || empty($parts['host']) ||
        array_intersect(['user','pass','query','fragment'],array_keys($parts))) return null;
    $actor=$db->get('device',$destination['actor']??'');
    if (!$actor || $actor['revoked'] || $actor['access']!=='owner') return null;
    $monday=$now-((int)gmdate('N',$now)-1)*86400;
    $from=gmdate('Y-m-d',$monday-7*86400);
    $until=gmdate('Y-m-d',$monday-86400);
    if ($db->get('weekly',$from)) return null;
    $org=$db->get('org','root');
    $query=['axis'=>'org','mine'=>false,'from'=>$from,'until'=>$until];
    $row=statistics(new Access($db,$actor),$org,$query)['statistics']['rows'][0]??null;
    $db->put('weekly',$from,['at'=>$now,'suppressed'=>!$row]);
    if (!$row) return null;
    $key=digest($db->id.$from);
    audit($db,$actor,'summary',$key);
    $values=array_intersect_key($row,array_flip(['calls','failures','active','tokens','cost','denials','retries']));
    return ['key'=>$key,'url'=>$url,'payload'=>['from'=>$from,'until'=>$until]+$values];
}

function deliverSummary(array $pending): bool
{
    $request=curl_init($pending['url']);
    curl_setopt_array($request,[
        CURLOPT_PROTOCOLS=>CURLPROTO_HTTPS,
        CURLOPT_FOLLOWLOCATION=>false,
        CURLOPT_HTTPHEADER=>['Content-Type: application/json','Idempotency-Key: '.$pending['key']],
        CURLOPT_POSTFIELDS=>encode($pending['payload']),
        CURLOPT_WRITEFUNCTION=>static fn($handle,$body)=>strlen($body),
        CURLOPT_TIMEOUT=>4
    ]);
    $ok=curl_exec($request);
    $code=curl_getinfo($request,CURLINFO_RESPONSE_CODE);
    return $ok && $code>=200 && $code<300;
}
