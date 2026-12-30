# ns-explain artifact playbook

Fetched on demand by `ns-explain.ts playbook <template>` — read it fully before
writing a manifest. This file holds the rules every template shares. The
template's own playbook follows it. The page comes from a fixed template. You
write only a JSON manifest, never the HTML, its CSS, or its wiring.

Templates: run `ns-explain.ts templates` to list them. `reviewer` explains a
code change. Its manifest field `case` picks the sections (`change`, `review`,
`fault`, `map`, or `wording`). Omit `case` and the page is `change`. `planner` plans work.

## Workflow

1. Write `.ns-explain/<short-kebab-name>.json` under the current working
   directory (schema in the template playbook below). Set `"template"` to the
   template id; leave it out for `reviewer`. For a reviewer report, the chat
   reply has the four plain items the skill lists (`oneLiner`, before/after,
   difference from other changes in the same story, plain retelling). Put
   `oneLiner` and `plainTerms` from that reply into the manifest. Write the
   newcomer background (`background`), the problem and fix (`problem`, `fix`),
   the per-file code changes (`codeChanges`), evidence tied to what it supports
   (`evidence`), before/after behaviour (`behavior`), end-to-end flow, the
   feature tree, the three lenses, the pseudocode flows, and the graph model
   only for the HTML export, from the same reading of the diff and its callers
   and callees. Background facts come
   from the project README, docs, and code, not guesses. Say in `problem.cause`
   what the code, commit message, or issue shows; when the cause cannot be
   established, set `causeState: "unknown"` and do not invent one.
   Behaviour before/after sits between `plainTerms` and the end-to-end flow; the
   end-to-end flow and components then sit before the code-reader heading; the
   feature tree, lenses, pseudocode flows, and graph sit under the heading
   "Phần cho người đọc code" ("For readers of code"). Never put them in chat.
   Do not re-derive them from the diff.
2. `node <this skill's dir>/scripts/ns-explain.ts render .ns-explain/<name>.json`
   — builds the TypeScript viewer, writes one `.ns-explain/<name>.html` with
   that bundle inlined, and embeds every referenced file's body into the file
   store. Read its stderr and re-render until it is clean: `warning:` lines
   cover broken graph references (duplicate ids, dangling edge/flow targets),
   `.ref` contract violations (missing `data-desc`, non-numeric `data-line`, a
   label that looks like a path), a line number or a diff line that does not
   match the code (see "Places must match the code"), a bare `<code>identifier</code>` that should
   be a `.ref`, and the checks of the template (the reviewer warns on
   identifier, status-code, and hidden-measurement leaks into plain fields,
   missing end-to-end step details such as `plain`, `trigger`/`before` on a
   touched step, and `terms` beside technical detail, plus behaviour
   before/after cases, base/current evidence mismatches, missing feature
   behaviour, missing background fields/terms, missing problem/fix fields or a
   known cause text, missing or incomplete code changes, missing evidence or
   bad evidence ties, left-out evidence (`evidence:`), identifier leaks in
   background and problem/fix, and unexplained uppercase abbreviations
   (`reader:`)); `missing file` lines
   mean a referenced file could not be read. For a reviewer explanation, run
   the Newcomer check in the reviewer playbook before serving. A missing required field, an unknown
   `template`, an unknown reviewer `case`, or a template that is not available
   stops `render` with exit code 2 and writes no HTML.
   Render needs `bun` on PATH to build the viewer. `render` also keeps the
   previous manifest of the same name in `.ns-explain/.history/` so a template
   can show what changed since the last render.
3. `node <this skill's dir>/scripts/ns-explain.ts serve .ns-explain/<name>.html`
   — this starts ns-explain's own loopback review server, injects a per-session
   token, opens the page at a local URL, and keeps running until stopped. The
   reader sends comments with `Send to agent`; notes (unsent and sent) persist
   in the page across reloads. `--plain`/`--static` serves copy-only without the
   review API; `--port <n>` and `--no-open` control the server and browser.
   Give the user the URL it prints.
