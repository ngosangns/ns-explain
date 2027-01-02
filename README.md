<img src="scripts/core/brand-icon.svg" width="64" height="64" alt="ns-explain icon">

# ns-explain

Explain a code change in plain language, or plan work with sourced research,
then export one HTML file. This repository is both the user-level skill and the
`ns-explain` package.

The skill (`SKILL.md`) tells an agent how to read a commit, branch, or diff and
answer in chat with four plain items: who does what and what the user sees,
before and after, how it differs from other changes in the same story, and a
short retelling in everyday words. The HTML export adds an end-to-end flow
from the user's first action to what they finally see: plain sentences first,
with expandable technical detail and technical terms explained beside each
step. The feature tree shows before and after per change. A quiz checks what the reader understood. The three lenses (creational,
structural, behavioral), each drawn as a diagram, the pseudocode flows, and the diagram live under the heading
"Phần cho người đọc code" ("For readers of code"). Or it researches a request
and writes a plan. After the chat reply, the agent writes a JSON manifest and
this CLI renders it into a fixed HTML page, then serves that page and opens it
in the browser. The agent never writes the HTML itself. The manifest field
`template` picks the page type: `reviewer` (default) or `planner`.

## Install the skill

```bash
synca skills install https://github.com/ngosangns/ns-explain
```

That copies the skill to `~/.agents/skills/ns-explain` and links it into each
agent.

Requirements:

- Node 22.18 or newer. It runs the TypeScript directly, no build step.
- `bun` on `PATH` for `render`. It bundles the diagram viewer into the page.
- No extra dependency for the review round trip: `serve` runs ns-explain's own loopback review server and comment layer. Lavish Editor is kept only as the written reference for future updates (see "Review server reference" below); `lavish-axi` is not required at runtime.
- No network when you open an export: the page carries its styles (HeroUI),
  fonts, and libraries. To change them, run `bun install` and
  `bun run build:assets`, then commit `scripts/vendor`.

## Commands

The repository root is the package; its `bin` is `scripts/ns-explain.ts`. From a
checkout:

```bash
node scripts/ns-explain.ts templates
node scripts/ns-explain.ts playbook planner
node scripts/ns-explain.ts render .ns-explain/<name>.json
node scripts/ns-explain.ts serve .ns-explain/<name>.html
```

| Command | What it does |
| --- | --- |
| `help` (or no command) | Prints the command and manifest-field index. An unknown command prints the same index and exits with code 2. |
| `templates` | Lists the templates, with one line on when to use each. |
| `playbook [template]` | Without a template: lists the templates. With a template: prints the glossary, the shared rules (`scripts/playbook-shared.md`), that template's `playbook.md` (manifest schema, authoring rules), and, when the repository has one, `.ns-explain/rules.md`. Read it before writing a manifest. |
| `hunks <base> [head]` | Lists the changed places of each main source file, for `featureTree` hunks, and the files that coverage leaves out. Without `head`, the change ends in the working tree. |
| `render <manifest.json> [--check-sources]` | Validates the manifest, bundles the viewer with `bun build`, and writes one self-contained HTML file. `--check-sources` also requests every `web` source URL of a planner manifest and warns about failures. |
| `tasks <manifest.json>` | Planner only. Prints the steps in dependency order, one per line, for a todo list. |
| `serve <file.html> [--no-open] [--plain\|--static] [--port <n>]` | Starts ns-explain's own loopback review server on its own (token/origin checked), opens the page, then waits for the reader like `poll`; run it in the background. The page's chat box sends messages and comments to the agent. `--plain`/`--static` serves the directory copy-only without the review API. |
| `stop <file.html>` | Stops the review server of a page and forgets its state. |
| `poll <file.html> [--agent-reply <text>] [--timeout-ms <ms>]` | Long-polls the review server for chat messages, comments, answers, and the decision. `--agent-reply` posts an agent reply (shown in the chat box) and keeps listening; `--timeout-ms` ends a test wait. |
| `glossary` | Prints the terms to keep untranslated, merged from `~/.ns-explain/glossary.json` and `.ns-explain/glossary.json`, and the files they came from. |

### config

