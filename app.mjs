import { parseJSON, analyse, csv, parseSheet, sheet } from './core.mjs'
import { demo, conflict, offset } from './presets.mjs'
const $ = (id) => document.getElementById(id)
const models = [demo, conflict, offset]
let zh = false,
  model,
  solver,
  result,
  selected,
  mode
const t = (en, cn) => (zh ? cn : en)
const words = {
  numeric: [
    'Use integer literals only, with no decimal point or exponent.',
    '仅接受整数字面量，不可带小数点或指数。',
  ],
  duplicate: ['Repeated JSON field.', 'JSON 字段重复。'],
  local: ['Local calculations · AUD', '浏览器内计算 · 澳元'],
  title: ['Payout review', '批量到账核对'],
  intro: [
    'Find which entries belong together and where a receipt would help.',
    '查看哪些明细可归入同一笔到账，以及先查哪张凭据。',
  ],
  edit: ['Edit data', '编辑数据'],
  next: ['Next check', '建议核查'],
  undo: ['Undo last check', '撤销上条核查'],
  reset: ['Reset checks', '还原核查'],
  payouts: ['Bank deposits', '银行到账'],
  pick: ['Select a deposit to inspect its possible entries.', '选择一笔到账，查看可能的明细。'],
  meaning: [
    'Bars count optimal plans containing each entry for this deposit. They measure agreement, not probability.',
    '条形图显示有多少种最优方案将明细归入这笔到账。占比表示方案间的一致程度，并非概率。',
  ],
  witness: ['One possible allocation', '一种可行分配'],
  prev: ['Prev', '上一组'],
  rank: ['Plan', '序号'],
  go: ['Go', '跳转'],
  forward: ['Next', '下一组'],
  csv: ['Allocation CSV', '分配 CSV'],
  save: ['Input JSON', '输入 JSON'],
  result: ['Results JSON', '结果 JSON'],
  scope: [
    'Maximise deposit value first, then count. Check against original records before booking. Reload clears this session.',
    '先最大化已解释金额，再最大化到账笔数。入账前请核对原始记录。刷新会清除本次数据。',
  ],
  sheet: ['Paste table', '粘贴表格'],
  use: ['Apply', '应用'],
  cancel: ['Cancel', '取消'],
  fields: [
    'Use lag, cap, deposits, entries and checks. For table mode include one L row.',
    '使用 lag、cap、deposits、entries 和 checks。表格需一行 L。',
  ],
  row: [
    'Each data row needs ID, date, channel and integer cents.',
    '数据行需要编号、日期、渠道和整数分。',
  ],
  size: ['Use 1–200 deposits and 1–600 ledger entries.', '请提供 1 至 200 笔到账和 1 至 600 条明细。'],
  limits: ['Choose 0–60 days and 1–8 entries per deposit.', '限 0 至 60 天，每笔到账 1 至 8 条明细。'],
  id: [
    'Use distinct IDs. IDs and channels need an ASCII letter first, then letters, digits, _ or - (24 max).',
    '编号不得重复。编号与渠道以英文字母开头，仅含英文字母、数字、_ 或 -，限 24 位。',
  ],
  date: [
    'Use real dates in YYYY-MM-DD from 1900 to 2099.',
    '使用 1900 至 2099 年间有效的 YYYY-MM-DD 日期。',
  ],
  cents: [
    'Deposits must be positive. Use nonzero integer cents up to 10 digits.',
    '到账须为正数。使用不超过 10 位的非零整数分。',
  ],
  check: [
    'Check the deposit and entry IDs and the yes/no flag. Limit 2,000 checks.',
    '核对到账编号、明细编号与判断标记，最多 2000 条。',
  ],
  infeasible: [
    'These checks cannot hold together. Review the conditions and batch limits.',
    '在当前限制下无法同时满足这些条件。请检查关联和分组上限。',
  ],
}
const word = (k) => words[k][Number(zh)]
const money = (n) =>
  (n < 0 ? '−' : '') +
  '$' +
  (Math.abs(n) / 100).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const brief = (s) => (s.length > 12 ? s.slice(0, 5) + '…' + s.slice(-4) : s)