4. Run `node <this skill's dir>/scripts/ns-explain.ts poll .ns-explain/<name>.html`
   to receive queued prompts (each carries `Context data` with `where`, `field`,
   `excerpt`, `quote`, `files`, and `comment`, or the planner answers and
   decision). Apply each to the manifest, run step 2 again (the review server
   live-reloads the page when the HTML file changes), and answer with
   `node <this skill's dir>/scripts/ns-explain.ts poll .ns-explain/<name>.html --agent-reply "<your answer>"`;
   the reply shows in the page's Agent replies panel and the poll keeps
   listening. Do not use `nohup` or a bare `&` without a real wake callback;
   `--timeout-ms <n>` is only for a test wait. When the page is standalone,
   exported, or `--plain`-served, the user pastes the copied review comments
   back instead; apply each to the manifest and run step 2 again.

## Terms to keep untranslated — the glossary

Some words must stay as written whatever the report language: product, editor
and domain names such as `toolbar`, `composer` or `word document`. Pin them in a
glossary instead of repeating the rule in each chat:

- `~/.ns-explain/glossary.json` applies to every repo on this machine.
- `.ns-explain/glossary.json` applies to the repository. `glossary` and `render`
  look for the git root, then the nearest parent folder that holds `.ns-explain`,
  so running from a subfolder still finds it.
- Format: `{"keep": ["toolbar", "word document", "InteractiveEditor"]}`. A term
  can hold several words. Both files are read and the lists are added together;
  a term that appears twice (any letter case) is kept once, with the spelling of
  the user file.

`ns-explain.ts glossary` prints the merged list and which files it came from;
`playbook` prints the same list before this text. When the list is not empty,
keep every term exactly as written in the `title`, `oneLiner`, feature tree,
end-to-end flow, plain terms, lenses, pseudocode comments, graph labels and
notes, and `concepts`.

**If the user asks you to stop translating a word, add it to the glossary.**
Use the repo file for a project term and the user file for a general one. Create
the file and the `.ns-explain` folder if they are missing, keep the terms that
are already there, and tell the user which file you changed. Do not leave the
rule only in the chat or in a manifest: the next report would translate the
word again. A broken file is skipped with a `warning:` line on stderr, so run
`glossary` after you edit it.

## Rules of this repository

`.ns-explain/rules.md` at the repository root holds rules for one repository
only. `playbook` prints it after the template rules. It can add checks. It does
not change the manifest schema. Keep it under 40 lines.

## Review comments

Every export includes a comment layer; it needs no manifest field. The reader
hovers a block (or selects text) and clicks the comment icon, writes a note, and
either sends new notes to the agent with `Send to agent` when the page is served
by ns-explain's own loopback review server (`ns-explain serve`), or copies all
notes with `Copy comments` with the bottom-right button. Notes (unsent and sent)
and planner answers persist in the browser across reloads. Comments can also be
made inside a feature's diff popover, a reference popover, and the "View file"
dialog. Some templates add inputs to the page (a planner answer box, a decision
with a verdict). The copy button also works when the reader has only answers or a
verdict and no comment. A standalone, exported, or `--plain`-served copy has no
review token, so `Send to agent` stays hidden and `Copy comments` works as before.

ns-explain's review server is loopback only (`127.0.0.1`) and controls the page
with a per-session token plus same-origin checks. Queued comments arrive through
`ns-explain poll <file.html>` as one prompt per comment: its text names the place
and note, and its `Context data` JSON carries `kind: "ns-explain-comment"`,
`title`, `report`, `where`, `field`, `excerpt`, `quote`, `files`, and `comment`.
Answers and the decision arrive as one `kind: "ns-explain-report"` prompt. Apply
each to the manifest, render again (the review server live-reloads the page when
the HTML file changes), then answer with
`ns-explain poll <file.html> --agent-reply "<text>"`; the reply appears in the
page's Agent replies panel and the poll keeps listening.

Lavish Editor (`https://github.com/kunchenguid/lavish-axi`, MIT) is the written
reference for this feature, not a runtime dependency: the README section
"Review server reference: Lavish Editor" and the headers of `scripts/serve.ts`
and `scripts/src/comments.ts` record the studied version/commit, the part
mapping, and what was deliberately left out for future updates.

The copied block looks like:

```
# Review comments on "<title>"
Report: .ns-explain/<name>.html (manifest: .ns-explain/<name>.json)
2 comments. Apply each one to the manifest, then render again.

## 1. <section> › <position>
Field: <manifest path>
Block: "<excerpt of the block>"
Selected: "<quoted text, when the comment was made on a selection>"
Files: <path:line, ...>
Comment: <the reader's note>

## Answers
### 1. <question text>
Field: questions[Q1]
Answer: <value>

## Decision
Verdict: approve | request-changes
Note: <text>
```

- `Field:` names the manifest path of the block (`oneLiner`, `featureTree`,
  `endToEndFlows[0].steps[1]`, `components[0]`, `lenses.creational`,
  `pseudocode[0]`, `questions[Q1]`, `phases[P1].steps[T1.2]`).
  The line is there when the page knows the field. Change that field in the
  manifest. When there is no `Field:` line, find the field from the section name
  (the template playbook has a field mapping) and match the paragraph by its
  `Block` excerpt, since `Paragraph N` counts only the commentable paragraphs in
  that section.
- `## Answers` lists the answers the reader typed on the page. Apply each one to
  the manifest: set `questions[].answer` for the question named by `Field:`. Then
  render again.
- `## Decision` holds the verdict. `approve` means the reader accepts the
  document. `request-changes` means it needs work: treat its `Note:` like a
  comment and change the manifest to match it. Do not treat the verdict as an
  answer to a question.

Comments made inside a box are marked by their position text:

- `<feature path> › <file>:<line>` is one hunk of that feature's popover. Change
  that `hunks[].diff` or `hunks[].explain` in `featureTree`.
- `Giải thích chi tiết: <name>` / `Detail popover: <name>` is the popover of a
  component. Change the `data-desc` of that `.ref` span, or the `desc` of that
  graph node or edge.
- `Xem file › <path>:<line>` / `File view › <path>:<line>` is a line of the
  embedded source. The file is not part of the manifest: the comment is about
  the code itself, or about which line a `.ref` should point at (`data-line`).
- `Các thành phần › <name>` / `Components › <name>` is one component card.
  Change the `name`, `what`, `receives`, `handsOn`, `talksTo`, `external`,
  `change`, `before`, `flowSteps`, `graphNodes`, `detail`, `terms`, or
  `untraced` of that `components[]` entry. A comment on the changed-files
  coverage list is about the diff and the feature tree: change the covering
  hunk or its `explain`.

Do not edit the rendered HTML; change the manifest and render again.

## Naming components in prose — the `.ref` contract

In the code-reader fragment fields (reviewer: `lenses.*`,
`endToEndFlows[].steps[].detail`, and `components[].detail`; planner: the HTML
fields), **every named component — variable, function, class, interface,
constant, field, parameter — is a `.ref` span**, never a bare `<code>` (the
renderer warns on `<code>identifier</code>`). The reviewer's chat reply, its
`oneLiner`, its feature tree, its background fields (`product`, `users`,
`area`, `problem`, `terms`), its problem fields (`what`, `who`, `when`,
`cause`) and fix fields (`what`, `why`), its behaviour plain fields (`trigger`,
`before`, `after`, `untraced`), its end-to-end flow plain fields (`title`, `plain`,
`trigger`, `before`, `after`, `untraced`), its component plain fields (`name`,
`what`, `receives`, `handsOn`, `before`, `untraced`), and its plain terms stay
plain: no `.ref` spans and no code component names there. Real names stay in
technical layers and hunk popovers, each with plain words: `.ref` `data-desc`,
node `desc`, technical `terms`, and hunk `explain`; any abbreviation or project
term at first use is explained in place or listed in `background.terms`.
Behaviour `evidence` is structured separately and may keep code paths, lines,
quotes, and notes. The path stays out of the sentence:

```html
<span class="ref" tabindex="0"
      data-path="internal/orders/filter.go"
      data-line="42"
      data-desc="Quyết định đơn hàng nào khớp bộ lọc; dùng ở mọi nơi liệt kê đơn.">OrderFilter</span>
```

- `data-path` — path relative to the repo root (the cwd `render` runs in).
  **Required on every `.ref`** — every popover shows path + description + View
  file. Platform APIs and built-ins (`AbortController`, `setTimeout`, pdf.js
  objects) point at the closest repo call site, and `data-desc` says they are
  platform APIs.