The fact check is on by default when the page explains a commit, a branch, or a
pull request: after the newcomer check, a second fresh reader with the code marks
each thing the page says as true, false, or unverifiable, and the page is fixed.
`{"factCheck": false}` turns it off, in `~/.ns-explain/config.json` for every
repository, or in `.ns-explain/config.json` for one; the repository file wins.
`playbook reviewer` prints which applies.

### glossary

Pin terms that the agent must not translate, such as product or editor names:

```json
{ "keep": ["toolbar", "composer", "word document", "InteractiveEditor"] }
```

- `~/.ns-explain/glossary.json` applies to every repo on this machine.
  `.ns-explain/glossary.json` applies to the repository. Both commands look for
  the git root, then the nearest parent folder that holds `.ns-explain`, so a
  subfolder still finds the repo file. Both files are read and added together;
  a term that appears twice (any letter case) is kept once.
- `playbook <template>` prints the list before the schema, and `SKILL.md` tells the agent to
  run `glossary` before it writes. When you ask the agent to stop translating a
  word, it adds the word to one of these files.
- A file that is missing is skipped. A file that is not valid JSON, or has no
  `keep` list, is skipped with a `warning:` line on stderr.
- `render` warns when a manifest writes a pinned term with different letter
  case. It does not reject the manifest.

### render

- Output: `.ns-explain/<name>.html`, under the **current working directory**.
  `<name>` is the manifest's `name`, or the manifest filename without its
  extension, lowercased and reduced to `a-z0-9` and `-`.
- Every file referenced by a `data-path` in the prose fragments, a graph node or
  edge `path`, or the `files` list is embedded in the page. Paths are relative
  to the working directory. With a `target`, the text comes from that commit, not
  from the files on disk, so "View file" works offline from the file. Files
  that cannot be read are reported as `missing file` on stderr.
- stdout is one JSON line: `{"html": "...", "filesEmbedded": N, "serve": "..."}`.
- Problems are printed to stderr as `warning:` lines (dangling graph ids,
  missing node or edge `path`/`line`, `.ref` spans without `data-desc`, bare
  `<code>` identifiers, identifier, status-code, and hidden-measurement leaks
  into features-only fields, end-to-end flow checks (missing plain steps,
  missing `before` on a touched step, or technical detail without `terms`),
  hand-written `.term` spans, concepts that never appear in the prose, pinned
  glossary terms with different letter case, a line number or a name that does
  not match the code, a hunk line that is not in the change, a changed file
  that the page does not name, behaviour evidence whose base/current quote or
  line does not match, missing background fields/terms, missing problem/fix
  fields or a known cause, missing evidence or bad evidence ties, left-out
  evidence (`evidence:`), identifier leaks in
  background and problem/fix, and unexplained uppercase abbreviations in prose
  (`reader: ...`)). The file is still written; fix the warnings and render
  again.
- A missing `title`, `oneLiner`, or `graph` exits with code 2. The `wording`
  case needs no `graph`. A `target` that git cannot find also exits with code 2;
  a `change` page with a `target` and no `behavior` on any feature change, a missing `howToReview` with a `target`, a
  missing `background`, `problem`, or `fix` on any reviewer explanation with a
  `target`, and an uncovered real change also exit with code 2.

### serve

- `serve <file.html>` starts `scripts/serve.ts` as a process of its own, opens the page at a local URL, and waits for the reader. The server runs until `stop <file.html>`, SIGTERM, or 12 idle hours. It binds to `127.0.0.1` only and uses the port it had before, or a random one, unless `--port <n>` is given. The HTML file's directory is the web root; paths outside it return 403, malformed escapes return 400, and responses carry `cache-control: no-store`. Only the served page may run script: other HTML or SVG files beside it are sandboxed.
- In review mode (the default) the printed URL carries `?key=`. Only a request with that key gets the per-session token injected as `<meta name="nsx-review-token">` (never into the file on disk). The browser is opened with a one-use word, so the key is not on a command line. Session, state, and log files are in `~/.ns-explain/run`, a folder of this user alone. The token is new at every start; the key is kept across a restart only when the port is too. `poll` checks that the server holds the token before it sends it. `/api/*` requires the token, rejects cross-site requests and bad `Origin`, and requires JSON for POST bodies: `/api/chat` and `/api/send` queue the reader's messages and comments, `/api/poll` hands them to the agent, `/api/reply` records the answer, and `/api/state` gives the page the messages and the file version so it reloads after a render.
- The only program the server runs is the stand-in below; page input chooses none of its arguments. The page's Content-Security-Policy allows only the scripts that `render` wrote, by hash, and messages are drawn as text.
- Anyone on this computer who finds the port can still **read** the served folder; the key protects writing only.
- `--plain` or `--static` serves without the key or review API. `--no-open` skips opening the browser.

