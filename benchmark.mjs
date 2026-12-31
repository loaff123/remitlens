// Offline, synthetic, single-process comparison. Run: taskset -c 0 node benchmark.mjs
import assert from 'node:assert/strict'
import { createContext, Script } from 'node:vm'
import { solve } from './core.mjs'

const started = performance.now()
const day = 86_400_000
const date = (i) => new Date(Date.UTC(2026, 0, 1) + i * day).toISOString().slice(0, 10)
const problem = (lag, cap) => ({ lag, cap, deposits: [], entries: [], checks: [] })
const seedBase = 20261231

function merchant(seed, signed, competing) {
  // Mulberry32. Integer choices are zero-based.
  let state = seed
  function pick(n) {
    state = (state + 0x6d2b79f5) | 0
    let x = Math.imul(state ^ (state >>> 15), 1 | state)
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x)
    return Math.floor((((x ^ (x >>> 14)) >>> 0) * n) / 2 ** 32)
  }

  const p = problem(1 + pick(4), 2 + pick(3))
  const channels = 1 + pick(2)
  const n = 5 + pick(3)
  // Plant disjoint bundles. A small price grid intentionally permits collisions.
  for (let i = 0; i < n; i++) {
    const channel = pick(channels) ? 'Web' : 'Shop'
    const paid = p.lag + pick(5)
    const sale = 250 * (3 + pick(10))
    const adjustment = signed && (!i || pick(3) === 0)
    const extra = adjustment ? -250 * (1 + pick(2)) : pick(2) * 250 * (1 + pick(8))
    for (const value of [sale, extra]) {
      if (value) p.entries.push(['E' + p.entries.length, date(paid - pick(p.lag + 1)), channel, value])
    }
    p.deposits.push(['D' + i, date(paid), channel, sale + extra])
  }
  if (competing) {
    // Add two plausible competing claims, each backed by at least one eligible sale.
    const sales = p.entries.filter((e) => e[3] > 0)
    for (let i = 0; i < 2; i++) {
      const sale = sales[pick(sales.length)]
      const paid = date((Date.parse(sale[1]) - Date.parse(date(0))) / day + pick(p.lag + 1))
      const others = sales.filter(
        (e) =>
          e !== sale &&
          e[2] === sale[2] &&
          e[1] <= paid &&
          Date.parse(paid) - Date.parse(e[1]) <= p.lag * day,
      )
      const extra = others.length && pick(2) ? others[pick(others.length)][3] : 0
      p.deposits.push(['D' + p.deposits.length, paid, sale[2], sale[3] + extra])
    }
  }
  return p
}

function dense() {
  const p = problem(0, 1)
  for (let i = 0; i < 11; i++) {
    p.entries.push(['E' + i, date(0), 'Web', 1250])
    if (i < 10) p.deposits.push(['D' + i, date(0), 'Web', 1250])
  }
  return p
}

function rolling(n, signed) {
  // Entries from days i-1, i and i+1 are eligible. The thousands digit
  // fixes the sale, the units fix the fee, and the tens identify a pair
  // of interchangeable items. Each pair independently doubles the count.
  const p = problem(2, signed ? 3 : 2)
  for (let i = 0; i < n; i++) {
    const amounts = [20000 + 1000 * (i % 5), 3000 + 10 * (Math.floor(i / 2) % 5)]
    if (signed) amounts.push(-100 - (i % 5))
    amounts.forEach((v, j) => p.entries.push(['E' + (p.cap * i + j), date(i), 'Web', v]))
    p.deposits.push(['D' + i, date(i + 1), 'Web', amounts.reduce((a, b) => a + b)])
  }
  return p
}

// Enumerate groups independently in increasing size, then entry input order.
// A positive partial excess remains viable because a later fee may reduce it.
function groups(p, [, paid, channel, target]) {
  const pool = p.entries.filter(
    ([, when, ch]) =>
      ch === channel && when <= paid && Date.parse(paid) - Date.parse(when) <= p.lag * day,
  )
  const options = [],
    path = []
  function visit(start, left, sum) {
    if (!left) {
      if (sum === target) options.push(path.slice())
      return
    }
    for (let i = start; i <= pool.length - left; i++) {
      path.push(pool[i][0])
      visit(i + 1, left - 1, sum + pool[i][3])
      path.pop()
    }
  }
  for (let size = 1; size <= p.cap; size++) visit(0, size, 0)
  return options
}

function greedy(p, constrained) {
  // Stable date sort leaves equal dates in input order. Both methods
  // pay for candidate generation. Update availability after every pick.
  const open = p.deposits
    .map((d) => ({ d, options: groups(p, d) }))
    .sort((a, b) => Date.parse(a.d[1]) - Date.parse(b.d[1]))
  const plan = []
  let covered = 0,
    matched = 0
  while (open.length) {
    let best = 0
    if (constrained) {
      for (let i = 1; i < open.length; i++) {
        const a = open[i],
          b = open[best]
        if (
          a.options.length < b.options.length ||
          (a.options.length === b.options.length && a.d[3] > b.d[3])
        )
          best = i
      }
    }
    const [{ d, options }] = open.splice(best, 1)
    const chosen = options[0] ?? []
    plan.push([d[0], chosen])
    if (!chosen.length) continue
    covered += d[3]
    matched++
    for (const item of open) {
      item.options = item.options.filter((group) => group.every((id) => !chosen.includes(id)))
    }
  }
  return { covered, matched, plan }
}

