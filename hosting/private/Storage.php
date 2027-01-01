<?php
declare(strict_types=1);
// Only the installer and offline transfer command can enumerate tenants.
final class Storage
{
    private PDO $db;
    private string $suffix;
    public const VERSION = 2;
    public function __construct(array $config)
    {
        $dsn = $config['dsn'];
        $mysql = str_starts_with($dsn, 'mysql:');
        if (!$mysql && !str_starts_with($dsn, 'pgsql:')) throw new InvalidArgumentException();
        $this->db = new PDO($dsn . ($mysql ? ';charset=utf8mb4' : ''), $config['user'], $config['password'], [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_EMULATE_PREPARES => false,
            PDO::ATTR_STRINGIFY_FETCHES => true, PDO::ATTR_TIMEOUT => 4,
        ]);
        $version = $this->db->getAttribute(PDO::ATTR_SERVER_VERSION);
        $maria = stripos($version, 'mariadb') !== false;
        $floor = !$mysql ? '14.0' : ($maria ? '10.6' : '8.0');
        if (version_compare(preg_replace('/^5\.5\.5-/', '', $version), $floor, '<')) throw new RuntimeException('version');
        $this->suffix = $mysql ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin' : '';
        if ($mysql) {
            $this->db->exec('SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED');
            $this->db->exec('SET SESSION innodb_lock_wait_timeout=4');
        }
        else $this->db->exec("SET lock_timeout='4s'");
    }

    public function version(): int
    {
        return (int)$this->db->query('SELECT MAX(revision) FROM sk_version')->fetchColumn();
    }