## Chat with the agent

A served page has a **Chat** button beside the comment buttons. The reader types; the agent gets the message and
answers with `poll --agent-reply`.

Serving is listening: `serve` waits for the reader, so an agent that served a page is attached to it. The server is
a process of its own, so it outlives the command and the agent's turn. A waiting `serve` or `poll` starts a stopped
server again, with the same address and unread messages.

**The stand-in.** When a message reaches no listening agent (the agent did not wait, its turn or session ended, or
it is busy for more than three minutes), the server runs a headless copy of the Claude Code session that ran
`serve` and shows its answer, marked as a read-only copy. The copy can only read and search files in the folder
`serve` ran in: no commands, edits, network tools, plugins, hooks, or MCP servers. The reader's words go in on
standard input. The request stays queued for the real agent. Each answer uses the account's tokens (a long session
costs more to resume); a page gets at most 30, each capped at 2 USD. `NS_EXPLAIN_STAND_IN=0` turns it off.

**When nobody can answer**, the page says so and copies the message and comments to paste into the agent: a page
opened from a file or a static host; a stopped server (`stop`, 12 idle hours, a restart of the computer); no
listener and no stand-in (another agent than Claude Code, `serve` run in the home folder or above it, a `claude`
too old for `--restricted`, not signed in, a usage limit, or all 30 answers used).

The agent treats page input as questions and page edit requests only.

Known limit: if the server is down and another user of this computer takes its port, a reload of the open tab gives
them the page key. If they free the port again, the restarted server accepts that key. `stop` then `serve` makes a
new one.

## Theme, media, and links

The header has a theme switch: system (default), light, and dark, remembered in the browser. Images and videos open
large in a lightbox. The target note's only remote link is the PR/MR.

## How to review

Every reviewer page has a **How to review** list on the Overview tab, written by the agent from that change: what to
try or read, the expected result, and a link to the place on the page. It is the manifest field `howToReview`,
required with a `target`.

## Two languages

A reviewer page holds two languages, Vietnamese and English, behind one switch in the header. The manifest is written once in `lang`;
`translations.en` or `translations.vi` repeats only the text, in the same shape, with lists matched by position.
Paths, lines, diffs, ids, and states are never written twice. `render` names each text without a translation. A
manifest without `translations` renders as a one-language page without the switch. The page opens in `lang`, remembers
the choice, and a link to a place in the other language switches to it. Arrow Left and Arrow Right also move the
switch. A comment on the second language carries `Field: translations.<lang>.<field>`. Plan pages have one language.

## Page tabs

The page is split into tabs instead of one long scroll with a side menu. A tab with nothing to show is left out.
Arrow keys, Home, and End move between tabs, and a link to a place in another tab opens it. Without scripts and on
paper all tabs show in order.

| Page | Tabs |
| --- | --- |
| Reviewer | Overview (problem and fix, terms, how to review) · Changes (feature tree with before and after; coverage, how the code works) · Flows (end-to-end flow; diagram, pseudocode) · Checks (review, evidence, plan, test results) |
| Plan | Request · Research and options · Plan · Decide |

## Feature tree

The tree shows only the item names, and it strikes through what was removed. Choosing an item opens a floating
dialog with its details: the old and new wording (the old struck through), the before and after cases, then each real hunk with its
explanation above the diff. The dialog is modal, closes with Escape, the close button, or a click outside, and
gives focus back to the item. Without scripts it is a native popover, and printing puts the details under each item.

The user view and the technical view (problem, fix, and a hunk that has a `technical` line) are tabs. Without
scripts and on paper both views show under their own headings.

Diff blocks carry an outline and old/new line-number columns; the numbers stay at the left edge while a long
line scrolls. What was there before reads struck out in red, what is there now in green — the before/after
cards and their evidence lines (`-` red, `+` green) use the same code. The changed-files section renders the
same way: one tree per list, folders with copyable paths, files with their status chip, rename arrow, and
excluded reason.

