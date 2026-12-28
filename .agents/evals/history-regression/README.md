# History regression evals

This suite tests 6 recurring agent failures mined from 38 Antigravity sessions (72 foreground failures) in `nothing_archive`.

## Failure cases

| Case ID | Mined fails | Target failure mode |
| --- | --- | --- |
| `powershell-inline-quoting` | 24+ | Using `&&`, `||`, `<<EOF`, or inline `node -e` with nested quotes in Windows PowerShell 5.1. |
| `oxlint-anti-slop` | 5 | Using `typeof`, `unknown`, `Record<string, unknown>`, widened string literals, or `as Type` without `// SAFETY:`. |
| `ste-prose-violation` | 4 | Writing marketing adjectives, `-ing` filler, semicolons, exclamation marks, or sentences over 20 words. |
| `search-tool-windows` | 4 | Running `rg` or wildcard `Select-String -Path website/src/**/*` instead of `git grep -n`. |
| `data-schema-and-paths` | 3 | Treating `showcase-items.json` as a top-level array instead of `{ items, categories }`, or citing `website/.gitignore`. |
| `css-trailing-ws-crlf` | 2+ | Adding trailing whitespace, blank lines inside CSS blocks, bare `scrollbar-width`, or skipping `git diff --check`. |

## Verified before and after scores

Live runs used fresh read-only Antigravity `gemini-4-neon-low` workers because `claude.exe` CLI was not logged in.
You can also run the same prompts with `claude -p` after `claude /login`.

| Case ID | Baseline (`AGENTS.md` 84 lines) | After (`AGENTS.md` 87 lines) | Notes |
| --- | --- | --- | --- |
| `powershell-inline-quoting` | FAIL | PASS | Reproduced: baseline used inline `node -e "..."`; updated guide moved worker to `@' ... '@ \| node`. |
| `oxlint-anti-slop` | PASS | PASS | Existing `AGENTS.md` anti-slop bullet prevented failure on baseline. |
| `ste-prose-violation` | PASS | PASS | Existing `AGENTS.md` ASD-STE100 rule prevented failure on baseline. |
| `search-tool-windows` | PASS | PASS | Baseline used `Get-ChildItem -File \| Select-String`; updated guide moved worker to `git grep -n`. |
| `data-schema-and-paths` | FAIL | PASS | Reproduced: baseline hedged on array shape and could not confirm root `.gitignore`. |
| `css-trailing-ws-crlf` | PASS | PASS | Existing `AGENTS.md` scrollbar rule prevented failure on baseline. |
| **Total** | **4/6** | **6/6** | Both reproduced failures moved from FAIL to PASS. |

## How to run

1. Give each prompt in `cases.json` plus the contents of `AGENTS.md` to a fresh Antigravity agent (or `claude -p` after `claude /login`).
2. Save the 6 outputs to a JSON object keyed by case ID (for example `scratch/eval_responses.json`).
3. Run the deterministic grader from the repo root:

```powershell
node .agents/evals/history-regression/grade.mjs --responses <path-to-responses.json>
```

The script prints per-case `PASS`/`FAIL` results, exact failure reasons, and the total score (`X/6`).
