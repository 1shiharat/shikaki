import fs from 'node:fs'
const directory = 'hosting/private/'
for (const file of fs.readdirSync(directory).filter((file) => file.endsWith('.php'))) {
  const source = fs.readFileSync(directory + file, 'utf8')
  if (
    file !== 'Storage.php' &&
    /\b(?:PDO|mysqli|pg_query|SELECT\s+.+FROM\b|INSERT INTO|DELETE FROM|UPDATE sk_)\b/i.test(source)
  )
    throw Error('Use the authorized storage boundary in ' + file)
  if (file === 'Storage.php') {
    const scoped = source.split('final class Tenant')[1]
    for (const line of scoped.split('\n')) {
      if (/\b(?:DELETE FROM|SELECT .* FROM|UPDATE sk_)/.test(line) && !line.includes('WHERE tenant=?'))
        throw Error('Unscoped read or change')
      if (line.includes('INSERT INTO') && !line.includes('(tenant,')) throw Error('Unscoped insert')
    }
    if (
      scoped.split('->prepare(').length !== 2 ||
      /->(?:exec|query)\(/.test(scoped.replaceAll('$this->query(', ''))
    )
      throw Error('Use Tenant.query')
  }
}