## Copyable file paths

Every file path on the page ends with a copy button, and tapping or clicking the path itself copies it too —
the path flashes and the button shows a check for a moment. A path longer than its row shortens from the
middle so the file name always stays visible; the copy always takes the full path.

## Manifest

`render` takes a JSON file, conventionally `.ns-explain/<name>.json`. Fields
marked `*` are required.

| Field | Meaning |
| --- | --- |
| `name` | Output file name. Defaults to the manifest filename stem. |
| `lang` | `"vi"` (default) or `"en"`. Language of the manifest text: section labels and the diagram legend. |
| `translations` | `{"en": {…}}` or `{"vi": {…}}`: the text in the other language, in the manifest's shape. Adds the second language and the switch. |
| `target` | `{head, base, ref?, pr?, mr?}`: the commit ids of the explained version. Without `head`, the change ends in the working tree. Without `target`, the page reads the files on disk. `ref` is the source branch; `pr`/`mr` is the request number. The target note links only the PR/MR, on GitHub or GitLab (self-hosted included), with credentials stripped. |
| `title`* | Document title. |
| `oneLiner`* | First chat sentence: who does what, then what the user sees. Plain, no function or file names, status codes, or unseen numbers. |
| `background` | Required for every reviewer explanation with a `target` (missing exits code 2). `{product, terms}`: one sentence on what the product is and who uses it, and at least one `{term, explain}` in everyday words. Take facts from the project README, docs, and code; never guess. Never use a project/code term, abbreviation, or component nickname before explaining it in place; `render` warns on unexplained uppercase abbreviations (`reader: "CSV" ...`). |
| `problem` | Required for every reviewer explanation with a `target` (missing exits code 2). `{what, cause?, causeState?, technical}` (`technical`: HTML for code readers): what was wrong or missing, who saw it and when, and the cause from the code, commit message, or issue. If the cause cannot be established, set `causeState: "unknown"` and leave `cause` out; the page says so. `what` and `cause` are plain fields: no identifiers, status codes, or hidden measurements. |
| `fix` | Required for every reviewer explanation with a `target` (missing exits code 2), in the same card as the problem. `{what, why, cost?, technical}`: what was done and why this way, and in one sentence what it costs or leaves undone, all plain fields, plus the `technical` HTML for code readers. |
| `watch` | `change` only, on the Overview tab: `[{title, level: "watch" \| "critical", status: "proven" \| "plausible", path, line, scenario, checked: "ran" \| "read"}]`, the places to look first. `[]` is valid and the page says so; a missing field warns. With a `target` the section also states the size of the change. Without `watch` the page is drawn as before. |
| `evidence` | Shown on the Checks tab of every reviewer page. Missing warns with a `target`; use `[]` when none was found and the page states so. `[{kind: "screenshot" \| "video" \| "log" \| "console" \| "file", title, supports, source, when, stage?: "before" \| "after", url?, file?, text?, alt?}]`. `supports` is `problem`, `fix`, `endToEndFlows[i].steps[j]`, or `hunk:path:line` and links to that place; invalid targets warn. Use a public `url` when one exists, otherwise a local `file` copied into `.ns-explain/artifacts/<name>/` with a relative path, or inline `text`. Text is scrubbed of secrets, tokens, cookies, credential URLs, emails, phones, and home-directory names; credential/token URLs, env/login files, uncheckable binary files, and files over 5 MB each, 20 MB total, or 20,000 inline characters are left out with a reason. Never fabricate or stage evidence, and never upload anything. |
| `featureTree` | Nested `[{label, readFirst?, children, changes}]` (`readFirst`, on one top-level branch: why to read it first; shown on the Overview tab). Each `changes` entry is `{kind: "added" \| "modified" \| "removed", text \| old + new, behavior, hunks: [{path, line, explain, technical?}]}`. A hunk may carry `notes: [{line | oldLine, text}]`, shown under those lines. Each diff has a "read" tick, kept in the browser, with a count of what is left. An `explain` that is a placeholder, trails off in an ellipsis, or is under three words does not cover its hunk. A hunk names a place and `render` takes the real diff from git: `line` (the hunk that holds this new line), `lines: "1-40"` (part of a long hunk), or `oldLines: "7-9"` (removed lines); a hand-written `diff` still works. Features only: no identifiers, file names, status codes, or unseen measurements. `behavior` (`change` only; at least one change needs it with a `target`, or exit 2) is `{cases: [{trigger, kind?, beforeState?, afterState?, before?, after?, evidence?, untraced?}], untraced?}`, shown as side-by-side Before / After cards (before struck out in red, after in green). `kind` is `main`, `error`, `edge`, `wait`, or `retry`; states are `present`, `none`, or `unknown`; evidence `quote`/`line` are checked against the base or explained version, and evidence lines read like diff rows (`-` red for before, `+` green for after). With a `target` and `case: "change"`, every real changed line of a main source file must be named by a hunk with a plain `explain`; hunks named in part, places that hold no changed line, catch-all items such as "Other changes", and unnamed added/deleted/renamed files fail with exit code 2 and list `coverage: <path>:<range>`. Only tests, formal specifications, generated files, lockfiles, vendored code, build output, snapshots, and binary files are excluded; the page lists them with reasons. Configuration counts as main source. |
| `howToReview` | Required with a `target` (missing exits 2). `[{check, expect, at}]` written from this change: an action to try or thing to read, the expected result, and a place (`problem`, `fix`, `endToEndFlows[i].steps[j]`, `hunk:path:line`, `featureTree`, `graph`, `flows`, `edits`, `review`, `evidence`, `testResults`, `watch`). |
| `endToEndFlows` | `change` only. `[{title, steps, untraced?}]`: one entry per flow, from the user's first action to what they finally see. Each step is `{plain, detail?, terms?, change?, trigger?, beforeState?, before?, after?, afterState?, evidence?, branch?, untraced?}`. Plain sentences come first; `detail` is HTML with `.ref` spans, and `terms` explains each technical term in place. `change` marks touched steps (`same`, `added`, `modified`, `removed`). A step's before/after pair (`trigger`, `before`, `beforeState`, `after`, `afterState`, `evidence`) is optional. `branch` marks `main`, `error`, `wait`, or `retry`. Plain fields stay free of code names, status codes, and unseen numbers; technical detail is expandable in the page. `untraced` records what was not traced. |
| `lenses` | `{creational, structural, behavioral}`, each a diagram `{nodes: [{id, label, note?, kind?, path?, line?}], edges: [{from, to, label?}], text?}`. A node with `path` opens its file. A lens without a diagram fails with exit code 2. |
| `quiz` | `[{ask, choices, correct, why, chapter?}]`, shown as its own section with selectable answers, immediate right or wrong feedback, and a score. Reading does not wait for it. |
| `pseudocode` | `[{title, code}]`, one per flow, HTML only. |
| `concepts` | `[{term, explain}]`. `render` wraps each term in the prose with a click popover. |
| `graph`* | The diagram, see below. |
| `theme` | `"system"` (default, follows the OS) `"light"`, or `"dark"`. |
| `extraHead` | Raw HTML appended to `<head>`, for project fonts or tokens. |
| `files` | Extra repo-relative paths to embed besides the auto-detected ones. |
| `skipped` | `[{path, why}]`: changed files that the page does not explain. Main source files cannot be skipped: `render` warns and coverage requires their hunks in `featureTree`; the coverage section lists main and excluded files as folder trees, each with a status chip and a reason. |
| `testResults` | Optional, adds a last "Test results" section. Shape: `{command, environment?, scope: "full" \| "package" \| "related", scopeNote, passed, total, skipped?, failed: [{name, message}], earlier?: [{label, passed, total, failed, cause?}], files: [{path, line?, desc?, tests: [{kind: "added" \| "modified", name, line?, behavior}]}]}`. Use `{notRun: "reason", files}` when nothing was run. Counts must come from a run that really happened. `render` warns on `passed > total`, failures with all-pass counts, a test with no `behavior`, and an unreadable spec path. |

