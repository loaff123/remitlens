// All money is integer cents. Counts and entry sets use BigInt.
const integer = (v, a, b) => Number.isInteger(v) && a <= v && v <= b
const id = (x) => typeof x === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,23}$/.test(x)
const requireThat = (ok, msg) => {
  if (!ok) throw new Error(msg)
}
function day(s) {
  requireThat(typeof s === 'string' && /^(19|20)\d\d-\d\d-\d\d$/.test(s), 'date')
  const ms = Date.parse(s + 'T00:00:00Z')
  requireThat(Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === s, 'date')
  return ms / 86400000
}
export function validate(p) {
  requireThat(p && Object.keys(p).sort().join(',') === 'cap,checks,deposits,entries,lag', 'fields')
  requireThat(integer(p.lag, 0, 60) && integer(p.cap, 1, 8), 'limits')
  const ids = new Set()
  for (const side of ['deposits', 'entries']) {
    const rows = p[side]
    requireThat(Array.isArray(rows) && integer(rows.length, 1, side === 'deposits' ? 200 : 600), 'size')
    for (const a of rows) {
      requireThat(Array.isArray(a) && a.length === 4, 'row')
      const [name, date, channel, cents] = a
      requireThat(id(name) && id(channel) && !ids.has(name), 'id')
      ids.add(name)
      day(date)
      requireThat(
        integer(cents, side === 'deposits' ? 1 : -9999999999, 9999999999) && cents !== 0,
        'cents',
      )
    }
  }
  requireThat(Array.isArray(p.checks) && p.checks.length <= 2000, 'check')
  const d = new Set(p.deposits.map((a) => a[0])),
    e = new Set(p.entries.map((a) => a[0]))
  for (const row of p.checks)
    requireThat(
      Array.isArray(row) &&
        row.length === 3 &&
        d.has(row[0]) &&
        e.has(row[1]) &&
        typeof row[2] === 'boolean',
      'check',
    )
}
const bit = (i) => 1n << BigInt(i)
export function analyse(input) {
  validate(input)
  const { deposits, entries, checks, cap, lag } = structuredClone(input)
  const days = entries.map((e) => day(e[1]))
  const requirements = new Map(),
    excluded = new Set()
  let impossible = false
  for (const [d, e, yes] of checks) {
    if (yes) {
      if (requirements.has(e) && requirements.get(e) !== d) impossible = true
      requirements.set(e, d)
    } else excluded.add(d + ':' + e)
  }
  if (impossible) return { error: 'infeasible' }
  const base = deposits.length + 1
  const budget = { nodes: 0, groups: 0, states: 0, transitions: 0 }
  const rows = deposits.map(([d, date, c, target], i) => {
    const dateN = day(date)
    const free = [],
      fixed = [],
      choices = []
    let fixedValue = 0,
      fixedMask = 0n
    entries.forEach(([e, , ch, v], j) => {
      const eligible =
        c === ch && days[j] <= dateN && days[j] >= dateN - lag && !excluded.has(d + ':' + e)
      if (requirements.get(e) === d) {
        if (!eligible) impossible = true
        fixed.push(j)
        fixedValue += v
        fixedMask |= bit(j)
      } else if (eligible && !requirements.has(e)) free.push(j)
    })
    if (fixed.length > cap) impossible = true
    return {
      i,
      dateN,
      c,
      target,
      free,
      fixed,
      fixedValue,
      fixedMask,
      choices,
      links: new Map(),
      skip: 0n,
      possible: 0,
    }
  })
  if (impossible) return { error: 'infeasible' }
  // Enumerate each index subset once. Extending a hit can add a zero-net pair.
  for (const row of rows) {
    const { free, fixed, choices, target } = row
    const selected = fixed.slice()
    function visit(start, total, mask) {
      requireThat(++budget.nodes <= 2000000, 'subsets')
      if (total === target) {
        requireThat(++budget.groups <= 60000, 'groups')
        choices.push({ mask, indices: selected.slice().sort((a, b) => a - b), score: target * base + 1 })
      }
      if (selected.length === cap) return
      for (let k = start; k < free.length; k++) {
        const j = free[k]
        selected.push(j)
        visit(k + 1, total + entries[j][3], mask | bit(j))
        selected.pop()
      }
    }
    visit(0, row.fixedValue, row.fixedMask)
    if (!fixed.length) choices.push({ mask: 0n, indices: [], score: 0 })
    if (!choices.length) return { error: 'infeasible' }
  }
  // Group channels, then sweep dates. Only retain used entries needed again.
  const order = rows
    .slice()
    .sort((a, b) => (a.c < b.c ? -1 : a.c > b.c ? 1 : a.dateN - b.dateN || a.i - b.i))
  let future = 0n
  for (let i = order.length - 1; i >= 0; i--) {
    const row = order[i]
    row.after = future
    row.memo = new Map()
    for (const g of row.choices) future |= g.mask
  }
  const terminal = { count: 1n, score: 0, paths: 0n }
  const get = (i, used) => (i === order.length ? terminal : order[i].memo.get(used))
  function best(i, used) {
    const prev = get(i, used)
    if (prev) return prev
    requireThat(++budget.states <= 120000, 'states')
    const row = order[i]
    let score = -1,
      count = 0n
    for (const g of row.choices) {
      requireThat(++budget.transitions <= 3000000, 'transitions')
      if (used & g.mask) continue
      const next = best(i + 1, (used | g.mask) & row.after)
      if (next.count === 0n) continue
      const value = next.score + g.score
      if (value > score) {
        score = value
        count = next.count
      } else if (score === value) count += next.count
    }
    const node = { score, count, paths: 0n }
    row.memo.set(used, node)
    return node
  }
  const root = best(0, 0n)
  if (!root.count) return { error: 'infeasible' }
  root.paths = 1n
  function* optimal(i, used, node) {
    const row = order[i]
    for (const g of row.choices) {
      if (used & g.mask) continue
      const mask = (g.mask | used) & row.after
      const next = get(i + 1, mask)
      if (next.count && next.score + g.score === node.score) yield { g, next, mask }
    }
  }
  // Multiply optimal prefix multiplicity by suffix count on each optimal arc.
  for (const [i, row] of order.entries()) {
    const enabled = new Set()
    for (const [used, node] of row.memo) {
      if (!node.paths) continue
      for (const { g, next } of optimal(i, used, node)) {
        enabled.add(g)
        next.paths += node.paths
        const width = node.paths * next.count
        if (!g.mask) row.skip += width
        for (const j of g.indices) row.links.set(j, (row.links.get(j) || 0n) + width)
      }
    }
    row.possible = enabled.size
  }
  requireThat(terminal.paths === root.count, 'paths')
  const links = [],
    skips = [],
    options = []
  let question = null,
    worst = root.count
  for (const row of rows) {
    const name = deposits[row.i][0]
    skips.push([name, String(row.skip)])
    options.push([name, row.possible])
    for (const [j, n] of [...row.links].sort((a, b) => a[0] - b[0])) {
      const entry = entries[j][0],
        other = root.count - n
      links.push([name, entry, String(n)])
      const size = n > other ? n : other
      if (size < worst) {
        worst = size
        question = [name, entry, String(n), String(other)]
      }
    }
  }
  const summary = {
    covered: Math.floor(root.score / base),
    matched: root.score % base,
    count: String(root.count),
    links,
    skips,
    options,
    question,
  }
  function pick(rank = '1') {
    requireThat(
      typeof rank === 'string' &&
        /^[1-9]\d*$/.test(rank) &&
        rank.length <= summary.count.length &&
        BigInt(rank) <= root.count,
      'rank',
    )
    let n = BigInt(rank),
      used = 0n,
      node = root
    const plan = Array(rows.length)
    for (const [i, row] of order.entries()) {
      for (const { g, next, mask } of optimal(i, used, node)) {
        if (n > next.count) {
          n -= next.count
          continue
        }
        plan[row.i] = [deposits[row.i][0], g.indices.map((j) => entries[j][0])]
        used = mask
        node = next
        break
      }
      requireThat(plan[row.i], 'rank')
    }
    return { ...structuredClone(summary), rank, plan }
  }
  return { pick, count: summary.count, budget }
}
export function solve(p, rank = '1') {
  const a = analyse(p)
  return a.error ? a : a.pick(rank)
}
// Use one amount per source row so column totals survive regrouping.
export function csv(p, r) {
  const ledger = new Map(p.entries.map((e) => [e[0], e]))
  const rows = [
    [
      'status',
      'deposit',
      'date',
      'channel',
      'deposit_cents',
      'entry',
      'entry_date',
      'net_cents',
      'link_support',
      'optimal_plans',
      'rank',
    ],
  ]
  const support = new Map(r.links.map(([d, e, n]) => [d + ':' + e, n]))
  r.plan.forEach(([d, ids], i) => {
    if (!ids.length) rows.push(['open', ...p.deposits[i], '', '', '', '', r.count, r.rank])
    ids.forEach((id, k) => {
      const [e, date, , net] = ledger.get(id)
      const [name, when, c, amount] = p.deposits[i]
      rows.push([
        'candidate',
        name,
        when,
        c,
        k ? '' : amount,
        e,
        date,
        net,
        support.get(d + ':' + e),
        r.count,
        r.rank,
      ])
      ledger.delete(id)
    })
  })
  for (const [e, date, c, v] of ledger.values())
    rows.push(['unused', '', '', c, '', e, date, v, '', r.count, r.rank])
  return rows.map((r) => r.join(',')).join('\n') + '\n'
}

