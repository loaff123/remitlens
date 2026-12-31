import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { analyse, solve, parseJSON, parseSheet, sheet, csv } from './core.mjs'
import { demo, conflict, offset } from './presets.mjs'
const date = '2024-03-01'
const caseOf = (d, e, cap = 2, checks = []) => ({
  deposits: d.map((n, i) => ['D' + i, date, 'Desk', n]),
  entries: e.map((n, i) => ['E' + i, date, 'Desk', n]),
  lag: 0,
  cap,
  checks,
})
const copies = (n, v = 1) => Array(n).fill(v)
test('exact coverage can require forgoing the obvious single payment', () => {
  const r = solve(demo)
  assert.equal(r.covered, 30300)
  assert.equal(r.matched, 5)
  assert.equal(r.count, '4')
  assert.deepEqual(r.plan[0], ['P-301', ['Sale-B', 'Sale-C']])
  assert.deepEqual(r.question, ['P-303', 'Sale-E', '2', '2'])
  for (const yes of [true, false]) {
    const branch = solve({ ...demo, checks: [['P-303', 'Sale-E', yes]] })
    assert.equal(branch.count, '2')
    assert.equal(branch.covered, r.covered)
  }
})
test('an unmatched possibility is a distinct outcome', () => {
  const r = solve(conflict)
  assert.equal(r.count, '2')
  assert.deepEqual(r.options, [
    ['Fri', 1],
    ['Sat', 2],
    ['Sun', 2],
  ])
  assert.deepEqual(r.skips, [
    ['Fri', '0'],
    ['Sat', '1'],
    ['Sun', '1'],
  ])
})
test('equal cash prefers more whole deposits', () => {
  const r = solve(caseOf([5, 2, 3], [2, 3]))
  assert.equal(r.matched, 2)
  assert.equal(r.count, '1')
  assert.deepEqual(r.plan[0][1], [])
})
test('net zero extensions remain eligible', () => {
  assert.equal(solve(offset).count, '2')
  assert.equal(solve({ ...offset, cap: 2 }).count, '1')
})
test('a dead suffix cannot displace a feasible lower score', () => {
  const p = caseOf([200, 100], [200, -100], 2, [['D1', 'E1', true]])
  const r = solve(p)
  assert.equal(r.covered, 100)
  assert.deepEqual(r.plan[0][1], [])
  p.checks.push(['D0', 'E0', true])
  assert.deepEqual(solve(p), { error: 'infeasible' })
})
test('contradictory evidence', () => {
  const p = caseOf([3, 3], [3], 2, [
    ['D0', 'E0', true],
    ['D1', 'E0', true],
  ])
  assert.equal(solve(p).error, 'infeasible')
  p.checks[1] = ['D0', 'E0', false]
  assert.equal(solve(p).error, 'infeasible')
})
test('lag is inclusive and uses calendar days across a leap day', () => {
  const p = caseOf([10], [10])
  p.entries[0][1] = '2024-02-28'
  assert.equal(solve({ ...p, lag: 1 }).covered, 0)
  assert.equal(solve({ ...p, lag: 2 }).covered, 10)
  p.entries[0][1] = '2024-03-02'
  assert.equal(solve({ ...p, lag: 2 }).covered, 0)
  p.entries[0][1] = '2023-02-29'
  assert.throws(() => solve(p), /date/)
})
test('a condition can lower the objective or open a payout', () => {
  const r = solve({ ...demo, checks: [['P-301', 'Sale-A', true]] })
  assert.equal(r.covered, 21800)
  assert.equal(r.skips[1][1], r.count)
})
test('ranked results cannot mutate cached witnesses', () => {
  const p = structuredClone(demo),
    a = analyse(p)
  p.entries.length = 0
  a.pick().links.length = 0
  assert.deepEqual(a.pick(), solve(demo))
  for (const bad of [0, '0', '05', '5', '1.0', '1e1', '-3']) assert.throws(() => a.pick(bad), /rank/)
})
test('integer precision and extreme multiplicity across channels', () => {
  const p = caseOf(copies(200, 9999999999), copies(600, 9999999999), 1)
  p.deposits.forEach((r, i) => (r[2] = 'C' + i))
  p.entries.forEach((r, i) => (r[2] = 'C' + Math.floor(i / 3)))
  const count = String(3n ** 200n),
    r = solve(p, count)
  assert.equal(r.covered, 1999999999800)
  assert.equal(r.count, count)
  assert.deepEqual(r.plan.at(-1), ['D199', ['E599']])
  assert.equal(r.links.at(-1)[2], String(3n ** 199n))
})
test('no duplicate amounts in CSV totals, unused and skipped rows retained', () => {
  for (const p of [demo, conflict, offset]) {
    const lines = csv(p, solve(p))
      .trim()
      .split('\n')
      .slice(1)
      .map((l) => l.split(','))
    assert(lines.every((l) => l.length === 11))
    for (const [k, rows] of [
      [4, p.deposits],
      [7, p.entries],
    ]) {
      assert.equal(
        lines.reduce((s, r) => s + Number(r[k]), 0),
        rows.reduce((s, r) => s + r[3], 0),
      )
      assert.equal(lines.filter((r) => r[k] !== '').length, rows.length)
    }
  }
})
test('lossless transport and decimal or duplicate rejection', () => {
  for (const p of [
    demo,
    {
      ...demo,
      checks: [
        ['P-301', 'Sale-B', true],
        ['P-301', 'Sale-A', false],
      ],
    },
  ]) {
    assert.deepEqual(parseSheet(sheet(p).replaceAll(',', '\t')), p)
    assert.deepEqual(parseJSON(JSON.stringify(p)), p)
  }
  for (const raw of ['9999999998.9999999', '[1e3]', '{"a":1,"a":2}']) assert.throws(() => parseJSON(raw))
  assert.throws(() => parseSheet(sheet(demo).replace('5000', '50.00')), /row/)
})
test('malformed input cannot enter exports or results', () => {
  for (const patch of [
    { lag: 61 },
    { cap: 0 },
    { cap: 9 },
    { entries: [] },
    { extra: 4 },
    { deposits: [['a', date, 'D', 0]] },
    { deposits: [['Sale-A', date, 'D', 3]] },
    { checks: [['P-303', 'Sale-A', 1]] },
    ...['=A', '<x>', '@sum', '-4', 'a,b', 'a b'].map((x) => ({ entries: [[x, date, 'Desk', 4]] })),
  ])
    assert.throws(() => solve({ ...demo, ...patch }))
})
test('budget failures are explicit', () => {
  for (const [n, m, c, k, v = 1] of [
    [1, 600, 8, 'subsets'],
    [200, 600, 1, 'groups'],
    [18, 18, 1, 'states'],
    [10, 16, 2, 'transitions', 2],
  ]) {
    assert.throws(() => solve(caseOf(copies(n, v), copies(m), c)), new RegExp(k))
  }
})
test('CLI input, evidence and errors', () => {
  const run = (input, ...args) =>
    spawnSync(process.execPath, ['cli.mjs', '-', ...args], { input, encoding: 'utf8' })
  const p = readFileSync('example.json', 'utf8')
  assert.equal(run(p).stdout, readFileSync('evidence/demo.json', 'utf8'))
  for (const input of [
    '{',
    p.replace('5000', '5000.00000000000001'),
    JSON.stringify({ ...demo, checks: [['P-301', 'Sale-I', true]] }),
  ]) {
    const r = run(input)
    assert.equal(r.status, 1)
    assert.equal(r.stdout, '')
  }
})