The diagram is a single graph; types are in `scripts/src/types.ts`:

- `nodes`: `{id, label, kind?, parent?, change?, desc?, path, line}`. `parent`
  groups nodes into a container. A `package` node needs `path` but not `line`;
  other nodes need both.
- `edges`: `{id, source, target, label?, decides?, path, line, change?}`.
- `lens` is accepted and ignored.
- `flows`: `{id, title, steps: [{target, note}]}`. `target` is a node or edge
  id; steps replay as a highlight in the full-screen view.
- `change` is `added`, `modified`, `removed`, or `same` and sets the colour.
- `labels` is accepted but ignored; the legend follows `lang`.

The full contract lives in `scripts/playbook-shared.md` and
`scripts/templates/reviewer/playbook.md` (`ns-explain.ts playbook reviewer`).
The table above is the `reviewer` template. The planner fields are below.

## Templates

Each template is a page type with its own manifest schema, sections, and
playbook. Run `node scripts/ns-explain.ts templates` to list them.

### Reviewer

Explains a code change. The chat reply has the four plain items the skill lists.
The top note says what is explained and links the PR/MR. The page is short and has four tabs (see Page tabs). The manifest field `case` picks the sections. Omit
`case` and the page is `change`; `fault` drops the feature tree and the
creational lens, `map` explains existing code and does not need a diff,
`wording` shows before-and-after edits, and `review` shows
findings and what to do before merge. A manifest without `template` is a
reviewer manifest. Before serving an explanation, run the fresh-reader check
from the playbook: a subagent given only the HTML must say what the product is,
what was wrong or missing, what changed, and what the user sees now, with no
unexplained term; fix the manifest until it can. The optional `plan` field holds
the path of a planner manifest that the change implements. The `change` case
shows that link.

