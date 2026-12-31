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
step. After that, the feature tree, the three lenses (creational, structural,
behavioral), the pseudocode flows, and the diagram live under the heading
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
| `render <manifest.json> [--check-sources]` | Validates the manifest, bundles the viewer with `bun build`, and writes one self-contained HTML file. `--check-sources` also requests every `web` source URL of a planner manifest and warns about failures. |
| `tasks <manifest.json>` | Planner only. Prints the steps in dependency order, one per line, for a todo list. |
| `serve <file.html> [--no-open] [--plain\|--static] [--port <n>]` | Starts ns-explain's own loopback review server (token/origin checked), injects a per-session token into the served page, and opens it. Comments go to the agent through `Send to agent`, replies show in the page, and the page live-reloads when `render` writes the file again. `--plain`/`--static` serves the directory copy-only without the review API. |
| `poll <file.html> [--agent-reply <text>] [--timeout-ms <ms>]` | Long-polls the review server for queued comments/answers/decision. `--agent-reply` posts an agent reply (shown on the page) and keeps listening; `--timeout-ms` ends a test wait. |
| `glossary` | Prints the terms to keep untranslated, merged from `~/.ns-explain/glossary.json` and `.ns-explain/glossary.json`, and the files they came from. |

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
  that the page does not name, missing feature behaviour, touched flow steps
  without `trigger`, behaviour evidence whose base/current quote or line does
  not match, missing background fields/terms, missing problem/fix fields or a
  known cause, missing or incomplete code changes, missing evidence or bad
  evidence ties, left-out evidence (`evidence:`), identifier leaks in
  background and problem/fix, and unexplained uppercase abbreviations in prose
  (`reader: ...`)). The file is still written; fix the warnings and render
  again.
- A missing `title`, `oneLiner`, or `graph` exits with code 2. The `wording`
  case needs no `graph`. A `target` that git cannot find also exits with code 2;
  a missing whole-change `behavior` on a `change` page with a `target`, a
  missing `background`, `problem`, or `fix` on any reviewer explanation with a
  `target`, and missing `codeChanges` or a missing main source file entry with
  coverage also exit with code 2.

### serve

- `serve <file.html>` starts ns-explain's own review server in `scripts/serve.ts` and opens the page at a local URL; the process runs until Ctrl-C or SIGTERM. It binds to `127.0.0.1` only and uses a random port unless `--port <n>` is given. The HTML file's directory is the web root; paths outside it return 403, malformed escapes return 400, and responses carry `cache-control: no-store`.
- In review mode (the default) the server generates a random per-session token, injects `<meta name="nsx-review-token">` into the served artifact only (never into the file on disk or a standalone copy), and writes session metadata to a `0600` file in the temp dir for `poll`. `/api/*` requires that token, rejects cross-site requests and bad `Origin`, and requires JSON for POST bodies. The `/api/send`, `/api/poll`, `/api/reply`, and `/api/state` endpoints carry the round trip: `Send to agent` queues comments, `poll` long-polls for them, `--agent-reply` posts a reply that the page shows, and the page polls `/api/state` for replies and for the artifact file version so it reloads itself when `render` writes a new file.
- Comments (unsent and sent) persist in the page's `localStorage` per report, so a reload keeps them, their sent state, and their marks. The agent runs `node <skill>/scripts/ns-explain.ts poll <file.html>` to receive queued prompts and `node <skill>/scripts/ns-explain.ts poll <file.html> --agent-reply "<text>"` to show its reply and keep listening.
- `--plain` or `--static` serves without the token or review API; comments stay copy-only and `Copy comments` still works. `--no-open` skips opening the browser. Standalone/exported HTML copies opened without the server have no token meta, so `Send to agent` stays hidden and `Copy comments` works as before.

## How to review

Every reviewer page has a short **How to review** guide after the background, in the page language: what to read
first, what to check, how to comment and send the review back, and when to approve. `render` writes it from the
sections that the page has; a manifest has no field for it. The text is in `scripts/templates/reviewer/how-to.ts`.

## Two languages

A reviewer page has two tabs, **Tiếng Việt** and **English**. The manifest is written once in `lang`;
`translations.en` or `translations.vi` repeats only the text, in the same shape, with lists matched by position.
Paths, lines, diffs, ids, and states are never written twice. `render` names each text without a translation. A
manifest without `translations` renders as a one-language page without tabs. The page opens in `lang`, remembers
the tab, and a link to a place in the other language switches to it. Arrow keys, Home, and End move between the
tabs. A comment on the second tab carries `Field: translations.<lang>.<field>`. Plan pages have one language.

## Main-file change tree