export function parseSheet(text) {
  const p = { deposits: [], entries: [], checks: [] }
  let settings = false
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue
    const [code, ...a] = line.split(/[,\t]/).map((s) => s.trim())
    if (code === 'D' || code === 'E') {
      requireThat(a.length === 4 && /^-?\d+$/.test(a[3]), 'row')
      p[code === 'D' ? 'deposits' : 'entries'].push([a[0], a[1], a[2], Number(a[3])])
    } else if (code === 'Y' || code === 'N') {
      requireThat(a.length === 2, 'check')
      p.checks.push([a[0], a[1], code === 'Y'])
    } else {
      requireThat(
        code === 'L' && !settings && a.length === 2 && a.every((x) => /^\d+$/.test(x)),
        'fields',
      )
      settings = true
      ;[p.lag, p.cap] = a.map(Number)
    }
  }
  validate(p)
  return p
}
export function sheet(p) {
  return [
    ['L', p.lag, p.cap],
    ...p.deposits.map((a) => ['D', ...a]),
    ...p.entries.map((a) => ['E', ...a]),
    ...p.checks.map(([d, e, v]) => [v ? 'Y' : 'N', d, e]),
  ]
    .map((r) => r.join(','))
    .join('\n')
}

// Check numeric tokens before floating point conversion can round fractional cents.
// Counting object keys also detects duplicate JSON properties lost by JSON.parse.
export function parseJSON(text) {
  let keys = 0
  const data = JSON.parse(text, (_, v) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) keys += Object.keys(v).length
    return v
  })
  const bare = text.replace(/"(?:[^"\\]|\\.)*"/g, '""')
  requireThat((bare.match(/:/g) || []).length === keys, 'duplicate')
  requireThat(!/[.eE]/.test(bare.replace(/true|false/g, '')), 'numeric')
  return data
}