### Planner

Plans work before code exists. The agent researches the code base, docs, web,
and history, and records every source it reads. The page then shows the
evidence, the options, the decision, and the steps. Sections, in order:

1. Status strip (status, counts, total estimate, critical path).
2. Changes since the last render (only on a re-render).
3. Original request, with the clarifying questions and answers.
4. Starting point, with sourced facts.
5. Goals and non-goals, with acceptance criteria and step coverage.
6. Research: findings and sources, filtered by source kind.
7. Options and decision: score matrix, weighted totals, sensitivity.
8. Plan: phases, steps, estimates, critical path, dependency graph.
9. Risks: matrix, table, rabbit holes.
10. Charts, and the research coverage chart.
11. Open questions and assumptions.
12. Your decision: Approve or Request changes.

A trimmed manifest (the playbook has every field and the validation rules):

```json
{
  "template": "planner",
  "name": "order-page-size-plan",
  "lang": "vi",
  "title": "Kế hoạch tăng số dòng mỗi trang",
  "oneLiner": "Tăng giới hạn từ 10 lên 50 trong hai bước.",
  "status": "draft",
  "request": { "original": "Tăng số đơn hàng mỗi trang lên 50.", "summary": "Đổi giới hạn phân trang." },
  "sources": [
    { "id": "S1", "kind": "code", "title": "Giới hạn hiện tại", "path": "orders/list.ts", "line": 7, "quote": "const PAGE_SIZE = 10" }
  ],
  "findings": [
    { "id": "F1", "text": "Một hằng số quyết định số dòng.", "sources": ["S1"], "confidence": "high", "status": "verified" }
  ],
  "options": [
    { "id": "O1", "title": "Đổi hằng số", "summary": "Sửa một dòng.", "pros": ["Nhanh"], "cons": ["Không cấu hình được"] }
  ],
  "criteria": [{ "id": "C1", "label": "Công sức", "weight": 3 }],
  "scores": { "O1": { "C1": 5 } },
  "decision": { "chosen": "O1", "because": "Ít thay đổi nhất.", "drivers": ["F1"] },
  "phases": [
    { "id": "P1", "title": "Thay đổi", "goal": "Trang hiện 50 dòng.", "steps": [
      { "id": "T1.1", "title": "Đổi hằng số", "estimate": { "o": 1, "m": 1, "p": 2 }, "unit": "h", "verify": "bun test", "dependsOn": [] }
    ] }
  ],
  "questions": [
    { "id": "Q1", "text": "Có cần cấu hình theo người dùng không?", "blocking": true, "default": "Không", "options": ["Có", "Không"] }
  ]
}
```

Planner notes:

- Ids are stable strings: `S1` sources, `F1` findings, `G1` goals, `O1`
  options, `C1` criteria, `P1` phases, `T1.1` steps, `R1` risks, `Q1` questions,
  `A1` assumptions, `CH1` charts. The page compares two renders by id.
