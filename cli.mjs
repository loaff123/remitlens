import { parseJSON, solve, csv } from './core.mjs'
import { demo } from './presets.mjs'
import { readFileSync } from 'node:fs'
try {
  const [cmd, ...args] = process.argv.slice(2)
  if (!cmd) throw Error('usage')
  const p =
    cmd === 'demo' ? demo : parseJSON(readFileSync(cmd === '-' || cmd === 'batch' ? 0 : cmd, 'utf8'))
  if (cmd === 'batch' && !args.length)
    console.log(JSON.stringify(p.map(({ input, rank }) => solve(input, rank))))
  else {
    const exportRows = args.at(-1) === '--csv'
    if (exportRows) args.pop()
    if (cmd === 'batch' || args.length > 1) throw Error('usage')
    const r = solve(p, args[0])
    if (r.error) throw Error(r.error)
    process.stdout.write(exportRows ? csv(p, r) : JSON.stringify(r, null, 2) + '\n')
  }
} catch (err) {
  console.error(
    'RemitLens · ' +
      (err instanceof SyntaxError ? 'JSON' : err.code || err.message) +
      ' · node cli.mjs demo|FILE|- [RANK] [--csv] or batch',
  )
  process.exitCode = 1
}