- `data-line` — the line where the symbol is defined; set it whenever the span
  names a symbol.
- `data-desc` — the component's general job, not just its role in this change.
- The span's visible text is the component's display name **only** — never
  `file.ts:71` or `pkg/foo`. Two same-named components keep the same label
  (`withTimeout` … `withTimeout`); the popover's path disambiguates them, and
  you may name the area in plain prose outside the span ("phía portal", "phía
  renderer pdf"). A `.ref` that names a *file* itself (a spec file) keeps its
  filename as the label — that is the file's name, not a location leak.
  `render` warns when a label looks like a path. `class` may hold `ref`
  together with other tokens.
- The renderer reads every file a `data-path` or graph `path` points at and
  embeds it — write the span, never the file body.

## Places and coverage must match the code

`render` compares the manifest with the code. Place problems and wrong diff
lines warn; an uncovered real change stops a `change` page. It still writes the
page for warnings.

- A line number must exist in the file.
- The name in a `.ref` or on a diagram node must stand within three lines of its
  line. The warning gives the nearest line that holds the name. In a plan, only
  the line number is checked, because a plan can name code that does not exist yet.
- Each `+` and `-` line of a hunk must be in the change. Copy the lines from the
  diff. To shorten a line, write `…` in place of the part you leave out.
- **Behaviour evidence.** For `behavior` cases on the whole change, a feature
  change, or a flow step, each evidence item has `stage: "before" | "after"`.
  With a `path`, a `before` item is checked against the base version (a missing
  `target` warns) and an `after` item against the explained version; `line` and
  `quote` must match that version. A new feature says `beforeState: "none"`; a
  removed feature says `afterState: "none"`; if the old behaviour cannot be
  established, say `beforeState: "unknown"` and say why instead of guessing.
  Whole-change `behavior` is required with a `target` (missing exits 2), every
  feature change needs `behavior` (warns), and every touched flow step needs
  `trigger` plus its before/after pair.
- **Coverage of a real change.** For a `change` page with a `target`, every real
  changed hunk of a main source file must be quoted in full in one feature-tree
  hunk with a plain `explain`. A partial quote is uncovered. Added, deleted, and
  renamed files count; a pure rename or empty file needs a hunk with its path, a
  non-empty `diff` note, and a plain explanation. Configuration counts as main
  source. Only tests, formal specifications and proofs, generated files,
  lockfiles, vendored third-party code, build output, test snapshots, and binary
  files may stay out; the HTML coverage
  section lists every excluded changed file and its reason. A catch-all feature
  item such as "Other changes", "Misc", or "Các thay đổi khác" cannot satisfy
  coverage. An uncovered hunk prints
  `coverage: <path>:<line range> is not covered by any feature change ...` and
  stops `render` with exit code 2 before it writes HTML. The same coverage rule
  feeds the per-file code changes section near the top: with a target, every
  main source file needs a `codeChanges` entry `{path, role, user, what, why}`, and every
  covered hunk's real diff shows beside its plain `explain`; a missing entry or
  file stops `render` with exit code 2.
- **Two languages.** A reviewer page has Vietnamese and English tabs. Write the
  manifest in `lang`, then repeat only the text in `translations.<other>`. The
  problem, the fix, and each main file have a user view and a technical view.
- **Evidence.** Each top-level `evidence` item names the place it supports
  (`problem`, `fix`, `endToEndFlows[i].steps[j]`, or `hunk:path:line`), where
  it came from (`source`), when (`when`), and a public `url`, local `file`, or
  inline `text`. Record only what really exists or what the agent honestly
  produced by running the thing; never fabricate or stage evidence. Public
  links win; otherwise `render` copies the local file into
  `.ns-explain/artifacts/<name>/` and links it by relative path. Text is
  cleaned of secrets, tokens, cookies, credential URLs, emails, phone numbers,
  and home-directory names; environment/login files, uncheckable binary files,
  and items over the size caps are left out with a visible reason. Nothing is
  uploaded. When none was found, write `evidence: []` and the page states so.
- The `quote` of a `code` or `doc` source must be in the file while the plan is a
  draft.

For each warning, open the file and correct the manifest. Do not remove the line
number only to silence the warning. If the manifest is right, keep it and tell
the user.

## Before you embed a file

`render` copies the whole body of every referenced file into the HTML page.
Do these checks before you write a path or a `diff` in the manifest:

- Do not reference a file that holds a secret: a private key, a password, a
  token, or an environment file. Do not copy such a line into a `diff`.
- If a secret is part of the change, name the file and say that it holds a
  secret. Do not write its value in the chat or in the manifest.
- Print the diff of such a file only by name, for example with
  `git diff --name-only`.

`render` leaves out an environment file, a login file (`.netrc`, `.pypirc`,
`.dockercfg`), an `.npmrc` that holds a login, and a file or a diff that shows a
private key, and it warns. It does not find a password or a token in other files.
Keep to the rules above.

## Concepts the user asked about — `concepts`

Only when the user asked what a word or idea means. Each `explain` is the
Concepts reply text, not a second definition. Do not hand-write popover
spans; `render` wraps the words. `render` warns on a hand-written `.term`.

```json
"concepts": [
  { "term": "timeout", "explain": "Một cái đồng hồ đếm ngược. Hết giờ mà chưa xong thì dừng." }
]
```

- `term` — the word as it stands in the prose. Matching ignores letter case and
  takes whole words only. A term needs two characters or more.
- `explain` — plain text, one short paragraph. No file names.
- `render` wraps each match in the prose. It leaves code, links, and controls alone.
- A `.ref` or a diagram node label whose text is exactly that word keeps
  its own popover and adds this explanation under it. An edge with `decides`
  shows `label — decides`, so exact-label matching does not apply to that edge.
- `render` warns when an entry lacks `term` or `explain`, is shorter than two
  characters, is listed twice, or never appears. A code name that is already a
  `.ref` or diagram label counts as appearing — do not push it into the prose
  just to host the popover.

## `graph` — the interactive diagram DSL

Exactly one graph models the whole change. The viewer shows every element at
once. Never several diagrams, never Mermaid/SVG/images.

```json
{
  "nodes": [
    { "id": "orderFilter", "label": "OrderFilter", "kind": "class",
      "parent": "pkgOrders",
      "change": "modified", "desc": "Quyết định đơn nào khớp bộ lọc.",
      "path": "internal/orders/filter.go", "line": 42 },
    { "id": "pkgOrders", "label": "internal/orders", "kind": "package",
      "path": "internal/orders/filter.go", "line": 1 }
  ],
  "edges": [
    { "id": "e1", "source": "handler", "target": "orderFilter",
      "label": "gọi", "decides": "nhận hay bỏ đơn",
      "path": "internal/orders/handler.go", "line": 18, "change": "added" }
  ],
  "flows": [
    { "id": "happy", "title": "Lọc thành công",
      "steps": [
        { "target": "e1", "note": "HTTP nhận request" },
        { "target": "orderFilter", "note": "pageSize <= 50 thì nhận" }
      ] }
  ]
}
```

- Every node is a real component, `label` is its verbatim name; `parent` groups
  nodes into package/module compounds. Compounds stay open and do not open the
  popover. `path` + `line` on a child node fill the click popover and the View
  file dialog at the symbol's definition.
- The three lenses describe the same change in different ways. Structural =
  who talks to whom (edge `label` names the hop, `decides` says what it
  decides); creational = what is constructed/discarded (`kind`, creation edges
  like `"tạo"`/`"hủy"`); behavioral = one `flows` entry per outcome, `steps`
  replayed as an animated highlight with a per-step caption.
- The `lens` field is accepted but ignored. Do not spend time on it.
- `change` drives color: `added` green, `modified` amber, `removed` red dimmed
  + dashed (always visible — before/after in one view), `same` neutral.
- Node `desc`, edge `label`/`decides`, and flow `note`s are in the document
  language; identifiers stay verbatim.
- One merged graph shows every element. Do not make one graph for each lens.
- Child nodes and edges carry `path` + `line` so the popover is complete:
  nodes point at the symbol's definition, edges point at the **call site** —
  the source node's file/line where the hop happens. `render` warns on a node
  or edge without `path`, and warns on a child node (not a `package`
  container) or an edge without `line`.
  The popover warning mentions missing `path` and `line` separately.