function translate() {
  document.documentElement.lang = zh ? 'zh-CN' : 'en'
  document.title = 'RemitLens · ' + word('title')
  $('lang').textContent = t('简体中文', 'English')
  document.querySelectorAll('[data-i]').forEach((e) => (e.textContent = word(e.dataset.i)))
  const old = $('sample').selectedIndex
  $('sample').setAttribute('aria-label', t('Load sample', '载入示例'))
  $('sample').replaceChildren(
    ...[
      t('Weekend sales', '周末销售'),
      t('Competing claims', '冲突到账'),
      t('Offsetting rows', '正负抵消'),
      ...(models.length > 3 ? [t('Your data', '自定义数据')] : []),
    ].map((s, i) => new Option(s, i)),
  )
  $('sample').selectedIndex = Math.max(old, 0)
}
function install(p) {
  const a = analyse(p)
  if (a.error) throw Error(a.error)
  const r = a.pick()
  solver = a
  model = p
  result = r
  selected = r.question?.[0] || p.deposits[0][0]
  render()
}
function render() {
  const { covered, matched, count, question: q, options } = result
  const fixed = options.filter(([, n], i) => n === 1 && result.skips[i][1] === '0').length
  $('stats').innerHTML = [
    t('Explained', '已解释金额'),
    t('Matched deposits', '已匹配到账'),
    t('Fixed groups', '确定分组'),
    t('Optimal plans', '最优方案数'),
  ]
    .map((s, i) => {
      const val = [money(covered), matched + ' / ' + model.deposits.length, fixed, count][i]
      return (
        '<div>' +
        s +
        '<strong class="' +
        (val.length > 11 ? 'long' : '') +
        '">' +
        val +
        '</strong></div>'
      )
    })
    .join('')
  $('yes').hidden = $('no').hidden = !q
  if (q) {
    const [d, e, y, n] = q
    $('question').textContent = t('Does ' + d + ' include ' + e + '?', d + ' 是否包含 ' + e + '？')
    $('advice').textContent = t(
      'Numbers show plans left after each answer. This check minimises the larger group. Use evidence.',
      '数字表示各答案下剩余的方案数。该核查让较大的一组尽可能小。请依据凭据选择。',
    )
    $('yes').textContent = t('Yes', '是') + ' · ' + brief(y)
    $('no').textContent = t('No', '否') + ' · ' + brief(n)
    $('yes').title = y
    $('no').title = n
  } else {
    $('question').textContent = t('One optimal plan remains.', '仅剩一种最优方案。')
    $('advice').textContent = t(
      'The rules may still leave open deposits or unused entries. Verify the source records.',
      '仍可能存在未匹配到账或未用明细。请核对原始记录。',
    )
  }
  $('policy').textContent = t(
    'Same channel · lag 0–' + model.lag + ' days · up to ' + model.cap + ' entries per deposit',
    '同渠道 · 相差 0 至 ' + model.lag + ' 天 · 每笔最多 ' + model.cap + ' 条明细',
  )
  $('history').textContent = model.checks
    .map(([d, e, yes]) => d + (yes ? ' ✓ ' : ' × ') + e)
    .join('   ·   ')
  $('undo').disabled = !model.checks.length
  showPlan()
}
function inspect() {
  const { count, links, skips, options, plan } = result
  const i = model.deposits.findIndex((d) => d[0] === selected)
  const [id, date, ch, amount] = model.deposits[i]
  $('selected').textContent = id + ' · ' + money(amount)
  $('subhead').textContent =
    date +
    ' · ' +
    ch +
    ' · ' +
    t('Matched groups · ', '匹配组合数 ') +
    (options[i][1] - Number(skips[i][1] !== '0'))
  const lookup = new Map(model.entries.map((a) => [a[0], a]))
  const rows = links.filter((a) => a[0] === selected).map(([, e, n]) => [e, n, lookup.get(e)])
  if (skips[i][1] !== '0') rows.push([t('Unmatched', '未匹配'), skips[i][1], null])
  $('support').innerHTML = rows
    .map(([e, n, line]) => {
      const width = Number((BigInt(n) * 10000n) / BigInt(count)) / 100
      const chosen = line ? plan[i][1].includes(e) : plan[i][1].length === 0
      return (
        '<div class="item"><div class="linkhead"><b>' +
        e +
        '</b><span>' +
        (line ? money(line[3]) : '—') +
        '</span></div><div class="label"><span>' +
        (line ? line[1] : '') +
        (chosen ? '<b> · ' + t('In plan', '当前方案') + '</b>' : '') +
        '</span><span>' +
        n +
        ' / ' +
        count +
        '</span></div><div class="meter ' +
        (n === count ? 'all' : '') +
        '"><i style="width:' +
        width +
        '%"></i></div></div>'
      )
    })
    .join('')
}
function showPlan() {
  const { rank, count, plan, options, skips } = result
  $('list').innerHTML = model.deposits
    .map(([d, date, ch, cents], i) => {
      const n = options[i][1]
      const open = skips[i][1] === count
      return (
        '<button data-index="' +
        i +
        '" aria-pressed="' +
        (d === selected) +
        '"><b>' +
        d +
        '</b><span class="money">' +
        money(cents) +
        '</span><small>' +
        date +
        ' · ' +
        ch +
        '</small><em class="' +
        (open ? 'none' : n > 1 ? 'alt' : '') +
        '">' +
        (open ? t('Open', '待核查') : n === 1 ? t('Fixed', '确定') : t(n + ' options', n + ' 种结果')) +
        '</em></button>'
      )
    })
    .join('')
  inspect()
  $('prev').disabled = rank === '1'
  $('forward').disabled = rank === count
  $('rank').value = rank
  $('index').textContent = t('Plan ', '方案 ') + rank + ' / ' + count
  $('bad').textContent = ''
  const ledger = new Map(model.entries.map((e) => [e[0], e[3]]))
  $('ledger').innerHTML =
    '<table><thead><tr><th>' +
    t('Deposit', '到账') +
    '</th><th>AUD</th><th>' +
    t('Net entries', '净额明细') +
    '</th></tr></thead><tbody>' +
    plan
      .map(([d, ids], i) => {
        const items = ids.map((e) => {
          const s = e + ' (' + money(ledger.get(e)) + ')'
          ledger.delete(e)
          return s
        })
        return (
          '<tr><td>' +
          d +
          '</td><td>' +
          money(model.deposits[i][3]) +
          '</td><td>' +
          (items.join(' · ') || t('Open', '未匹配')) +
          '</td></tr>'
        )
      })
      .join('') +
    '</tbody></table>'
  $('left').textContent =
    t('Unused entries', '未用明细') +
    ' · ' +
    ([...ledger].map(([id, v]) => id + ' (' + money(v) + ')').join(', ') || t('None', '无'))
}
$('list').onclick = (e) => {
  const b = e.target.closest('button')
  if (!b) return
  for (const a of $('list').children) a.setAttribute('aria-pressed', String(a === b))
  selected = model.deposits[b.dataset.index][0]
  inspect()
  if (innerWidth <= 820) $('selected').focus()
}
function jump(s) {
  try {
    result = solver.pick(s)
    showPlan()
  } catch {
    $('bad').textContent =
      t('Enter a whole plan number from 1 to ', '请输入 1 至以下上限的整数 ') + result.count
  }
}
$('jump').onsubmit = (e) => {
  e.preventDefault()
  jump($('rank').value)
}
$('prev').onclick = () => jump(String(BigInt(result.rank) - 1n))
$('forward').onclick = () => jump(String(BigInt(result.rank) + 1n))
function scenario(checks) {
  try {
    install({ ...model, checks })
  } catch (e) {
    $('bad').textContent = errorText(e)
    $('bad').scrollIntoView({ block: 'center' })
  }
}
for (const id of ['yes', 'no'])
  $(id).onclick = () => scenario([...model.checks, [...result.question.slice(0, 2), id === 'yes']])
