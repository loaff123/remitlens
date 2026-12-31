# RemitLens

[Try the interactive tool / 在线体验](https://loaff123.github.io/remitlens/)

A $50 sale looks like a perfect match for a $50 deposit. Assign it there and the next $85 deposit loses its only explanation. In the [sample ledger](example.json), $32 + $18 covers the first deposit and frees up $50 + $35 for the second.

RemitLens helps a bookkeeper review missing merchant payout references across several deposits at once. It finds disjoint groups of sales, fees and refunds, counts every equally good allocation and suggests one link to verify in a settlement statement. It runs offline with Node 24 and has no runtime dependencies.

## Try a review

```sh
node cli.mjs demo
node cli.mjs example.json 4 --csv > review.csv
```

Expect [30300 cents across 5 deposits](evidence/demo.json), four optimal plans and two fixed groups. To use the browser locally, run `python3 -m http.server 8000 --bind 127.0.0.1` in this directory and open [the tool](http://127.0.0.1:8000/).

1. Switch between plans 1 and 4. P-301 and P-302 stay fixed.
2. Check whether P-303 contains Sale-E. Either answer leaves two optimal plans. Try the next check, then undo. Only keep answers you can substantiate.
3. Edit the input and add `Y,P-301,Sale-A` as a what-if. Coverage falls to $218. A required link can change the best score.
4. Save the input with your checks for later review. CSV exports one candidate. Deposit cents appear once per deposit, including open deposits. Unused entries have their own rows. Import identifiers, supports, plan counts and ranks as text to avoid spreadsheet conversions.

All examples are fictional. Use aliases and work offline with sensitive data. The app processes inputs in memory. Reloading discards edits. Review exported files before sharing. No bank access or automatic posting.

## Bring a batch

Paste plain comma or tab separated rows without headers or quotes into the editor, or supply [JSON](example.json). This small batch has two possible explanations before the last line rules one out.

```text
L,3,2
D,Bank1,2026-06-05,Web,4750
E,Sale1,2026-06-04,Web,5500
E,Sale2,2026-06-04,Web,5500
E,Fee1,2026-06-05,Web,-750
N,Bank1,Sale2
```

- L sets the calendar lag (0–60 days inclusive) and maximum group size (1–8). Entries must fall on or before the deposit date, within the lag, on the same case-sensitive channel. Use YYYY-MM-DD in 1900–2099.
- D denotes a positive deposit (1–200 rows). E denotes a signed, nonzero net entry (1–600 rows). Use one currency, shown as AUD. Enter whole cents, absolute value at most 9,999,999,999. JSON accepts integer literals only and rejects duplicate fields.
- IDs must be unique across both lists. IDs and channels start with an ASCII letter and use up to 24 letters, digits, underscores or hyphens in total. Y requires a link and N excludes it. JSON uses `checks` triples of deposit ID, entry ID and boolean (up to 2,000 checks).
- Each deposit takes one exact group or stays open. Each entry can appear at most once. Equal values with different IDs are distinct. A sale and a reversing adjustment may cancel within a group.
- The CLI accepts a JSON file or `-` for standard input, then an optional one-based decimal rank and `--csv`. Use `node cli.mjs batch` for a JSON array of objects such as `{"input": ...,"rank":"1"}` on standard input. A contradictory case returns an infeasible result in batch mode. Single-case failures exit nonzero.

## Interpretation and limits

RemitLens maximises explained deposit cents, then the number of explained deposits. A fixed group occurs in every optimum under those assumptions. Even a unique optimum can be historically wrong. Plan order carries no preference. The suggested check minimises the larger of the two remaining plan counts for one question. Counts give no probabilities. Business days, partial payments, FX, missing fees and amount tolerances are outside the model.

Dense windows can exhaust explicit search limits. No partial result is presented as exact. Split independent channels or narrow the window only when supported by settlement terms. See the [technical report and reproduction steps](REPORT.md) for failure codes and measured trade-offs. [MIT licence](LICENSE).

## 简体中文

一笔 50 澳元的销售与第一笔入账恰好相等，直接配对却会让第二笔 85 澳元的入账无法解释。用 32 + 18 覆盖第一笔，第二笔就能使用 50 + 35。RemitLens 帮助商户在缺少结算批号时，跨多笔入账核对销售、退款和手续费，找出仍需查阅结算单的关联。

用 Node 24 运行 `node cli.mjs demo`，或运行 `node cli.mjs example.json 4 --csv > review.csv` 导出第 4 套方案。按上面的本机启动命令打开网页，切换简中。虚构示例共 303 澳元，5 笔入账有 4 套同分方案，仅前两笔分组固定。核查 P-303 是否包含 Sale-E，两种答案都只剩 2 套。可撤销核查。试着在编辑器加入 `Y,P-301,Sale-A`，覆盖额会降至 218 澳元。

可粘贴上方无表头的逗号或制表符分隔示例。L 指定允许回溯的自然日数及每组条数上限，D 为正额入账，E 为带符号的非零净额。金额均用整数分，仅限单一币种。Y 和 N 分别表示必须包含或排除。只有渠道完全相同且在规定日期内的条目可配对，每条最多用一次。刷新前导出输入，CSV 只保存当前候选，导入表格时请把编号、计数和方案序号设为文本。

先最大化覆盖金额，再最大化覆盖笔数。核查建议只优化下一问最坏情况下剩余的方案数。即使只有一解，也须用原始凭证核实。工具不自动记账。敏感数据请先匿名化并离线处理。暂不支持币种转换、容差、拆分入账或工作日日历。密集批次可能触发搜索上限并停止。[复现实验与限制](REPORT.md) · [MIT 许可](LICENSE)
