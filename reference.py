"""Offline differential checks. Run with python3 -B reference.py and Node on PATH."""

from collections import Counter
from copy import deepcopy
from datetime import date, timedelta
from itertools import product
import json
from pathlib import Path
from random import Random
import subprocess


def enumerate_best(p):
    """Assign each entry to one eligible deposit or leave it unused (-1)."""
    deposits, entries = p["deposits"], p["entries"]
    choices = []
    for _, day, channel, _ in entries:
        when = date.fromisoformat(day)
        choices.append([-1] + [
            i for i, (_, paid, via, _) in enumerate(deposits)
            if via == channel and 0 <= (date.fromisoformat(paid) - when).days <= p["lag"]
        ])

    di = {row[0]: i for i, row in enumerate(deposits)}
    ei = {row[0]: j for j, row in enumerate(entries)}
    checks = [(di[d], ei[e], yes) for d, e, yes in p["checks"]]
    best, winners = (-1, -1), set()
    for owners in product(*choices):
        if any((owners[j] == i) != yes for i, j, yes in checks):
            continue
        totals = [0] * len(deposits)
        sizes = [0] * len(deposits)
        for j, i in enumerate(owners):
            if i >= 0:
                totals[i] += entries[j][3]
                sizes[i] += 1
        if any(n > p["cap"] or n and totals[i] != deposits[i][3]
               for i, n in enumerate(sizes)):
            continue
        score = (sum(totals), sum(n > 0 for n in sizes))
        if score > best:
            best, winners = score, set()
        if score == best:
            winners.add(owners)
    return best, winners


def expected(p):
    (covered, matched), winners = enumerate_best(p)
    count = len(winners)
    if not count:
        return {"error": "infeasible"}, winners
    links, skips, options = [], [], []
    question, balance = None, 0
    for i, (dep, *_) in enumerate(p["deposits"]):
        skips.append([dep, str(sum(i not in owners for owners in winners))])
        groups = {tuple(j for j, owner in enumerate(owners) if owner == i)
                  for owners in winners}
        options.append([dep, len(groups)])
        for j, (entry, *_) in enumerate(p["entries"]):
            yes = sum(owners[j] == i for owners in winners)
            no = count - yes
            if yes:
                links.append([dep, entry, str(yes)])
            # Maximising the smaller branch minimises the larger. First tie wins.
            if min(yes, no) > balance:
                question, balance = [dep, entry, str(yes), str(no)], min(yes, no)
    return dict(covered=covered, matched=matched, count=str(count), links=links,
                skips=skips, options=options, question=question), winners


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def verify(p, summary, winners, replies):
    """Rank order is implementation-defined. Require a bijection onto all optima."""
    if not winners:
        require(replies == [summary], "infeasible")
        return
    require(len(replies) == len(winners), "number of replies")
    remaining = winners.copy()
    deps = {row[0]: i for i, row in enumerate(p["deposits"])}
    entries = {row[0]: j for j, row in enumerate(p["entries"])}
    for rank, got in enumerate(replies, 1):
        for key, value in summary.items():
            actual = got.get(key)
            if key in ("links", "skips", "options"):
                require(isinstance(actual, list) and sorted(actual) == sorted(value), key)
                if key == "options":
                    require(all(type(n) is int for _, n in actual), key)
            else:
                require(key in got and type(actual) is type(value) and actual == value, key)
        require(got.get("rank") == str(rank), "rank")
        owners = [-1] * len(entries)
        plan = got.get("plan")
        require(isinstance(plan, list) and Counter(d for d, _ in plan) == Counter(deps.keys()),
                "deposit coverage")
        for dep, rows in plan:
            require(isinstance(rows, list), "entry list")
            for entry in rows:
                require(entry in entries and owners[entries[entry]] == -1, "invalid entry")
                owners[entries[entry]] = deps[dep]
        witness = tuple(owners)
        require(witness in winners, "nonoptimal witness")
        require(witness in remaining, "duplicate witness")
        remaining.remove(witness)
    require(not remaining, "missing witness")


def examples():
    def case(deposits, entries, cap=4, checks=()):
        day = "2024-03-01"
        return dict(lag=3, cap=cap, checks=list(checks),
                    deposits=[[d, day, "Card", n] for d, n in zip("ZAMK", deposits)],
                    entries=[[e, day, "Card", n] for e, n in zip("ybfhcxpr", entries)])

    yield case([100] * 3, [100] * 2)  # all links tied, one deposit skipped
    yield case([100] * 4, [100] * 6)
    yield case([200] * 3, [100] * 6)
    yield case([300, 100, 200], [200, 100])  # secondary objective
    yield case([600, 100, 200], [100, 200, 300])  # primary objective
    yield case([100], [100, -25, 25, 125, -25])
    yield case([100], [120, -10, -5, -5], cap=3)
    yield case([100], [120, -10, -5, -5])
    yield case([1], [-1, -2])
    yield case([101], [100, 1], cap=1)
    yield case([8], [1] * 8, cap=8)
    yield case([9999999999, 1], [9999999999, 9999999999, -9999999998])
    # Earlier choices can consume the only complement to a later forced entry.
    yield case([200, 100], [200, -100], checks=[["A", "b", True]])
    yield case([100, 100], [200, -100, -100],
               checks=[["Z", "b", True], ["A", "f", True]])
    yield case([100, 100], [200, -100, -100, 200],
               checks=[["Z", "b", True], ["A", "f", True]])
    for checks in [
        [["Z", "y", True]], [["Z", "y", False]],
        [["Z", "y", True], ["A", "y", True]],
        [["Z", "y", False], ["Z", "y", True]],
        [["Z", "y", True], ["A", "b", False]],
        [["Z", "f", True], ["Z", "f", True]],
        [["Z", "f", True], ["Z", "y", False]],
    ]:
        yield case([100, 100], [125, 100, -25, 100], checks=checks)

    for day in ["2024-03-01", "2025-01-01", "1900-03-01", "2000-03-01"]:
        p = case([100], [100] * 6)
        p["deposits"][0][1] = day
        for entry, delta in zip(p["entries"], [-4, -3, -1, 0, 1, 0]):
            entry[1] = (date.fromisoformat(day) + timedelta(days=delta)).isoformat()
        p["entries"][-1][2] = "Cash"
        yield p
        yield dict(p, checks=[["Z", "y", True]])


