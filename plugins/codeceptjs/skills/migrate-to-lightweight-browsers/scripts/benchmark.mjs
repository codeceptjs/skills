import { spawn, execFileSync } from 'node:child_process'

const [grep, runs, ...configs] = process.argv.slice(2)
const median = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]

function treeRss(root) {
  const rows = execFileSync('ps', ['-eo', 'pid=,ppid=,rss=']).toString().trim().split('\n').map(row => row.trim().split(/\s+/).map(Number))
  const tree = new Set([root])
  for (let size = 0; size !== tree.size; ) {
    size = tree.size
    for (const [pid, ppid] of rows) if (tree.has(ppid)) tree.add(pid)
  }
  return rows.reduce((sum, [pid, , rss]) => (tree.has(pid) ? sum + rss : sum), 0) / 1024
}

function measure(config) {
  return new Promise(resolve => {
    const started = Date.now()
    let peak = 0
    let log = ''
    const child = spawn('npx', ['codeceptjs', 'run', '-c', config, '--grep', grep])
    const timer = setInterval(() => (peak = Math.max(peak, treeRss(child.pid))), 250)
    child.stdout.on('data', chunk => (log += chunk))
    child.stderr.on('data', chunk => (log += chunk))
    child.on('close', code => {
      clearInterval(timer)
      const summary = log.match(/(?:OK|FAIL)\s+\|.*?(?=\/\/|\n)/)?.[0].trim() ?? 'no summary'
      resolve({ config, code, summary, seconds: (Date.now() - started) / 1000, peak })
    })
  })
}

const results = []
for (let run = 0; run <= Number(runs); run++) {
  for (const config of configs) {
    const result = await measure(config)
    console.log(run ? `run ${run}` : 'warm-up', config, `exit ${result.code}`, result.summary, `${result.seconds.toFixed(1)}s`)
    if (run) results.push(result)
  }
}

console.table(
  configs.map(config => {
    const own = results.filter(result => result.config === config)
    return {
      config,
      'green runs': `${own.filter(result => result.code === 0).length}/${own.length}`,
      'median, s': median(own.map(result => result.seconds)).toFixed(1),
      'peak RSS, MiB': Math.round(median(own.map(result => result.peak))),
    }
  }),
)