    public function migrate(int $target = self::VERSION): void
    {
        // DDL implicitly commits on MySQL. Replay additive steps, advancing only after success.
        $this->db->exec('CREATE TABLE IF NOT EXISTS sk_version (revision INTEGER PRIMARY KEY)' . $this->suffix);
        $previous = $this->version();
        if ($previous > $target || $target > self::VERSION) throw new RuntimeException('version');
        $text = $this->suffix ? 'LONGTEXT' : 'TEXT';
        $changes = [
            1 => [
                // Credentials are looked up by digest only. No personal data in this routing table.
                'sk_route (digest VARCHAR(64) PRIMARY KEY, tenant VARCHAR(36) NOT NULL)',
                // Lexical paging per tenant and resource type. 704 bytes even with 4-byte text.
                "sk_item (tenant VARCHAR(36), kind VARCHAR(20), item VARCHAR(120), body $text NOT NULL,
                    PRIMARY KEY (tenant, kind, item))"
            ],
            2 => [
                // A replay cannot move an event to a later date. Daily totals are disposable.
                "sk_event (tenant VARCHAR(36), item VARCHAR(96), stamp VARCHAR(10) NOT NULL, body $text NOT NULL,
                    PRIMARY KEY (tenant, item))",
                "sk_day (tenant VARCHAR(36), stamp VARCHAR(10), item VARCHAR(64), body $text NOT NULL,
                    PRIMARY KEY (tenant, stamp, item))"
            ]
        ];
        foreach ($changes as $revision => $tables) {
            if ($revision <= $previous || $revision > $target) continue;
            foreach ($tables as $table) $this->db->exec("CREATE TABLE IF NOT EXISTS $table" . $this->suffix);
            $this->db->exec("INSERT INTO sk_version VALUES ($revision)");
        }
    }

    public function transaction(Closure $operation): mixed
    {
        $this->db->beginTransaction();
        try {
            $value = $operation();
            $this->db->commit();
            return $value;
        } catch (Throwable $error) {
            $this->db->rollBack();
            throw $error;
        }
    }

    // CLI cron has no user credential and may only advance maintenance.
    public function maintain(string $after, bool $recalculate=false, ?Closure $afterTick=null): string
    {
        if (PHP_SAPI!=='cli') throw new DomainException();
        $next = $this->db->prepare("SELECT tenant FROM sk_item WHERE tenant>? AND kind='org' AND item='root' ORDER BY tenant LIMIT 1");
        $next->execute([$after]);
        $id=$next->fetchColumn();
        if (!$id) return '';
        $this->transaction(function() use ($id,$recalculate,$afterTick) {
            $tenant=new Tenant($this->db,$id);
            $tenant->lock();
            if ($recalculate) { rebuild($tenant); return; }
            tick($tenant,$tenant->get('org','root')['policy']);
            if ($afterTick) $afterTick($tenant);
        });
        return $id;
    }

    // Only a live device link can select a separate quota. Invites and OAuth states also have routes.
    public function quotaIdentity(string $credential): ?string
    {
        if (!preg_match('/^[a-zA-Z0-9_-]{32,150}$/D',$credential)) return null;
        $key=digest($credential);
        $lookup=$this->db->prepare("SELECT r.tenant,i.body,o.body AS organization FROM sk_route r JOIN sk_item o ON o.tenant=r.tenant AND o.kind='org' AND o.item='root' JOIN sk_item i ON i.tenant=r.tenant AND i.item=r.digest AND i.kind='link' WHERE r.digest=?");
        $lookup->execute([$key]);
        $link=$lookup->fetch(PDO::FETCH_ASSOC);
        if (!$link) return null;
        $session=decode($link['body']);
        $org=decode($link['organization']);
        if (!$org || !currentLogin($org,$session)) return null;
        $id=$session['id'];
        $device=$this->db->prepare("SELECT body FROM sk_item WHERE tenant=? AND kind='device' AND item=?");
        $device->execute([$link['tenant'],$id]);
        $body=$device->fetchColumn();
        if (!$body || decode($body)['revoked']) return null;
        return digest($link['tenant'].'/'.$id);
    }

    public function enter(string $credential, bool $create = false): Tenant
    {
        if (!$this->db->inTransaction() || $this->version() !== self::VERSION) throw new RuntimeException('version');
        if ($create) return new Tenant($this->db, uuid());
        $lookup = $this->db->prepare('SELECT tenant FROM sk_route WHERE digest=?');
        $lookup->execute([digest($credential)]);
        $id = $lookup->fetchColumn();
        if (!$id) throw new DomainException();
        return $this->tenant($id);
    }

    // A tenant identifier alone never authenticates a member.
    public function tenant(string $id): Tenant
    {
        if (!$this->db->inTransaction() || !preg_match('/^[a-f0-9-]{36}$/D',$id) || $this->version()!==self::VERSION) throw new DomainException();
        $tenant = new Tenant($this->db, $id);
        $tenant->lock();
        return $tenant;
    }

    // Run in maintenance mode. Restrict the file like a database backup.
    private function tables(): array
    {
        $tables = ['sk_route'=>'digest,tenant','sk_item'=>'tenant,kind,item,body'];
        if ($this->version() >= 2) $tables += ['sk_event'=>'tenant,item,stamp,body','sk_day'=>'tenant,stamp,item,body'];
        return $tables;
    }

    public function dump($output): array
    {
        $hash = hash_init('sha256');
        $counts = [];
        $write = function(array $row) use ($output,$hash) {
            $line = encode($row)."\n";
            hash_update($hash, $line);
            if (fwrite($output,$line) !== strlen($line)) throw new RuntimeException('write');
        };
        $write(['shikaki', $this->version()]);
        foreach ($this->tables() as $table=>$columns) {
            $offset = 0;
            $order = match($table) {'sk_route'=>'digest','sk_item'=>'tenant,kind,item','sk_day'=>'tenant,stamp,item',default=>'tenant,item'};
            $cursor = '';
            do {
                $query = $this->db->prepare("SELECT $columns FROM $table $cursor ORDER BY $order LIMIT 250");
                $query->execute($params ?? []);
                $count = 0;
                while ($row = $query->fetch(PDO::FETCH_ASSOC)) {
                    $write([$table, array_values($row)]);
                    $params = array_map(fn($column)=>$row[$column],explode(',',$order));
                    $count++;
                }
                $offset += $count;
                if ($count > 0) $cursor = "WHERE ($order) > (" . implode(',',array_fill(0,count($params),'?')) . ')';
            } while ($count === 250);
            unset($params);
            $counts[$table] = $offset;
        }
        $footer = [$counts,hash_final($hash)];
        $line = encode($footer)."\n";
        if (fwrite($output,$line) !== strlen($line)) throw new RuntimeException('write');
        return $footer;
    }

    public function restore($file, bool $replace = false): array
    {
        return $this->transaction(function() use ($file,$replace) {
            $header = fgets($file);
            [$brand,$version] = decode($header);
            if ($brand !== 'shikaki' || $version > $this->version()) throw new DomainException();
            $hash = hash_init('sha256');
            hash_update($hash, $header);
            $counts = [];
            $statements = [];
            foreach ($this->tables() as $table=>$columns) {
                if ($replace) $this->db->exec("DELETE FROM $table");
                elseif ($this->db->query("SELECT 1 FROM $table LIMIT 1")->fetchColumn()) throw new DomainException();
                if ($version === 1 && in_array($table,['sk_event','sk_day'])) continue;
                $counts[$table] = 0;
                $marks = implode(',',array_fill(0,count(explode(',',$columns)),'?'));
                $statements[$table] = $this->db->prepare("INSERT INTO $table ($columns) VALUES ($marks)");
            }
            while (($line = fgets($file)) !== false) {
                [$table,$values] = decode($line);
                if (is_array($table)) {
                    if ($table !== $counts || !hash_equals(hash_final($hash),$values) || fgets($file) !== false)
                        throw new DomainException();
                    return [$counts,$values];
                }
                hash_update($hash,$line);
                $statements[$table]->execute($values);
                $counts[$table]++;
            }
            throw new DomainException();
        });
    }
}

final class Tenant
{
    public function __construct(private PDO $db, public readonly string $id) {}

    // No caller supplies the scope parameter. All access is serialized by the organization row.
    private function query(string $sql, array $params = []): PDOStatement
    {
        if (!$this->db->inTransaction()) throw new LogicException();
        $statement = $this->db->prepare($sql);
        $statement->execute([$this->id, ...$params]);
        return $statement;
    }

