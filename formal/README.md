# Formal map: ns-explain

This file maps every rule in the code that decides output, state or access, to the code file and
to what checks it. It is derived from `scripts/` and `build-assets.ts`, not from the tests.

Run everything with one command:

```sh
bun install
bun run formal        # property tests on the real pure code + serve.ts child process (~0.5 s)
bun test              # all tests, including formal/ (~9 s)
```

`bun run formal` runs the files under `formal/` with `bun test` and fast-check 4.10.2. The GitHub
workflow `.github/workflows/check.yml` runs `bun test` and `bun run typecheck` on every push and
pull request.

What a property test proves: sampled inputs (150–500 runs per property, several seeds checked by
hand) never broke the rule. It is testing, not a proof. What a failed property means: rerun
`bun test formal/<file>` to get fast-check's shrunk counterexample. `formal/README.md` itself
names the rules that are only covered by examples, or by nothing.

## Rules that decide output or state

| Rule | Code | What checks it | Kind |
| --- | --- | --- | --- |
| Manifest must be a JSON object; required fields by template; unknown `case` exits 2; missing required field exits 2 | `ns-explain.ts` (`readManifest`, `render`), `templates/reviewer/cases.ts` | `render.test.ts` examples; `resolveCase` property in `formal/text-model.formal.test.ts` | examples + property |
| Output name: manifest `name`, else filename stem, lowercased, non-`a-z0-9` run to `-`, trimmed | `ns-explain.ts` (`render`) | `render.test.ts` examples | examples only |
| Case selects sections; `graph` required only for cases that show it; `case` missing/empty is `change` | `templates/reviewer/cases.ts`, `ns-explain.ts` | `formal/text-model.formal.test.ts` (`resolveCase` exhaustive over `CASE_IDS` + bad values), `render.test.ts` | property + examples |
| Manifests are validated by warnings, never rejected except hard errors; warnings go to stderr | `ns-explain.ts`, `templates/reviewer/index.ts`, `templates/planner/index.ts` | `render.test.ts`, `planner-render.test.ts` examples | examples only |
| Previous manifest saved to `.ns-explain/.history/<name>.prev.json`; unreadable/invalid previous reads as none | `core/revision.ts` (`loadPrevious`, `savePrevious`) | `formal/revision.formal.test.ts` (real files, corrupt file, missing), `revision.test.ts` | property + examples |
| Diff: objects compared by own keys; arrays paired by string `id` only when both non-empty and every item has a non-empty string id, else by index; changes shortened to 160 chars; removed/added/changed paths | `core/revision.ts` (`diffManifests`, `children`, `walk`) | `formal/revision.formal.test.ts` (random JSON vs an independent reference, including `constructor`/`toString`/`hasOwnProperty`/`__proto__` keys) | property |
| Embedded files: every `data-path` referenced by prose/graph plus `manifest.files`, sorted, read from cwd, or from `target.head` when the manifest names one; unreadable paths reported as `missing file` | `ns-explain.ts`, `templates/reviewer/index.ts` | `render.test.ts` examples | examples only |
| Explained version: no `target` reads the disk; `head` reads that commit; a file of the change that is gone reads from the base; base is the merge base, else the first parent, else the empty tree; a ref that git cannot find exits 2; a moving name, a branch that moved on, and an empty change warn | `core/target.ts` (`openVersion`, `parseLines`) | `target.test.ts` (real git repositories) | examples only |
| Places and diffs: a line past the end, a name more than 3 lines away, a `+`/`-` line outside the change, and a draft plan's quote outside its file warn and never stop; a place that fits the version before the change is accepted | `core/locate.ts` | `target.test.ts` | examples only |
| Coverage: with a `target`, the cases `change` and `review` warn once with the changed files that no hunk, reference, list, or folder names | `templates/reviewer/index.ts` (`checkCoverage`) | `target.test.ts` | examples only |
| A file is refused for embedding when its basename is an env file (`.env`, `.env.*`, `*.env`) unless `.example|.sample|.template`, or it is a login file (`.netrc`, `.pypirc`, `.dockercfg`), or an `.npmrc` with a literal login, or its text or its body before or after the change has a private-key header; the refusal never prints the text | `core/secrets.ts` (`secretReason`, `secretDiffReason`) | `formal/escaping.formal.test.ts` | property |
| HTML escaping (`escHtml` only `& < >`; `escAttr` also `"`) and JSON in `<script>` (`escJson` escapes every `<` as `\u003c`) | `core/html.ts` | `formal/escaping.formal.test.ts` (round-trip, no markup) | property |
| Inlined JS must not contain `</script` or `<script` (case-insensitive) and must keep its runtime string value | `core/assets.ts` (`inlineSafe`) | `formal/escaping.formal.test.ts` (evaluates the escaped literal) | property |
| Shell template substitution: split at `@@NSX_BUNDLE@@` before filling, placeholders in the shell are replaced, content is not re-scanned for placeholders; CSP removed when `extraHead` is set; dark theme set only for known dark names | `core/shell.ts`, `core/shell.html` | `render.test.ts` (script parsing via HTMLRewriter, malicious file body, theme), `formal/escaping.formal.test.ts` | examples + property |
| `theme: "system"` follows `prefers-color-scheme`; a fixed theme is light unless its name is in `DARK_THEMES` | `core/shell.ts` | `render.test.ts` examples | examples only |
| Font subsets: latin + Vietnamese always embedded; latin-ext only when the page text has a code point in its unicode range (`0xff < p < 0x1e00`) | `core/assets.ts` (`fontFaces`, `covers`) | nothing formal; examples in `render.test.ts` | examples only |
| Concept terms: trimmed, NFC, whitespace collapsed, at least 2 code points, duplicates (case-insensitive) dropped with the first explanation kept | `core/concepts.ts` (`normalizeConcepts`) | `formal/concepts.formal.test.ts`, `concepts.test.ts` | property + examples |
| Concept wrapping: whole-word, case-insensitive, longest term first, Unicode letters/marks boundaries; text inside code/pre/script/style/a/button/label/select/textarea/option/summary or interactive roles or existing `.ref`/`.term` is never wrapped; entities and combining marks stay whole; visible text is unchanged; wrapping is idempotent | `core/concepts.ts` (`wrapConcepts`, `splitTags`, `wrapSegment`) | `formal/concepts.formal.test.ts` | property |
| `conceptIsPresent`: wrapped `data-term` attribute or an exact label match (entities decoded, NFC, case-insensitive) | `core/concepts.ts` | `formal/concepts.formal.test.ts`, `concepts.test.ts` | property + examples |
| `.ref` spans: quote-aware scan of `class="...ref..."`; every ref needs `data-path` and `data-desc`; `data-line` digits only; label must not look like a path | `core/refs.ts` (`REF_RE`, `ATTR_RE`, `checkRefs`, `refSpan`) | `formal/refs.formal.test.ts` (refSpan passes; warnings for each fault; quotes in attr values) | property |
| Bare `<code>` in lenses: identifiers (and `name(args)`) must be `.ref` spans unless they are literals/expressions; code inside a `.ref` label is already referenced | `core/refs.ts` (`checkBareCode`) | `formal/refs.formal.test.ts` | property |
| Graph validation: node ids present and unique; edge ids do not collide; edges point at nodes; nodes/edges have path and line (package nodes may omit line); flow steps non-empty and targets exist | `core/graph.ts` (`validateGraph`) | `graph.test.ts` examples | examples only |
| Glossary layers: user `~/.ns-explain/glossary.json` then repo `<root>/.ns-explain/glossary.json`; repo root is git root, else nearest folder with `.ns-explain`/`.git`, else cwd; home directory reads the one file once; terms NFC/trim/collapse spaces; duplicates by lower case keep the first spelling; invalid JSON or missing `keep` warns and skips; BOM accepted | `glossary.ts` (`loadGlossary`, `parseTerms`, `findRepoRoot`) | `glossary.test.ts` (examples via CLI, real temp HOME/repo); no property test (filesystem) | examples only |
| Pinned terms written in another letter case warn once per spelling pair, whole words by Unicode letters/marks/digits/underscore; longest term wins; regex characters literal; canonical spelling never warns | `glossary.ts` (`checkGlossary`) | `formal/text-model.formal.test.ts` | property |
| Repo rules: printed after template playbook from `<root>/.ns-explain/rules.md`; empty file prints nothing; home dir is not a repo; unreadable file warns on stderr | `rules.ts` | `playbook-drift.test.ts` / `glossary.test.ts` examples | examples only |
| `check-sources`: only `kind: "web"` with `url` is checked in input order; non-http(s) is error; HEAD, retried with GET only for 403/405/501; timeout races the fetch; never throws | `templates/planner/sources.ts` | `sources.test.ts` examples; `formal/text-model.formal.test.ts` property-like matrix | examples + property |
| Planner normalization: hard errors (non-object, missing request/phases, duplicate ids, unknown `dependsOn`, dependency cycle, chosen option not an option, web source without url); defaults (owner agent, state todo, confidence medium, status inference, clarification by assumed); unknown ids dropped; scores clamped 1–5; weights <= 0 become 1; estimates kept with warnings when out of order/non-positive; status warns against blocking unanswered questions and unfinished steps; chart source must exist or is dropped | `templates/planner/model.ts` (`normalizePlan`, `collect`, `resolveIds`, `rating`, `parseEstimate`, `findCycles`) | `planner-model.test.ts` examples; `formal/planner-schedule.formal.test.ts` and `formal/planner-decision.formal.test.ts` properties for scores/weights/cycles/unknown deps | examples + property |
| PERT mean `(o + 4m + p) / 6`; schedule is earliest-start with stable topological order (lowest phase/step position among ready steps), unestimated steps last 0; total = max end; critical = steps with zero slack (none if all durations 0); a cycle never hangs (declaration order, ignores back edge) | `templates/planner/model.ts` (`pertMean`, `scheduleSteps`, `allSteps`) | `formal/planner-schedule.formal.test.ts` (random DAGs vs reference, order invariance, cycles, zero durations) | property |
| `tasks` lines: one per step in schedule order, `[x]` iff state done, dependency and verify text in the language of the manifest | `templates/planner/model.ts` (`taskLines`) | `formal/planner-schedule.formal.test.ts`, `planner-model.test.ts` | property + examples |
| Decision totals: sum weight × score, missing score 0; leader is first option with highest total (ties keep option order) | `templates/planner/model.ts` (`weightedTotals`, `leader`) | `formal/planner-decision.formal.test.ts` | property |
| Sensitivity: for each criterion search weights 0, 0.5, … up to 3× the largest weight; a flip needs another option strictly above the winner; closest weight wins, tie → lower weight; omitted when no flip | `templates/planner/model.ts` (`decisionSensitivity`) | `formal/planner-decision.formal.test.ts` (vs exhaustive reference and re-check of each flip) | property |
| Risk score = likelihood × impact | `templates/planner/model.ts` (`riskScore`) | `formal/planner-decision.formal.test.ts`, `planner-model.test.ts` | property + examples |
| Chart validation: kind in bar/stacked/line/scatter, non-empty x labels (numbers allowed), non-empty series with matching finite numeric values; missing name gets `#k` with warning; missing/unknown source warns but keeps chart; negative stacked warns | `core/charts.ts` (`validateChart`) | `formal/charts.formal.test.ts` | property |
| Axis ticks: finite input → 2–6 finite, strictly increasing ticks covering [min, max], evenly spaced, steps 1/2/2.5/5 × 10^n; equal bounds span to 0 or from 0; non-finite → [0, 1]; swapped bounds swapped back | `core/charts.ts` (`niceTicks`) | `formal/charts.formal.test.ts`, `charts.test.ts` | property + examples |
| SVG output escapes every label/title/id (including `& < > " '`), never prints NaN/undefined for valid specs, never emits `<script>` | `core/charts.ts` (`chartSvg`, `ganttSvg`, `riskMatrixSvg`, `esc`) | `formal/charts.formal.test.ts`, `charts.test.ts` | property + examples |
| Gantt clamps non-finite/out-of-order bounds (`end = max(end, start)`, non-finite → 0), clamps bars to the plot range, groups in first-use order, unknown state → todo | `core/charts.ts` (`ganttSvg`) | `formal/charts.formal.test.ts` | property |
| Risk matrix clamps likelihood/impact to 1–5 (non-finite → 1), band edges low <5, medium 5–9, high 10–14, critical ≥15; points in a cell laid out on a grid inside it | `core/charts.ts` (`riskMatrixSvg`, `clamp15`) | `formal/charts.formal.test.ts`, `charts.test.ts` | property + examples |
| Copied review report: null when no comments, no non-empty answers and no decision/note; includes comments, non-empty answers only, verdict and note; singular/plural count line; decision note without verdict says "note only" | `src/comments-report.ts` (`buildReportText`, `countLine`, `nonEmptyAnswers`) | `formal/text-model.formal.test.ts`, `comments.test.ts` | property + examples |
| Comment inputs persist per report in `localStorage` under `nsx:<scope>:inputs`; corrupt/blocked storage starts empty; radio groups yield one value; verdict toggles off when pressed again | `src/comments-inputs.ts` | nothing: DOM + localStorage only, covered indirectly by browser tests outside the repo; no formal test | **not checked** |
| Comment targets: page blocks, `.ft-row` feature path, hunk, ref popover, file line span, selection across lines; dead targets return null; file lines trim a triple-click end at offset 0 | `src/comments-targets.ts` | nothing: DOM-dependent; no formal test | **not checked** |
| File view rows: `highlightedLines` closes and reopens spans at every newline so each row is balanced; trailing empty row dropped; indent guides from detected unit 2/4/8 | `src/page.ts` (`highlightedLines`, `indentCols`) | `page.test.ts` examples (3); no property test (layout math only checked by examples) | examples only |
| Popover/dialog state: click toggle key, one open layer at a time on Escape, file dialog replaced content and focus line, closed popover on pointerdown outside, fullscreen diagram moves popover and restores it; flow steps wrap modulo length, play timer stops on manual step | `src/page.ts`, `src/diagram.ts` | nothing: DOM/browser only; existing UAT/browser checks are outside this repo | **not checked** |
| Static server permission: only files under the served artifact's directory are readable; path traversal (plain or percent-encoded) gets 403/404; malformed `%` escape answers 400 without stopping the server; `cache-control: no-store`; binds 127.0.0.1 | `serve.ts` | `formal/serve.formal.test.ts` (real child process + raw HTTP paths) | test on real process |
| Review server guard + round trip: token injected only in the served page, `/api/*` needs the token, rejects bad Origin/cross-site/content-type and loopback Host mismatch, plain mode has no token/API, send -> poll -> reply -> state/live-reload version change, session metadata cleanup; runs with a PATH without lavish-axi | `serve.ts`, `core/review.ts`, `ns-explain.ts` (`poll`) | `review-server.test.ts` (real child processes) | integration test |
| Assets drift: committed `scripts/vendor/page.css` and `ui-libs.js` match `build-assets.ts` output | `build-assets.ts` | `assets.test.ts` (runs the build and compares) | test |
| `--check-sources` warns for failed URLs without failing the render | `ns-explain.ts`, `templates/planner/sources.ts` | `sources.test.ts`, `render.test.ts` | examples only |

