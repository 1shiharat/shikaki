const {
  workerData: { op, input },
  parentPort
} = require('node:worker_threads')
parentPort.postMessage(
  {
    count: () => String(Array.from(input).length),
    sort: () => input.split('\n').sort().join('\n'),
    uppercase: () => input.toUpperCase(),
    json: () => JSON.stringify(JSON.parse(input), null, 2)
  }[op as 'count' | 'sort' | 'uppercase' | 'json']()
)