The code changes section is a tree: feature, then main file. The feature levels come from the `featureTree`
labels above the file's hunks. Tests and formal specifications are not in it. Choosing a file opens a floating
dialog with what the file is for, its user view and technical view, and every real hunk. A feature of the
feature tree opens the same kind of dialog. Every diff, in one column, has its explanation above it. The dialog
is modal, closes with Escape, the close button, or a click outside, and gives focus back to the item. Without
scripts it is a native popover, and printing puts each diff under its tree item.

The user view and the technical view (problem, fix, each changed file, and a hunk that has a `technical` line)
are tabs; arrow keys, Home, and End move between them. Without scripts and on paper both views show under their
own headings. Long paths in behaviour evidence and file rows cut in the middle and keep the file name; the file
view shows the full path, and `before` evidence opens the file as it was before the change.

## Section toggles

Long sections have a toggle beside their heading, and every one of them starts shut: the few terms to know, how
to review, behaviour before and after, end-to-end flow, evidence, components, feature tree, changed files, the
three lenses, diagram, pseudocode flows, review, edits, skipped files, linked plan, test results, and on a plan
page the changes since the last render, starting point, goals, research, options, plan, risks, and charts.
Background, problem, fix, plain terms, the change tree, an empty evidence section, and the places where the
reader answers have no section toggle. In-page links, saved comments, and printing open what they need. The list
is `FOLDS` in `scripts/core/ui.ts`.

## Manifest

`render` takes a JSON file, conventionally `.ns-explain/<name>.json`. Fields
marked `*` are required.