- A finding with no source is an `inference`. Estimates are PERT numbers
  (`o`, `m`, `p`) in one unit. Every step has a `verify` check.
- `render` stops with exit code 2 and writes nothing on a hard error: no
  `title`, `oneLiner`, `request`, or `phases`, a `web` source without `url`, a
  duplicate id, a `decision.chosen` that is not an option, an unknown
  `dependsOn` id, or a dependency cycle. Other problems are `warning:` lines.
- Comments, answers, and the decision. Every block of the page has a
  `data-nsx-field` attribute with its manifest path, for example
  `phases[P1].steps[T1.2]`. A comment copies a `Field:` line with that path.
  Each open question has an answer box. The last section has Approve and
  Request changes buttons and a note. `Copy comments` copies one block with the
  comments, a `## Answers` list, and a `## Decision` with the verdict. The agent
  writes the answers into `questions[].answer`, edits the named fields, sets
  `status: "approved"` after an approve verdict, and renders again. The new page
  shows `Changes since the last render`.
- After approval, `tasks` gives the ordered steps for a todo list, and the agent
  updates each step `state` while it works.

## Example

`docs/examples/page-size/` holds a small manifest and the two source files it
points at. Render it from that directory, because paths in the manifest are
relative to the working directory:

```bash
cd docs/examples/page-size
node ../../../scripts/ns-explain.ts render page-size.json
node ../../../scripts/ns-explain.ts serve .ns-explain/page-size.html
```

This writes `docs/examples/page-size/.ns-explain/page-size.html`, which is not
ignored by `.gitignore`; delete it when you are done.

## Screenshots

Rendered from the example above in Chrome at 1440 px wide.

![Exported page scrolled to the Diagram and Flows sections](docs/screenshots/diagram.png)

The exported page, scrolled to the end of the lenses, the interactive diagram
(changed nodes and edges are coloured; the legend is below it), and the Flows
section, on the Flows tab.

![Feature dialog showing an explanation above its diff](docs/screenshots/feature-dialog.png)

Choosing a feature opens a floating dialog with a plain sentence about what the
diff does, then the diff that implements it.

![Full-screen diagram replaying a flow step by step](docs/screenshots/flow-replay.png)

The full-screen diagram. The side panel picks a flow and steps through it; the
current hop is highlighted on the graph.

## Review comments

Every exported page carries a comment layer, so feedback does not need a second
tool:

- Hover a paragraph, list item, heading, feature row, pseudocode block or the
  diagram: a comment icon appears to its right. On a touch screen, tap the block.
- The same works inside the boxes the page opens: a hunk in a feature's diff
  popover, the popover behind a dotted or dashed underline or a diagram element,
  and a line (or a selected span of lines) in the "View file" dialog. The icon
  sits in the top-right corner of that box.
- Select any text: a comment icon appears next to the selection. The selected
  text is quoted in the comment.
- The icon opens a small box. `Ctrl+Enter` (or `Cmd+Enter`) saves, `Escape`
  cancels. Reopen a commented place to edit or delete its comments.
- While the box is open, the commented element keeps an outline, so the place
  being commented stays visible next to the box.
- A commented block gets a bar on its left edge. The row or underlined word that
  opens a commented popover gets a dot, so you can see where comments are
  without opening anything.
- Comments persist in `localStorage` per report, so unsent and sent notes survive a reload (as do their marks and sent state). Chat messages are kept too. `Clear all` clears the saved notes.
- The `Comments (n)` button, bottom right (a bottom bar on a phone), opens the list in document order. Each
  entry shows its place, an excerpt, and the note, with `Jump to`, `Edit` and
  `Delete`. `Jump to` scrolls to the block, or reopens the dialog, popover, or file that
  held the comment and flashes it. `Clear all` asks for a second click.
- The `Copy comments` button, next to it, copies all comments as plain text.
  Each entry has the section, the position inside it (paragraph number, feature
  path, popover, or file and line), an excerpt, the selected text, the files the
  block refers to, and the comment. Paste it into the agent, which edits the
  manifest and renders again.
- The comment list and `Copy comments` buttons form one group, with the `Chat` button beside them.
- With `ns-explain serve`, the chat box sends every new or edited comment, plus answers and the decision when
  present, to `/api/send`. `poll` receives one prompt per comment, with `tag: "ns-explain-comment"` and `Context data`
  JSON carrying `title`, `report`, `where`, `field`, `excerpt`, `quote`, `files`, and `comment`. Answers and the
  decision arrive as a `ns-explain-report` prompt.