function check(p, result) {
  const entries = new Map(p.entries.map((e) => [e[0], e]))
  const deposits = new Map(p.deposits.map((d) => [d[0], d]))
  let covered = 0,
    matched = 0
  for (const [id, group] of result.plan) {
    const d = deposits.get(id)
    assert(deposits.delete(id), 'unknown or repeated deposit')
    assert(Array.isArray(group) && group.length <= p.cap, 'bad group')
    if (!group.length) continue
    let total = 0
    for (const key of group) {
      const e = entries.get(key)
      assert(entries.delete(key), 'unknown or reused entry')
      const lag = (Date.parse(d[1]) - Date.parse(e[1])) / day
      assert(e[2] === d[2] && lag >= 0 && lag <= p.lag, 'ineligible entry')
      total += e[3]
    }
    assert.equal(total, d[3], 'amount mismatch')
    covered += total
    matched++
  }
  assert.equal(deposits.size, 0, 'missing deposit')
  assert.equal(covered, result.covered)
  assert.equal(matched, result.matched)
  return [covered, matched]
}

const methods = {
  exact: solve,
  chronological: (p) => greedy(p, false),
  constrained: (p) => greedy(p, true),
}
const baselines = ['chronological', 'constrained']
const timeout = 5000
const rssLimitKiB = 384 * 1024
// The VM supplies a synchronous interrupt even for CPU-bound calls. Only
// trusted local functions run here. Cloning and checking are outside timing.
const context = createContext({})
const script = new Script('run(input)')
const rows = [],
  stress = [],
  seen = new Set()
const comparison = Object.fromEntries(
  baselines.map((name) => [name, { wins: 0, ties: 0, losses: 0, gainCents: 0 }]),
)
const compare = (a, b) => a[0] - b[0] || a[1] - b[1]
const totalCents = (p) => p.deposits.reduce((sum, d) => sum + d[3], 0)

// Out of timing, verify both branches of a one-step question. Compare
// the largest remaining tie against the first ambiguous link in file order.
function probe(p, r) {
  const [d, e, y, n] = r.question
  const first = r.links.find(([, , support]) => support !== r.count)
  const worst = (a, b) => (a > b ? a : b)
  const start = worst(BigInt(first[2]), BigInt(r.count) - BigInt(first[2]))
  const end = worst(BigInt(y), BigInt(n))
  assert(end <= start)
  assert.equal(BigInt(y) + BigInt(n), BigInt(r.count))
  for (const answer of [true, false]) {
    const branch = solve({ ...p, checks: [[d, e, answer]] })
    assert.equal(branch.count, answer ? y : n)
    assert.deepEqual(check(p, branch), [r.covered, r.matched])
    assert.equal(branch.plan.find(([id]) => id === d)[1].includes(e), answer)
  }
  return { first: [first[0], first[1], String(start)], chosen: [d, e, String(end)] }
}
function measure(p, label, expected) {
  const row = {
    ...label,
    deposits: p.deposits.length,
    entries: p.entries.length,
    lag: p.lag,
    cap: p.cap,
    cents: totalCents(p),
    time: {},
  }
  const plans = {}
  try {
    const key = JSON.stringify(p)
    assert(!seen.has(key), 'duplicate input')
    seen.add(key)
    for (const [name, run] of Object.entries(methods)) {
      context.run = run
      context.input = structuredClone(p)
      const start = performance.now()
      let r
      try {
        r = script.runInContext(context, { timeout })
      } finally {
        row.time[name] = +(performance.now() - start).toFixed(4)
      }
      if (r.error) throw new Error(r.error)
      plans[name] = r.plan
      assert(row.time[name] <= timeout, 'time limit')
      row[name] = check(p, r)
      if (name === 'exact') {
        assert.match(r.count, /^[1-9]\d*$/)
        row.optima = r.count
        if (r.question) row.review = probe(p, r)
        if (expected !== undefined || !label.competing) {
          assert.deepEqual(row.exact, [row.cents, row.deposits])
        }
        if (expected !== undefined) assert.equal(r.count, String(expected))
      }
    }
    for (const name of baselines) {
      const delta = compare(row.exact, row[name])
      if (expected === undefined) {
        const tally = comparison[name]
        tally[delta > 0 ? 'wins' : delta < 0 ? 'losses' : 'ties']++
        tally.gainCents += row.exact[0] - row[name][0]
        if (delta > 0) {
          row.witness = { input: p, plans }
        }
      }
      if (delta < 0) row.error = 'objective regression'
    }
  } catch (err) {
    row.error = String(err.message).slice(0, 160)
  }
  if (row.error) row.witness = { input: p, plans }
  return row
}

for (let i = 0; i < 220; i++) {
  const seed = seedBase + i,
    signed = !!(i & 1),
    competing = !!(i & 2)
  rows.push(measure(merchant(seed, signed, competing), { seed, signed, competing }))
}
stress.push(measure(dense(), { name: 'dense' }, 39916800n))
stress.push(measure(rolling(120, false), { name: 'rolling120' }, 2n ** 60n))
stress.push(measure(rolling(200, true), { name: 'rolling200' }, 2n ** 100n))
const peakKiB = process.resourceUsage().maxRSS
const failed = [...rows, ...stress].filter((r) => r.error).length
const review = rows.filter((r) => r.review)
const better = review.filter((r) => BigInt(r.review.chosen[2]) < BigInt(r.review.first[2]))
const summary = {
  ambiguous: review.length,
  betterQuestions: better.length,
  passed: !failed && peakKiB < rssLimitKiB,
  failed,
  cases: rows.length,
  score: ['coveredCents', 'matchedDeposits'],
  comparison,
  timeUnit: 'ms',
  wallMs: +(performance.now() - started).toFixed(3),
  peakKiB,
  rssLimitKiB,
  timeout,
}
console.log(JSON.stringify({ summary, rows, stress }))
if (!summary.passed) process.exitCode = 1
