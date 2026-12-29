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
- Optional: `lavish-axi` on `PATH` (MIT, local server, no cloud) for live review comments and agent replies. Without it, comments still work with `Copy comments`.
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
| `serve <file.html> [--no-open] [--plain] [--port <n>]` | Opens a Lavish Editor review session (using `lavish-axi` on `PATH`, or `LAVISH_AXI_BIN`) so comments are sent to the agent and replies show in the page; `--plain` or `--port` serves the directory with the plain local server and keeps comments copy-only. |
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
  that the page does not name). The file is still written; fix the warnings
  and render again.
- A missing `title`, `oneLiner`, or `graph` exits with code 2. The `wording`
  case needs no `graph`. A `target` that git cannot find also exits with code 2.

### serve

- With `lavish-axi` on `PATH` (or `LAVISH_AXI_BIN` pointing at it),
  `serve <file.html>` opens a Lavish Editor review session through
  `lavish-axi <file.html> --no-gate` and returns; Lavish keeps its local server
  running and live-reloads the page when it is re-rendered. Use
  `lavish-axi poll <file.html>` to receive queued comments and
  `lavish-axi poll <file.html> --agent-reply "<text>"` to show a reply and keep
  listening. `--no-open` is passed through; `--reopen` reopens a user-ended
  Lavish session.
- If `lavish-axi` is missing, or with `--plain`, `--static`, or `--port`, it
  falls back to `serve.ts`: binds to `127.0.0.1` only, uses a random port unless
  `--port` is passed, serves the HTML file's directory as the web root (paths
  outside it return 403), prints `serving <dir>` and the URL, sends
  `cache-control: no-store`, opens the browser unless `--no-open` is set, and
  runs until stopped (Ctrl-C or SIGTERM). There is no authentication; it is a
  local preview server. Comments in that mode stay copy-only.

## Manifest

`render` takes a JSON file, conventionally `.ns-explain/<name>.json`. Fields
marked `*` are required.

| Field | Meaning |
| --- | --- |
| `name` | Output file name. Defaults to the manifest filename stem. |
| `lang` | `"vi"` (default) or `"en"`. Sets section labels and the diagram legend. |
| `target` | `{head, base, ref?}`: the commit ids of the explained version. Without `head`, the change ends in the working tree. Without `target`, the page reads the files on disk. |
| `title`* | Document title. |
| `oneLiner`* | First chat sentence: who does what, then what the user sees. Plain, no function or file names, status codes, or unseen numbers. |
| `featureTree` | Nested `[{label, children, changes}]`. Each `changes` entry is `{kind: "added" \| "modified" \| "removed", text \| old + new, hunks: [{path, line, diff, explain}]}`. Features only: no identifiers, file names, status codes, or unseen measurements. With a `target` and `case: "change"`, every real changed hunk of a main source file must be quoted in full in one hunk with a plain `explain`; partial quotes, catch-all items such as "Other changes", and unquoted added/deleted/renamed files fail with exit code 2 and list `coverage: <path>:<range>`. Only generated files, lockfiles, vendored code, build output, snapshots, and binary files are excluded; the page lists them with reasons. Tests and configuration count as main source. |
| `plainTerms` | HTML paragraphs in plain language, the chat retelling. Features only, with the same number rule. |
| `components` | `change` only. `[{id, name, what, receives, handsOn, talksTo, external?, change?, before?, flowSteps?, graphNodes?, detail, terms, untraced?}]`: one card per system part, including unchanged and external (`external: true`) parts. Plain `name`, `what`, `receives`, `handsOn`, `before`, and `untraced` stay free of code names, status codes, and unseen numbers; `detail` is HTML with `.ref` spans and `terms` explains each technical term in place. `flowSteps` lists zero-based `{flow, step}` links to the end-to-end flow and `graphNodes` lists diagram node ids; the page links both ways and highlights the node on click. `change` marks touched components and `before` says what was different. |
| `endToEndFlows` | `change` only. `[{title, steps, untraced?}]`: one entry per flow, from the user's first action to what they finally see. Each step is `{plain, detail?, terms?, change?, before?, branch?}`. Plain sentences come first; `detail` is HTML with `.ref` spans, and `terms` explains each technical term in place. `change` marks touched steps (`same`, `added`, `modified`, `removed`) and `before` says what was different before; `branch` marks `main`, `error`, `wait`, or `retry`. Plain fields stay free of code names, status codes, and unseen numbers; technical detail is expandable in the page. `untraced` records what was not traced. |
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
The HTML page opens with plain terms, then one end-to-end flow per flow from the
user's first action to what they finally see: plain steps with touched
steps and branches marked, expandable technical detail beside each step, and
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
reviewer manifest.
The optional `plan` field holds the path of a planner manifest that the change
implements. The `change` case shows that link.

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