| Field | Meaning |
| --- | --- |
| `name` | Output file name. Defaults to the manifest filename stem. |
| `lang` | `"vi"` (default) or `"en"`. Language of the manifest text: section labels and the diagram legend. |
| `translations` | `{"en": {…}}` or `{"vi": {…}}`: the text in the other language, in the manifest's shape. Adds the second tab. |
| `target` | `{head, base, ref?, pr?, mr?}`: the commit ids of the explained version. Without `head`, the change ends in the working tree. Without `target`, the page reads the files on disk. `ref` is the source branch; `pr`/`mr` is the request number. At the top of the page the target note links the PR/MR, branch + compare view, and base/head commits on the repository's own GitHub/GitLab remote (self-hosted included), stripping credentials; unpushed commits/local-only branches show a note instead of a dead link, uncommitted changes link the base commit, unknown hosts show text without a link. |
| `title`* | Document title. |
| `oneLiner`* | First chat sentence: who does what, then what the user sees. Plain, no function or file names, status codes, or unseen numbers. |
| `background` | Required for every reviewer explanation with a `target` (missing exits code 2), shown first on the page. `{product, users, area, problem, terms}`: what the product is, who uses it, the part this change is about, what was wrong or missing before, and at least one `{term, explain}` in everyday words. Take facts from the project README, docs, and code; never guess. Never use a project/code term, abbreviation, or component nickname before explaining it in place; `render` warns on unexplained uppercase abbreviations (`reader: "CSV" ...`). Real names stay in technical layers/hunks, each with plain words in `.ref` `data-desc`, node `desc`, `terms`, or hunk `explain`. |
| `problem` | Required for every reviewer explanation with a `target` (missing exits code 2), shown right after `background`. `{what, who, when, cause?, causeState?, technical}` (`technical`: HTML for code readers): what was wrong or missing, who saw it, when they saw it, and the cause from the code, commit message, or issue. If the cause cannot be established, set `causeState: "unknown"` and leave `cause` out; the page says the cause cannot be established. `what`, `who`, `when`, and `cause` are plain fields: no identifiers, status codes, or hidden measurements; `render` warns on leaks, missing fields, and `causeState: "known"` with no `cause`. |
| `fix` | Required for every reviewer explanation with a `target` (missing exits code 2), shown right after the problem. `{what, why, technical}`: what was done, and why this way was chosen, both plain fields under the same no-code-names rule, plus the `technical` HTML for code readers. |
| `codeChanges` | Required for every `change` explanation with a `target` (missing exits code 2), shown after the fix and before evidence. `[{path, role, user, what, why}]`, one entry per main source file in the coverage list; a missing file exits code 2. `role` says what the file is for, `user` what a person sees (plain), `what` and `why` what changed and why (code names belong there). Tied to coverage: each file shows its covered real changed hunks from `featureTree`, each real unified diff under the hunk's plain `explain`. |
| `evidence` | Shown after the code changes and before plain terms on every reviewer page. Missing warns with a `target`; use `[]` when none was found and the page states so. `[{kind: "screenshot" \| "video" \| "log" \| "console" \| "file", title, supports, source, when, stage?: "before" \| "after", url?, file?, text?, alt?}]`. `supports` is `problem`, `fix`, `endToEndFlows[i].steps[j]`, or `hunk:path:line` and links to that place; invalid targets warn. Use a public `url` when one exists, otherwise a local `file` copied into `.ns-explain/artifacts/<name>/` with a relative path, or inline `text`. Text is scrubbed of secrets, tokens, cookies, credential URLs, emails, phones, and home-directory names; credential/token URLs, env/login files, uncheckable binary files, and files over 5 MB each, 20 MB total, or 20,000 inline characters are left out with a reason. Never fabricate or stage evidence, and never upload anything. |
| `featureTree` | Nested `[{label, children, changes}]`. Each `changes` entry is `{kind: "added" \| "modified" \| "removed", text \| old + new, behavior, hunks: [{path, line, diff, explain, technical?}]}`. Features only: no identifiers, file names, status codes, or unseen measurements. `behavior` is required on every change (triggered before/after, side-by-side in the feature dialog; added changes default before to none, removed changes default after to none). With a `target` and `case: "change"`, every real changed hunk of a main source file must be quoted in full in one hunk with a plain `explain`; partial quotes, catch-all items such as "Other changes", and unquoted added/deleted/renamed files fail with exit code 2 and list `coverage: <path>:<range>`. Only tests, formal specifications, generated files, lockfiles, vendored code, build output, snapshots, and binary files are excluded; the page lists them with reasons. Configuration counts as main source. |
| `plainTerms` | HTML paragraphs in plain language, the chat retelling. Features only, with the same number rule. |
| `behavior` | `change` only; required with a `target` (missing exits 2). Whole-change before/after behaviour: `{cases: [{trigger, kind?, beforeState?, afterState?, before?, after?, evidence?, untraced?}], untraced?}` (single case or list also accepted). The page shows each case card with its shared trigger above side-by-side **Before** / **After** columns, plus evidence. `kind` is `main`, `error`, `edge`, `wait`, or `retry`; include error and edge cases. `beforeState`/`afterState` are `present`, `none` (new/removed feature), or `unknown` (say why instead of guessing). Take `before` from base code or a real run. `evidence` items are `{stage: "before" \| "after", path?, line?, quote?, note?}`; `quote`/`line` are checked against the base version for `before` and the explained version for `after`; a `before` path needs `target`. Plain fields stay plain; evidence may keep code paths, quotes, and values. Each `featureTree` change also needs its `behavior` (shown in the feature dialog), and each touched `endToEndFlows` step needs `trigger` plus its before/after pair. |
| `components` | `change` only. `[{id, name, what, receives, handsOn, talksTo, external?, change?, before?, flowSteps?, graphNodes?, detail, terms, untraced?}]`: one card per system part, including unchanged and external (`external: true`) parts. Plain `name`, `what`, `receives`, `handsOn`, `before`, and `untraced` stay free of code names, status codes, and unseen numbers; `detail` is HTML with `.ref` spans and `terms` explains each technical term in place. `flowSteps` lists zero-based `{flow, step}` links to the end-to-end flow and `graphNodes` lists diagram node ids; the page links both ways and highlights the node on click. `change` marks touched components and `before` says what was different. |
| `endToEndFlows` | `change` only. `[{title, steps, untraced?}]`: one entry per flow, from the user's first action to what they finally see. Each step is `{plain, detail?, terms?, change?, trigger?, beforeState?, before?, after?, afterState?, evidence?, branch?, untraced?}`. Plain sentences come first; `detail` is HTML with `.ref` spans, and `terms` explains each technical term in place. `change` marks touched steps (`same`, `added`, `modified`, `removed`); a touched step needs `trigger` and gets a side-by-side before/after pair (`plain` is the after sentence, `before` the before sentence; added defaults before to none, removed defaults after to none; `beforeState`/`afterState` are `present`/`none`/`unknown`; `evidence` uses the same stage objects as `behavior`). `branch` marks `main`, `error`, `wait`, or `retry`. Plain fields stay free of code names, status codes, and unseen numbers; technical detail is expandable in the page. `untraced` records what was not traced. |
| `lenses` | `{creational, structural, behavioral}` HTML fragments. Components are named with `<span class="ref" data-path data-line data-desc>`, and technical names, status codes, retry counts, buffer times, and internal measurements live in the end-to-end flow's and components' technical detail, these lenses, and the diagram. |
| `pseudocode` | `[{title, code}]`, one per flow, HTML only. |
| `concepts` | `[{term, explain}]`. `render` wraps each term in the prose with a click popover. |
| `graph`* | The diagram, see below. |
| `theme` | `"system"` (default, follows the OS) `"light"`, or `"dark"`. |
| `extraHead` | Raw HTML appended to `<head>`, for project fonts or tokens. |
| `files` | Extra repo-relative paths to embed besides the auto-detected ones. |
| `skipped` | `[{path, why}]`: changed files that the page does not explain. Main source files cannot be skipped: `render` warns and coverage requires their hunks in `featureTree`; the coverage section lists excluded files with reasons. |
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
The top note links the explained commit(s), branch/compare view, and PR/MR on the repository's own remote when it is GitHub or GitLab (including self-hosted), from the manifest `target` fields; credentials are stripped and remote links appear only for what exists on the remote. The HTML page opens with `background` (what the product is, who uses it, the part in this change, what was wrong before), a few terms to know in their own section, the problem (what was wrong or missing, who saw it, when, and the cause or that it cannot be established), the fix (what was done and why this way), and the code changes in main source files (what changed and why, every covered hunk's real diff under its explanation), evidence tied to the problem, fix, step, or hunk (public link or local artifact copy, scrubbed and capped; none found is stated), then plain terms, then the required behaviour before/after
section: each case shows its shared trigger above side-by-side **Before** /
**After** columns, including error and edge cases, with base/current evidence
where available (taken from the base code or a real run; a new feature says
there was no behaviour before, and an unknown old behaviour says so). Then one
end-to-end flow per flow from the user's first action to what they finally see:
plain steps with touched steps and branches marked, a side-by-side before/after
pair for each touched step, expandable technical detail beside each step, and
technical terms explained in place. Next, the components section gives one card
per system part in plain words: what it is and does, what it receives, what it
hands on, which parts it talks to, whether it is external, and what changed
before, with links to flow steps and diagram nodes and expandable technical
detail. Below that, the feature tree, the changed-files coverage list (with
each excluded file and its reason), the three lenses, the interactive diagram,
and the pseudocode flows render under the heading "Phần cho người đọc code"
("For readers of code"). The manifest field `case` picks the sections. Omit
`case` and the page is `change`; `fault` drops the feature tree and the
creational lens, `map` explains existing code and does not need a diff,
`wording` shows plain terms and before-and-after edits, and `review` shows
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
section. The page above these holds plain terms first, then the feature tree
under the "Phần cho người đọc code" heading.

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
- A commented block gets a bar on its left edge. The row or underlined word that
  opens a commented popover gets a dot, so you can see where comments are
  without opening anything.