SEED = 20261231


def cases():
    yield from examples()
    rng = Random(SEED)
    for k in range(360):
        dense = k % 3 == 0
        cap, lag = rng.randint(1, 4), rng.randint(0, 3)
        base = date(2024, 2, 29) + timedelta(days=k)

        def row(name, start, stop, cents):
            day = base + timedelta(days=0 if dense else rng.randint(start, stop))
            via = "Card" if dense or rng.random() < .75 else "Cash"
            return [name, day.isoformat(), via, cents]

        amounts = [25, 50, 100, 100, 150, 200]
        entries = [row(e, -2, 1, rng.choice(amounts + [-25, -50]))
                   for e in "ybfhcx"[:rng.randint(4, 6)]]
        deposits = [row(d, 0, 2, rng.choice(amounts + [125, 250]))
                    for d in "ZAM"[:3 if dense else rng.randint(1, 3)]]
        p = dict(cap=cap, lag=lag, deposits=deposits, entries=entries, checks=[])
        yield p
        if k % 2 == 0:
            # Condition the same data on a link, including some impossible yes answers.
            options = [(d[0], e[0]) for d in deposits for e in entries]
            links = expected(p)[0]["links"]
            if links and k % 5:
                d, e, _ = rng.choice(links)
            else:
                d, e = rng.choice(options)
            checks = [[d, e, bool((k // 2) % 2)]]
            if k % 6 == 0:
                d2, e2 = rng.choice(options)
                checks.append([d2, e2, True])
            yield dict(p, checks=checks)


def mutations(p, summary, winners, replies):
    def reject(field, value, reason):
        bad = deepcopy(replies)
        bad[0][field] = value
        try:
            verify(p, summary, winners, bad)
        except AssertionError as err:
            if str(err) != reason:
                raise
        else:
            raise AssertionError(f"undetected corruption: {field}")

    tests = [
        ("covered", 199, "covered"), ("matched", 1, "matched"), ("count", "5", "count"),
        ("links", replies[0]["links"][1:], "links"),
        ("skips", [["Z", "0"], ["A", "2"], ["M", "2"]], "skips"),
        ("options", [["Z", 2], ["A", 3], ["M", 3]], "options"),
        ("question", ["A", "y", "2", "4"], "question"), ("rank", "2", "rank"),
        ("plan", [["Z", ["y"]], ["A", ["y"]], ["M", []]], "invalid entry"),
        ("plan", [["Z", ["y"]], ["A", []], ["M", []]], "nonoptimal witness"),
        ("plan", replies[1]["plan"], "duplicate witness"),
    ]
    for test in tests:
        reject(*test)
    return len(tests)


def main():
    batch, suites = [], []
    stats = Counter()
    for p in cases():
        summary, winners = expected(p)
        start = len(batch)
        for rank in range(1, max(1, len(winners)) + 1):
            batch.append(dict(input=p, rank=str(rank)))
        suites.append((p, summary, winners, start, len(batch)))
        stats["infeasible"] += not winners
        stats["conditioned"] += bool(p["checks"])
        stats["ambiguous"] += len(winners) > 1
        stats["ranks"] += len(winners)
        stats["signed"] += any(row[3] < 0 for row in p["entries"])
    cli = Path(__file__).with_name("cli.mjs")
    run = subprocess.run(["node", str(cli), "batch"], input=json.dumps(batch),
                         stdout=subprocess.PIPE, check=True, text=True, timeout=60)
    answers = json.loads(run.stdout)
    require(isinstance(answers, list) and len(answers) == len(batch), "batch length")
    for i, (p, summary, winners, start, end) in enumerate(suites):
        replies = answers[start:end]
        try:
            verify(p, summary, winners, replies)
            if i == 0:
                stats["corruptionsRejected"] = mutations(p, summary, winners, replies)
        except Exception as err:
            raise AssertionError(f"case {i}: {err}\n{json.dumps(p)}") from err
    print(json.dumps(dict(seed=SEED, cases=len(suites), **stats), sort_keys=True))


if __name__ == "__main__":
    main()