Button and dialog text follow the manifest `lang` (`vi` or `en`). The buttons
move into an open dialog or popover, because those sit above the page.

## Review server reference: Lavish Editor

The review round trip is ns-explain's own code; Lavish Editor is the written
reference kept here and in the headers of `scripts/serve.ts` and
`scripts/src/comments.ts` so a future update can be followed.

- Upstream: <https://github.com/kunchenguid/lavish-axi>
- Licence: MIT, Copyright (c) 2026 Kun Chen.
- Version studied: `lavish-axi` 0.1.66, tag `lavish-axi-v0.1.66`, commit
  `9bba09e2adb9b00fd2e8e60cf2c197584d789f29`.
- Part mapping:
  - Own review server, `/api/send`, `/api/poll`, `/api/reply`, `/api/state`,
    token/origin/host guard, session metadata, file-version live reload, and
    browser open in `scripts/serve.ts` ↔ Lavish's detached local session server
    in `dist/cli.mjs` (HTTP `/api/send`, `/api/poll`, `/api/end`, event
    WebSocket, and `watchSession` file watcher).
  - `poll` and `--agent-reply` in `scripts/ns-explain.ts` ↔ `lavish-axi poll`
    and `lavish-axi poll --agent-reply`.
  - `scripts/src/comments.ts` bridge and `scripts/src/chat.ts` chat box
     and `localStorage` note persistence ↔ Lavish's injected
    `window.lavish.queuePrompt` / `sendQueuedPrompts` SDK and Conversation panel
    in `dist/chrome-client.js` (sessionStorage unsent annotation/queued prompt
    persistence).
  - Prompt payload builders in `scripts/src/comments-report.ts` ↔ Lavish
    prompt/tag/Context data queue payloads.
  - Precise comment targets stay ns-explain's existing `comments-targets.ts`
    layer; Lavish's separate annotation layer is not used.
- Deliberately left out: sandboxed wrapper/chrome page, open-time layout gate,
  Mermaid/Excalidraw whiteboards, image attachments, multi-session shared
  background server with upgrade banners and idle timeout, end-session controls,
  hooks/plugins/skills, publish/sharing/export, TOON output, explore/annotate
  mode shortcuts, and the unsent annotation card recovery UI when its element
  disappears.
- No Lavish code is copied. If future work adapts any Lavish code, keep this
  MIT notice: "MIT License — Copyright (c) 2026 Kun Chen. Permission is hereby
  granted, free of charge, to any person obtaining a copy of this software and
  associated documentation files (the "Software"), to deal in the Software
  without restriction, including without limitation the rights to use, copy,
  modify, merge, publish, distribute, sublicense, and/or sell copies of the
  Software, and to permit persons to whom the Software is furnished to do so,
  subject to the inclusion of this notice. THE SOFTWARE IS PROVIDED "AS IS",
  WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO
  THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
  NONINFRINGEMENT."

## Layout

```
SKILL.md                         skill instructions for the agent (router)
scripts/ns-explain.ts            CLI dispatch: playbook, templates, render, serve, poll, tasks, glossary
scripts/serve.ts                 loopback review server used by `serve`: token/origin guard, send/poll/reply/state, live reload
scripts/config.ts                settings: fact check on or off (.ns-explain/config.json)
scripts/rules.ts                 rules of one repository (.ns-explain/rules.md)
scripts/playbook-shared.md       shared rules, printed first by `playbook <template>`
scripts/core/                    shared code: html, i18n, concepts, refs, target, locate, graph, charts, revision, l10n, shell, review session meta
scripts/core/shell.html          fixed HTML shell filled in by `render`
scripts/templates/reviewer/      reviewer render, case table, copy, playbook.md
scripts/templates/planner/       planner model, source check, render, copy, playbook.md
scripts/src/                     TypeScript viewer and page runtime (comments bridge, persistence, replies), bundled by bun
scripts/styles/, scripts/vendor/ stylesheet source; built CSS, fonts, libraries, licenses
scripts/*.test.ts                tests (run with `bun test`)
docs/                            example manifests and screenshots
```