- Comments persist in `localStorage` per report, so unsent and sent notes survive a reload (as do their marks and sent state). Agent replies and queued prompts stay in the running review server; reloading the page fetches the replies again. `Clear all` clears the saved notes.
- The `Comments (n)` button, bottom right (a bottom bar on a phone), opens the list in document order. Each
  entry shows its place, an excerpt, and the note, with `Jump to`, `Edit` and
  `Delete`. `Jump to` scrolls to the block, or reopens the dialog, popover, or file that
  held the comment and flashes it. `Clear all` asks for a second click.
- The `Copy comments` button, next to it, copies all comments as plain text.
  Each entry has the section, the position inside it (paragraph number, feature
  path, popover, or file and line), an excerpt, the selected text, the files the
  block refers to, and the comment. Paste it into the agent, which edits the
  manifest and renders again.
- With ns-explain's own review server (`ns-explain serve`), a `Send to agent`
  button appears beside `Copy comments`. It sends every new or edited comment,
  plus answers and the decision when present, to `/api/send`; the page has its
  own `Agent replies` panel instead of a wrapper. The agent runs
  `ns-explain poll <file.html>` and receives one prompt per comment, with
  `tag: "ns-explain-comment"` and `Context data` JSON carrying `title`,
  `report`, `where`, `field`, `excerpt`, `quote`, `files`, and `comment`.
  Answers and the decision arrive as a `ns-explain-report` prompt. After
  editing the manifest and re-rendering, the page live-reloads and the agent
  runs `ns-explain poll <file.html> --agent-reply "<text>"`; the reply appears
  in the Agent replies panel and the poll keeps listening. The comment layer
  keeps ns-explain's precise targets (flow steps, lens lines, diagram, feature
  hunks, reference popovers, and file lines). On a standalone or exported copy
  opened without the server, `Send to agent` is hidden and `Copy comments`
  works as before.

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
  - `scripts/src/comments.ts` bridge, `Send to agent`, agent-reply polling,
    conversation panel, and `localStorage` note persistence ↔ Lavish's injected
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