$('undo').onclick = () => scenario(model.checks.slice(0, -1))
$('sample').onchange = $('reset').onclick = () => install(models[$('sample').value])
$('lang').onclick = () => {
  zh = !zh
  translate()
  render()
}
function errorText(e) {
  if (e instanceof SyntaxError) return t('Invalid JSON', 'JSON 语法错误')
  if (Object.hasOwn(words, e.message)) return word(e.message)
  return t(
    'Search limit reached. Narrow the date window or split independent channels.',
    '搜索超限。缩短日期窗口或分开计算不同渠道。',
  )
}
const dialog = document.querySelector('dialog')
$('edit').onclick = () => {
  const drafts = { sheet: sheet(model), asjson: JSON.stringify(model, null, 2) }
  mode = null
  for (const key of Object.keys(drafts))
    $(key).onclick = () => {
      if (mode) drafts[mode] = $('raw').value
      mode = key
      for (const k of Object.keys(drafts)) $(k).setAttribute('aria-pressed', String(k === key))
      document.querySelector('label[for=raw]').textContent =
        mode === 'sheet'
          ? t(
              'Paste comma or tab rows without headers. L,days,cap. D for deposits or E for entries, then ID,date,channel,cents. Y or N,deposit ID,entry ID sets a check. Use aliases only.',
              '粘贴逗号或制表符分隔的数据，无表头。L,天数,分组上限。D 表示到账，E 表示明细，后接编号,日期,渠道,整数分。Y 或 N,到账编号,明细编号表示核查。仅用代号。',
            )
          : t(
              'Replace the entire case. Use integer cents, YYYY-MM-DD and anonymous IDs.',
              '替换整个案例，使用整数分、YYYY-MM-DD 日期和匿名编号。',
            )
      $('raw').value = drafts[key]
      $('error').textContent = ''
    }
  $('sheet').click()
  dialog.showModal()
}
$('cancel').onclick = () => dialog.close()
$('use').onclick = () => {
  try {
    const raw = $('raw').value
    install(mode === 'sheet' ? parseSheet(raw) : parseJSON(raw))
    models[3] = model
    translate()
    $('sample').selectedIndex = 3
    dialog.close()
  } catch (e) {
    $('error').textContent = errorText(e)
  }
}
function download(name, body) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([body], { type: name.endsWith('csv') ? 'text/csv' : 'application/json' }),
  )
  a.download = 'remitlens-' + name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 3000)
}
$('csv').onclick = () => download('allocation.csv', csv(model, result))
$('save').onclick = () => download('case.json', JSON.stringify(model, null, 2) + '\n')
$('result').onclick = () => download('results.json', JSON.stringify(result, null, 2) + '\n')
translate()
install(demo)