## Bugs this round found and fixed (each test failed before the fix)

1. `core/revision.ts`: keys named like members of `Object.prototype` (`constructor`, `toString`,
   `hasOwnProperty`, `__proto__`, …) were treated as present in the new manifest because the diff
   used `k in b`; removing such a field was not reported (or a changed one showed the inherited
   function as `before`). Now own keys only (`Object.hasOwn`). Property:
   `formal/revision.formal.test.ts`.
2. `core/charts.ts` `niceTicks`: ticks were rounded with `toFixed(10)`, so a range below ~1e-10
   collapsed every tick to `0` (or identical values); a tiny negative minimum could be pushed to
   0 by the epsilon and left outside the axis; at ~1e6 with a range of a few ulps ticks could fold
   into duplicates. Now ticks round according to the step size, the bounds fall back without the
   epsilon when it would cross the data, and a step that cannot represent distinct ticks is
   skipped. Property: `formal/charts.formal.test.ts`.
3. `core/charts.ts` `ganttSvg`: a bar starting far below zero (or with a subnormal positive scale)
   divided to `-Infinity`, making `bx + bw` NaN in the SVG. Bar coordinates are clamped to the
   plot range. Property: same file.
4. `core/refs.ts` `ATTR_RE`: a double-quoted attribute value containing a single quote (or a
   single-quoted value containing a double quote) was not parsed, so `checkRefs` falsely warned
   that a `.ref` span had no `data-path`/`data-desc` (for example a description with an
   apostrophe). Now either quote style is parsed. Property: `formal/refs.formal.test.ts`.

## Not proven / limits

- Properties are sampled, not proofs. fast-check runs each property 100–500 times per run.
- `formal/serve.formal.test.ts` covers traversal and bad escapes. Symlinks inside the served
  directory are followed to their target (a symlink placed there by hand still serves its target);
  this is left as is because the server is local, reads only the folder the user chose and the
  user may link sibling assets. Static artifact files need no token because the server binds
  127.0.0.1 only; the review API additionally requires the per-session token and checks Origin
  and Host (tested in `review-server.test.ts`).
- DOM-driven state (`comments.ts`, `comments-inputs.ts`, `comments-targets.ts`, `page.ts` mount,
  `diagram.ts`) is not modelled or property-tested. It needs a browser; this repo has no browser
  test harness.
- Planner template rendering (`templates/planner/sections-*.ts`, `templates/reviewer/index.ts`)
  and the CLI's warning ordering are covered by example tests only.
- Glossary loading touches the real filesystem and git; examples only.
