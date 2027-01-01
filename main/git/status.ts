export function parseBranch(output: string) {
  const info = { branch: '', head: '', upstream: '', ahead: 0, behind: 0, changes: 0, conflicts: 0 }
  const entries = output.split('\0')
  for (let i = 0; i < entries.length; i++) {
    const row = entries[i]
    if (row.startsWith('# branch.oid ')) info.head = row.slice(13)
    else if (row.startsWith('# branch.head ')) info.branch = row.slice(14)
    else if (row.startsWith('# branch.upstream ')) info.upstream = row.slice(18)
    else if (row.startsWith('# branch.ab ')) {
      const [ahead, behind] = row.slice(12).split(' ')
      info.ahead = Math.abs(Number(ahead))
      info.behind = Math.abs(Number(behind))
    } else if (/^[12u?] /.test(row)) {
      info.changes++
      if (row[0] === 'u') info.conflicts++
      if (row[0] === '2') i++
    }
  }
  if (info.branch === '(detached)') info.branch = info.head.slice(0, 8)
  return info
}
