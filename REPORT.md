# Recovering merchant batches without payout IDs

A match for one deposit can consume the only entries that explain another. [Microsoft's matching rules](https://learn.microsoft.com/en-us/dynamics365/finance/cash-bank-management/set-up-bank-reconciliation-matching-rules) describe first matches and manual handling of multiple matches. [Oracle's documentation](https://docs.oracle.com/en/cloud/saas/account-reconcile-cloud/suarc/admin_trans_match_overview_matching_engine_100x0f827b25.html) covers subset matching and date tolerance. These motivate the review task. The policies below are standalone baselines. No vendor product was benchmarked. The value of the suggested question to human reviewers remains untested.

## How the result is computed

1. In core.mjs, bind required entries to their owners and remove forbidden links. Enumerate eligible subsets in index order with the required entries included. Continue past an exact hit because additional entries can cancel. Add a skip choice only for a deposit without requirements.
2. Sweep deposits by channel, date and original index. Each memo key combines the position with a bit mask of already used entries still present in some future candidate. Dropping all other bits preserves every legal continuation. For D deposits, maximise cents × (D + 1) + matches. Even one cent outweighs every possible change in count, and the packed score stays below 4.02 × 10¹⁴, exactly representable as an integer.
3. The terminal node has one completion. Among disjoint choices with a feasible child, retain the largest score and sum the tied child counts using BigInt. Each assignment has exactly one path because each deposit picks a single unordered ID subset. An empty root means inconsistent checks. With no checks the all-open assignment is always feasible.
4. Pass prefix counts forward along optimal arcs. A link's support sums prefix count times child count on arcs containing it. The same multiplication gives skip counts. The number of distinct groups is a separate statistic, including the empty group when reachable. To retrieve rank k, subtract whole child counts until the kth path falls inside a child. Input order can change ranks.
5. For each uncertain link with support s among T optimal plans, compute max(s, T − s). Pick the smallest value, breaking ties by input deposit and entry order. Both answers retain the same optimal score for that question. An arbitrary manual constraint can lower the score or be infeasible. There is no guarantee for longer sequences of questions.

The browser and CLI share this engine. The JSON result reports covered cents, matched count, total count, positive link supports, skips per deposit, distinct options, a question (IDs and yes/no counts, or null), rank and plan. Counts that can grow combinatorially travel as decimal strings. Unassigned entries contribute no extra permutations.

Complexity is exponential in dense overlapping windows. Enumeration stops above 2,000,000 subset visits or 60,000 nonempty candidates (errors `subsets`, `groups`). The optimisation pass stops above 120,000 memo states or 3,000,000 candidate scans (`states`, `transitions`). These are work limits, not latency guarantees. The browser solves synchronously. No partial optimum is returned on failure.

## Evidence and failure criteria

All inputs are synthetic. The [independent reference](reference.py) assigns each entry to a deposit or to no owner and enumerates the Cartesian product. Its seed is 20261231. The gate requires at least 300 cases, exact agreement including ranked plan sets, supports, choices and question, and at least five rejected corruptions. [Results](evidence/reference.json) cover 570 cases, 435 with signed adjustments, 194 conditioned, 91 infeasible, 128 ambiguous and 1,231 feasible ranks. All 11 deliberate corruptions were detected.

Independent review found that adding a deposit score to an impossible suffix could make a dead path look attractive. With same-day deposits 200 and 100 cents, entries +200 and −100 and the negative required in the second deposit, the first must remain open. The recurrence now discards zero-count children. The [15 tests](test.mjs) also exercise cancellation, huge counts, malformed inputs and all four limits. Review added raw JSON number checks before rounding, separate handling of open choices and an explicit custom-data label.

[Paired measurements](evidence/benchmark.json) use Mulberry32 seeds 20261231 through 20261450. Each of four strata has 55 batches, crossing signed adjustments with extra competing claims. Each batch starts with 5–7 planted deposits, adds zero or two claims and uses no checks. A coarse price grid encourages collisions. Both greedy policies take the first remaining exact group by size then input order. One proceeds by date, the other prioritises the fewest available groups, then highest value, then date. All three methods pay for group generation with the same 5-second limit per input on one CPU. Cloning, validation of returned plans and rerunning both answers are outside method timings.

| Baseline | Exact wins | Ties | Losses | Extra cents explained across 220 cases |
|---|---:|---:|---:|---:|
| Chronological | 102 | 118 | 0 | 249750 |
| Constrained first | 59 | 161 | 0 | 107750 |

A win can be on the second criterion alone. The file retains differing plans and inputs. The gains measure coverage, not money recovered or correct identification. In 160 ambiguous cases the recommended check reduced the worst remaining count 28 times versus asking about the first uncertain link, with 132 ties. At seed 20261253 the worst branch fell from 40 to 24 of 48 plans.

| Stress case | Deposits / entries | Optima | Exact ms |
|---|---:|---:|---:|
| Same-day interchangeable sales | 10 / 11 | 11! | 11.88 |
| Short windows | 120 / 240 | 2⁶⁰ | 4.76 |
| Short windows with adjustments | 200 / 600 | 2¹⁰⁰ | 15.27 |

The gate rejects an invalid assignment, regression, wrong planted coverage or stress count, time failure or peak RSS above 384 MiB. All three methods tied on stress coverage. Across 223 inputs the exact calls took 181.27 ms total versus 88.65 and 59.89 ms for the baselines. Whole harness time was 603.61 ms with peak RSS 90,684 KiB on Linux x86-64, AMD EPYC 9V74. This is one run, sensitive to load and runtime warm-up. Wide connected windows can fail even with fewer entries.

[Browser checks](evidence/browser.txt) use Chromium at 320, 390, 768 and 1366 CSS pixels on the project subpath. They exercise keyboard controls, language switching, imports, rejection cases, downloads against CLI output, large ranks, undo, refresh, resource paths and console errors. Twelve automated scans reported no violations. Additional checks cover contrast flags. These checks do not establish physical phone or screen reader usability.

## Reproduce

From a fresh checkout or unzipped source on Linux with the versions in runtime.lock, run the following before installing optional QA tools. Use an allowed core if CPU 0 is unavailable. Archive generation in Git requires a clean tree.

```sh
set -eo pipefail
node --test test.mjs
node cli.mjs demo | cmp - evidence/demo.json
python3 -B reference.py | cmp - evidence/reference.json
taskset -c 0 node benchmark.mjs > ../rerun.json
python3 -B release.py ../dist
python3 -B - <<'PY'
import json
def outcomes(path):
    with open(path) as f:
        data = json.load(f)
    assert data['summary']['passed']
    for row in data['rows'] + data['stress']:
        del row['time']
    return data['rows'], data['stress']
assert outcomes('evidence/benchmark.json') == outcomes('../rerun.json')
PY
```

For optional browser QA install Chromium on PATH as chromium. The Python versions are pinned in requirements.txt with reference Linux wheel hashes in qa/wheels.sha256. Use a separate directory for npm dependencies.

```sh
python3 -m venv ../qa-env
../qa-env/bin/python -m pip install -r requirements.txt
mkdir ../qa-js
cp qa/package*.json ../qa-js/
npm ci --prefix ../qa-js --ignore-scripts --no-audit --no-fund
../qa-env/bin/python -B browser.py ../shots --axe ../qa-js/node_modules/axe-core/axe.min.js
```

The MIT distribution includes original code, fictional fixtures and the benchmark records. No external runtime libraries, fonts or third-party artwork ship with the site. QA only uses Playwright (Apache-2.0), greenlet (MIT and PSF-2.0), pyee (MIT), typing_extensions (PSF-2.0) and axe-core (MPL-2.0) under their respective licences.