    public function lock(): void
    {
        if (!$this->query("SELECT item FROM sk_item WHERE tenant=? AND kind='org' AND item='root' FOR UPDATE")->fetchColumn())
            throw new DomainException();
    }

    public function bind(string $key): void
    {
        $this->query('INSERT INTO sk_route (tenant,digest) VALUES (?,?)',[digest($key)]);
    }

    public function discardFlow(string $key): void
    {
        $this->remove('flow',$key);
        $this->query('DELETE FROM sk_route WHERE tenant=? AND digest=?',[$key]);
    }

    public function get(string $kind, string $key): ?array
    {
        $body = $this->query('SELECT body FROM sk_item WHERE tenant=? AND kind=? AND item=?',[$kind,$key])->fetchColumn();
        return $body === false ? null : decode($body);
    }

    public function page(string $kind, string $after = '', int $limit = 500): array
    {
        $limit = min(10000,max(1,$limit));
        $rows = $this->query("SELECT item,body FROM sk_item WHERE tenant=? AND kind=? AND item>? ORDER BY item LIMIT $limit",[$kind,$after]);
        return array_map('decode',$rows->fetchAll(PDO::FETCH_KEY_PAIR));
    }

    // The total has no actor data. Authorization is applied after every lookup.
    private bool $invalidated=false;
    private function invalidateSpending(): void
    {
        if (!$this->invalidated) $this->remove('cache','monthly');
        $this->invalidated=true;
    }

    public function remove(string $kind, string $key): void
    {
        if ($kind==='allocation' || $kind==='unit') $this->invalidateSpending();
        $this->query('DELETE FROM sk_item WHERE tenant=? AND kind=? AND item=?',[$kind,$key]);
    }

    public function put(string $kind, string $key, array $value): void
    {
        if ($kind==='cache' && $key==='monthly') $this->invalidated=false;
        if (!preg_match('/^[a-zA-Z0-9_.:-]{1,120}$/D',$key)) throw new DomainException();
        $this->remove($kind,$key);
        $this->query('INSERT INTO sk_item (tenant,kind,item,body) VALUES (?,?,?,?)',[$kind,$key,encode($value)]);
    }

    public function event(string $id): ?array
    {
        $body = $this->query('SELECT body FROM sk_event WHERE tenant=? AND item=?',[$id])->fetchColumn();
        return $body === false ? null : decode($body);
    }

    public function record(string $id, array $event): void
    {
        $this->query('INSERT INTO sk_event (tenant,item,stamp,body) VALUES (?,?,?,?)',[$id,$event['day'],encode($event)]);
    }

    public function forget(string $item): void
    {
        $this->query('DELETE FROM sk_event WHERE tenant=? AND item=?',[$item]);
    }

    public function clearDays(): void
    {
        $this->invalidateSpending();
        $this->query('DELETE FROM sk_day WHERE tenant=?');
    }

    public function purge(): void
    {
        $this->query('DELETE FROM sk_event WHERE tenant=?');
        $this->clearDays();
    }

    public function events(string $after, int $limit = 250): array
    {
        $limit = max(1,min($limit,500));
        $rows = $this->query("SELECT item,body FROM sk_event WHERE tenant=? AND item>? ORDER BY item LIMIT $limit",[$after]);
        return array_map('decode',$rows->fetchAll(PDO::FETCH_KEY_PAIR));
    }

    public function days(string $from, string $to): Generator
    {
        // Use an explicit range on the joined primary key. Some engines rescan each
        // earlier page of a tuple comparison even with a matching composite index.
        $after='';
        do {
            $rows=$this->query('SELECT stamp,item,body FROM sk_day WHERE tenant=? AND stamp<=?
                AND (stamp>? OR (stamp=? AND item>?)) ORDER BY stamp,item LIMIT 1000',[$to,$from,$from,$after]);
            $count=0;
            while ($row=$rows->fetch(PDO::FETCH_NUM)) {
                [$from,$after,$body]=$row;
                yield decode($body);
                $count++;
            }
        } while ($count===1000);
    }

    public function bucket(string $day,string $id,Closure $update): void
    {
        $this->invalidateSpending();
        $args = [$day,$id];
        $old = $this->query('SELECT body FROM sk_day WHERE tenant=? AND stamp=? AND item=?',$args)->fetchColumn();
        if ($old !== false) $this->query('DELETE FROM sk_day WHERE tenant=? AND stamp=? AND item=?',$args);
        $value = $update($old === false ? null : decode($old));
        if ($value) $this->query('INSERT INTO sk_day (tenant,stamp,item,body) VALUES (?,?,?,?)',[$day,$id,encode($value)]);
    }
}

function encode(array $row): string { return json_encode($row,JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE); }
function decode(string $row): array { return json_decode($row,true,64,JSON_THROW_ON_ERROR); }
function digest(string $key): string { return hash('sha256',$key); }
function uuid(): string
{
    $v = bin2hex(random_bytes(16));
    return substr($v,0,8).'-'.substr($v,8,4).'-4'.substr($v,13,3).'-8'.substr($v,17,3).'-'.substr($v,20);
}