![Feature popover showing a diff and its explanation](docs/screenshots/feature-popover.png)

Clicking a feature opens a popover with the diff that implements it and a
plain sentence about what that diff does.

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
- The comment cards live in memory only. Reloading the page drops them; in Lavish Editor the queued prompts, agent replies, and any sent feedback stay in the Conversation panel.
- The `Comments (n)` button, bottom right (a bottom bar on a phone), opens the list in document order. Each
  entry shows its place, an excerpt, and the note, with `Jump to`, `Edit` and
  `Delete`. `Jump to` scrolls to the block, or reopens the popover or file that
  held the comment and flashes it. `Clear all` asks for a second click.
- The `Copy comments` button, next to it, copies all comments as plain text.
  Each entry has the section, the position inside it (paragraph number, feature
  path, popover, or file and line), an excerpt, the selected text, the files the
  block refers to, and the comment. Paste it into the agent, which edits the
  manifest and renders again.
- With Lavish Editor (`ns-explain serve` when `lavish-axi` is installed), a
  `Send to agent` button appears beside `Copy comments`. It sends every new or
  edited comment, plus answers and the decision when present, to Lavish's
  queue; the page is wrapped in Lavish Editor's chrome with its Conversation
  panel. The agent runs `lavish-axi poll <file.html>` and receives one prompt
  per comment, with `tag: "ns-explain-comment"` and `Context data` JSON carrying
  `title`, `report`, `where`, `field`, `excerpt`, `quote`, `files`, and
  `comment`. Answers and the decision arrive as a `ns-explain-report` prompt.
  After editing the manifest and re-rendering, the agent runs
  `lavish-axi poll <file.html> --agent-reply "<text>"`; the reply appears in the
  Conversation panel and the poll keeps listening. Lavish's own annotation
  layer is disabled in favor of ns-explain's precise targets (flow steps, lens
  lines, diagram, feature hunks, reference popovers, and file lines). On a
  shared or exported copy opened without Lavish, the same comment layer stays
  in memory and `Copy comments` works as before.

Button and dialog text follow the manifest `lang` (`vi` or `en`). The buttons
move into an open dialog or popover, because those sit above the page.

## Layout

```
SKILL.md                         skill instructions for the agent (router)
scripts/ns-explain.ts            CLI dispatch: playbook, templates, render, serve, tasks, glossary
scripts/serve.ts                 local HTTP server used by `serve`
scripts/rules.ts                 rules of one repository (.ns-explain/rules.md)
scripts/playbook-shared.md       shared rules, printed first by `playbook <template>`
scripts/core/                    shared code: html, concepts, refs, target, locate, graph, charts, revision, l10n, shell
scripts/core/shell.html          fixed HTML shell filled in by `render`
scripts/templates/reviewer/      reviewer render, case table, copy, playbook.md
scripts/templates/planner/       planner model, source check, render, copy, playbook.md
scripts/src/                     TypeScript viewer and page runtime, bundled by bun
scripts/styles/, scripts/vendor/ stylesheet source; built CSS, fonts, libraries, licenses
scripts/*.test.ts                tests (run with `bun test`)
docs/                            example manifests and screenshots
```
