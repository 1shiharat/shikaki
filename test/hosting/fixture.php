<?php
declare(strict_types=1);

// Recovery tests can drop tables. Require an isolated database and a local socket even when invoked directly.
function fixtureEndpoint(string $engine, string $dsn): array
{
    $pattern = match ($engine) {
        'pg' => '~^pgsql:host=(/[^;,\x00-\x1f]+);port=([1-9][0-9]{0,4});dbname=shikaki_test$~D',
        'mysql', 'maria' => '~^mysql:unix_socket=(/[^;,\x00-\x1f]+);dbname=shikaki_test$~D',
        default => throw new DomainException('Unknown engine')
    };
    if (preg_match($pattern, $dsn, $parts) !== 1 || (int)($parts[2] ?? 0) > 65535) {
        throw new DomainException('Expected a local shikaki_test socket');
    }
    return ['host'=>$parts[1], 'port'=>$parts[2] ?? ''];
}

function fixtureConnection(string $engine): array
{
    $directory = getenv('TEST_PDO_DIR');
    if (!$directory || !in_array($engine, ['mysql','maria','pg'], true)) {
        throw new DomainException('Missing test configuration');
    }
    $config = json_decode(file_get_contents($directory.'/'.$engine.'.json'), true, 32, JSON_THROW_ON_ERROR);
    fixtureEndpoint($engine, $config['dsn']);
    return $config;
}

if (realpath($_SERVER['SCRIPT_FILENAME']) === __FILE__) {
    $engine = $argv[1];
    echo json_encode(fixtureEndpoint($engine, fixtureConnection($engine)['dsn']), JSON_THROW_ON_ERROR);
}
