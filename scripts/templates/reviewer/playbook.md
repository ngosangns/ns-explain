# Reviewer template

Use `"template": "reviewer"` (or leave `template` out) to explain a code change.
The shared rules above (workflow, glossary, review comments, `.ref` contract,
concepts, graph DSL) apply to every field here.

## Chat reply and the code-reader part

The chat reply of a `change` has exactly four items and no others:

1. One sentence: who does what, then what they see. This goes in `oneLiner`.
2. Before and after: one sentence for each side, only what is visible on the
   screen.
3. How this change differs from other changes in the same story. Omit this
   item when there is no other change in that story.
4. Two or three short sentences that retell the story in everyday words. This
   goes in `plainTerms`.

In all four items name no function, no file or path, no status code, no retry
count, no buffer time, and no measurement the user cannot see. Write a number
only when it appears on the screen, or when the user waits and the screen shows
a message with that wait. Never put the feature tree, the end-to-end flow, the
components, the three lenses, the pseudocode flows, or the diagram in chat.
They are HTML only. The end-to-end flow and then the components sit between
plain terms and the code-reader heading "Phần cho người đọc code" ("For readers
of code"). A person who never opens the HTML must still learn what the user
sees from the chat reply.

For `fault` and `map`, the chat reply is one sentence naming the subject plus
two or three short plain sentences of what the user sees; the structural and
behavioral detail is HTML only. For `review` and `wording`, use the rules of
that case below.

## How-to-review guide

`render` adds a "How to review" (`Cách review`) guide after the background from
the sections that the page has. Write nothing for it. A review comment that says
`Approve` (`Đồng ý`) is an approval, not an edit request.

## Field mapping for review comments

When a pasted comment has no `Field:` line, find the manifest field from the
section: `Tóm tắt`/`Summary` is `oneLiner`, the feature section is `featureTree`,
background is `background`, the problem is `problem`, the fix is `fix`, the
code changes section is `codeChanges`, evidence is `evidence`, plain terms is `plainTerms`,
`Hành vi trước và sau`/`Behaviour before and after` is
`behavior`, `Luồng từ đầu đến cuối`/`End-to-end flow` is
`endToEndFlows`, `Các thành phần`/`Components` is `components`, the review
section is `review`, the three lens sections are `lenses.*`, `Sửa câu chữ`/
`Edits` is `edits`, `Sơ đồ`/`Diagram` is `graph`, flows are `pseudocode`,
`File đã đổi nhưng không giải thích`/`Changed files not explained here` is `skipped`, and
`Kết quả test`/`Test results` is `testResults`. The changed-files coverage
list comes from the diff and the feature tree, not from a manifest field.
The page marks these blocks with `data-nsx-field`, so a comment normally
carries the `Field:` line already.

## Manifest schema

```json
{
  "name": "order-page-size",
  "lang": "vi",
  "target": { "base": "1f0c2d3e4b", "head": "9a8b7c6d5e", "ref": "feature/page-size" },
  "title": "Phân trang đơn hàng tăng lên 50",
  "oneLiner": "Người mở trang đơn hàng giờ thấy 50 đơn mỗi trang thay vì 10.",
  "background": {
    "product": "Trang đơn hàng là công cụ nội bộ để xem và xử lý đơn hàng của cửa hàng.",
    "users": "Nhân viên xử lý đơn hàng dùng trang này hằng ngày.",
    "area": "Phần thay đổi là cách trang chia danh sách đơn thành từng trang và nút tải file.",
    "problem": "Trước đây mỗi trang chỉ hiện 10 đơn nên phải chuyển trang nhiều lần.",
    "terms": [
      { "term": "trang đơn hàng", "explain": "Màn hình liệt kê các đơn hàng." },
      { "term": "CSV", "explain": "Một loại file bảng đơn giản, mở được bằng bảng tính." }
    ]
  },
  "problem": {
    "what": "Mỗi trang đơn hàng chỉ hiện 10 đơn nên nhân viên phải chuyển trang nhiều lần.",
    "who": "Nhân viên xử lý đơn hàng.",
    "when": "Mỗi khi họ xem danh sách đơn hàng.",
    "cause": "Mã cũ đặt giới hạn 10 đơn cho mỗi trang.",
    "technical": "<p>Hằng số <code>pageSize</code> trong bộ lọc đơn bằng 10.</p>"
  },
  "fix": {
    "what": "Mỗi trang giờ hiện 50 đơn và nút sang trang chỉ hiện khi còn đơn.",
    "why": "Để nhân viên xem nhiều đơn hơn trong một lần mà không phải bấm nhiều lần.",
    "technical": "<p>Đổi <code>pageSize</code> thành 50; bỏ hàm xuất CSV.</p>"
  },
  "codeChanges": [
    {
      "path": "internal/orders/filter.go",
      "role": "Chọn và chia đơn hàng thành từng trang.",
      "user": "Mỗi trang dài hơn và lọc được theo ngày.",
      "what": "Đổi giới hạn trang từ 10 thành 50 đơn.",
      "why": "Để trang đơn hàng lấy 50 đơn mỗi lần."
    }
  ],
  "evidence": [
    {
      "kind": "log",
      "title": "Kết quả chạy test",
      "supports": "fix",
      "source": "chạy trên máy: go test ./internal/orders/...",
      "when": "2026-03-01 10:15 +07:00",
      "text": "ok internal/orders 0.12s"
    }
  ],
  "featureTree": [
    {
      "label": "trang đơn hàng",
      "children": [
        {
          "label": "phân trang",
          "children": [
            {
              "label": "số dòng mỗi trang",
              "changes": [{
                "kind": "modified",
                "old": "giới hạn 10",
                "new": "giới hạn 50 mỗi trang",
                "behavior": {
                  "cases": [{
                    "trigger": "Ai đó mở trang đơn hàng.",
                    "before": "Trang hiện 10 đơn mỗi trang.",
                    "after": "Trang hiện 50 đơn mỗi trang."
                  }]
                },
                "hunks": [{
                  "path": "internal/orders/filter.go",
                  "line": 42,
                  "diff": "- const pageSize = 10\n+ const pageSize = 50",
                  "explain": "Mỗi trang liệt kê 50 đơn thay vì 10."
                }]
              }]
            }
          ]
        },
        {
          "label": "bộ lọc",
          "children": [
            {
              "label": "lọc theo ngày",
              "changes": [{
                "kind": "added",
                "text": "lọc đơn hàng theo ngày",
                "behavior": {
                  "cases": [{
                    "trigger": "Ai đó chọn ngày lọc.",
                    "beforeState": "none",
                    "after": "Trang chỉ giữ đơn từ ngày đã chọn."
                  }]
                },
                "hunks": [{
                  "path": "internal/orders/filter.go",
                  "line": 58,
                  "diff": "+ if (from != null) keep(order)",
                  "explain": "Chỉ giữ đơn từ ngày đã chọn."
                }]
              }]
            }
          ]
        },
        {
          "label": "xuất file",
          "children": [
            {
              "label": "nút xuất CSV",
              "changes": [{
                "kind": "removed",
                "text": "nút xuất CSV cũ",
                "behavior": {
                  "cases": [{
                    "trigger": "Ai đó tìm nút xuất file.",
                    "before": "Trang có nút xuất CSV.",
                    "afterState": "none"
                  }]
                },
                "hunks": [{
                  "path": "internal/orders/export.go",
                  "line": 12,
                  "diff": "- button Export CSV",
                  "explain": "Bỏ nút xuất file cũ."
                }]
              }]
            }
          ]
        }
      ]
    }
  ],
  "plainTerms": "<p>Ai đó mở trang đơn hàng…</p><p>Họ thấy…</p>",
  "behavior": {
    "cases": [
      {
        "trigger": "Ai đó mở trang đơn hàng.",
        "before": "Trang hiện 10 đơn mỗi trang.",
        "after": "Trang hiện 50 đơn mỗi trang.",
        "evidence": [
          { "stage": "before", "note": "Mã gốc đặt giới hạn 10 đơn mỗi trang." },
          { "stage": "after", "path": "internal/orders/filter.go", "line": 42, "quote": "const pageSize = 50" }
        ]
      },
      {
        "trigger": "Đơn hàng cuối còn ít hơn một trang.",
        "kind": "edge",
        "before": "Trang cuối hiện tối đa 10 đơn.",
        "after": "Trang cuối hiện tối đa 50 đơn."
      }
    ]
  },
  "endToEndFlows": [
    {
      "title": "Xem một trang đơn hàng",
      "steps": [
        {
          "plain": "Người dùng mở trang đơn hàng.",
          "detail": "<p>Trang gọi <span class=\"ref\" tabindex=\"0\" data-path=\"internal/orders/filter.go\" data-line=\"42\" data-desc=\"Quyết định đơn hàng nào khớp bộ lọc.\">OrderFilter</span> để lấy một trang đơn.</p>",
          "terms": [
            { "term": "một trang đơn", "explain": "Một nhóm đơn hiện cùng lúc trên màn hình." }
          ],
          "change": "same"
        },
        {
          "plain": "Nếu máy chủ bận, trang chờ một lúc rồi thử lại.",
          "detail": "<p><span class=\"ref\" tabindex=\"0\" data-path=\"internal/orders/filter.go\" data-line=\"42\" data-desc=\"Quyết định đơn hàng nào khớp bộ lọc.\">OrderFilter</span> gọi lại tối đa 3 lần, chờ 300 ms trong bộ đệm, khi máy chủ trả về 503.</p>",
          "terms": [
            { "term": "503", "explain": "Mã máy chủ báo đang quá tải, chưa xử lý được yêu cầu." },
            { "term": "bộ đệm", "explain": "Khoảng chờ ngắn giữa hai lần thử." }
          ],
          "change": "modified",
          "trigger": "Khi máy chủ bận, trang chờ rồi thử lại.",
          "before": "Trước đây trang báo lỗi ngay khi máy chủ bận.",
          "branch": "retry"
        },
        {
          "plain": "Người dùng thấy danh sách đơn hiện ra.",
          "change": "same"
        }
      ],
      "untraced": ["Chưa lần theo phần vẽ từng dòng đơn trên giao diện."]
    }
  ],
  "components": [
    {
      "id": "filter",
      "name": "bộ lọc đơn",
      "what": "Chọn những đơn hàng khớp điều kiện người dùng chọn.",
      "receives": "Danh sách đơn hàng và điều kiện lọc.",
      "handsOn": "Chỉ những đơn hàng khớp điều kiện.",
      "talksTo": [],
      "external": false,
      "change": "modified",
      "before": "Trước đây bộ lọc giữ cả đơn chưa thanh toán.",
      "flowSteps": [{ "flow": 0, "step": 0 }, { "flow": 0, "step": 1 }],
      "graphNodes": [],
      "detail": "<p><span class=\"ref\" tabindex=\"0\" data-path=\"internal/orders/filter.go\" data-line=\"42\" data-desc=\"Quyết định đơn hàng nào khớp bộ lọc.\">OrderFilter</span> lọc từng đơn theo điều kiện.</p>",
      "terms": [
        { "term": "OrderFilter", "explain": "Phần quyết định đơn hàng nào khớp bộ lọc." }
      ],
      "untraced": ["Chưa lần theo phần vẽ từng dòng đơn trên giao diện."]
    }
  ],
  "lenses": {
    "creational": "<p><span class=\"ref\" tabindex=\"0\" data-path=\"internal/orders/filter.go\" data-line=\"42\" data-desc=\"Quyết định đơn hàng nào khớp bộ lọc.\">OrderFilter</span> được tạo…</p>",
    "structural": "<p>…</p>",
    "behavioral": "<p>…</p>"
  },
  "pseudocode": [
    { "title": "Lọc thành công", "code": "khi request đến:\n  nếu pageSize <= 50…" }
  ],
  "concepts": [
    { "term": "phân trang", "explain": "Chia một danh sách dài thành nhiều trang nhỏ để xem từng trang." }
  ],
  "testResults": {
    "command": "go test ./internal/orders/...",
    "environment": "go 1.22, linux",
    "scope": "package",
    "scopeNote": "Chạy toàn bộ test của package orders, không phải toàn repo.",
    "passed": 31, "total": 31, "skipped": 0, "failed": [],
    "earlier": [{
      "label": "Lần chạy đầu, trước khi sửa spec.",
      "passed": 29, "total": 31,
      "cause": "Test cũ còn giả định mỗi trang 10 dòng.",
      "failed": [{ "name": "TestPageSize/default", "message": "expected 10, got 50" }]
    }],
    "files": [{
      "path": "internal/orders/filter_test.go", "line": 12,
      "desc": "Test của bộ lọc đơn hàng.",
      "tests": [
        { "kind": "modified", "name": "TestPageSize/default", "line": 20, "behavior": "Trang đầu trả về 50 đơn thay vì 10." },
        { "kind": "added", "name": "TestFilterByDate", "behavior": "Chỉ giữ các đơn từ ngày đã chọn trở đi." }
      ]
    }]
  },
  "graph": { "labels": {}, "nodes": [], "edges": [], "flows": [] },
  "skipped": [{ "path": "go.sum", "why": "File khóa, công cụ tự sinh." }],
  "theme": "system",
  "extraHead": "",
  "files": [],
  "translations": {
    "en": {
      "title": "Order pagination goes up to 50",
      "oneLiner": "A person who opens the order page now sees 50 orders per page instead of 10.",
      "codeChanges": [{ "role": "Picks orders and splits them into pages.", "user": "Pages are longer.", "what": "The page limit goes from 10 to 50 orders.", "why": "So the order page takes 50 orders at a time." }]
    }
  }
}
```

The `translations` example is shortened. A real overlay repeats **every** text of
the manifest in the other language.

Fields:

- `template` — omit or `"reviewer"`.
- `name` — output file name; defaults to the manifest filename stem.
- `translations` — the second language tab: `{"en": {…}}` when `lang` is `"vi"`,
  `{"vi": {…}}` when `lang` is `"en"`. Same shape as the manifest, text only
  (`title`, `oneLiner`, prose fields, `label`, `explain`, `technical`, lens and
  detail HTML, graph edge labels and `desc`, `concepts`, `terms`). Lists merge by
  position; `{}` skips an entry. Paths, lines, diffs, ids, kinds, states, and
  `edits[].before`/`after` are not translated. `render` names every untranslated
  text and every overlay entry that matches nothing. Without `translations` the
  page has one language and no tabs. Keep the two languages equal when you
  change one after a comment: a comment on the second tab has `Field:
  translations.<lang>.<field>`.
- `lang` — `"vi"` (default) or `"en"`; drives section labels, the lens
  headings (Khởi tạo/Cấu trúc/Hành vi vs Creational/Structural/Behavioral),
  the concept popover label, the diagram legend, and the comment copy.
- `target` — the version of the code that the page explains. **Write it for every
  commit, branch, and pull request.** For uncommitted changes, write only `base`
  with the id of the current commit. For `map`, write `head` when the user names a
  version. `render` accepts a manifest without it and then reads the files on disk.
  - `head` — the commit id to explain. All files on the page come from it.
  - `base` — the commit id where the change starts. `render` uses the point where
    the two lines of history split. Without `base`, the page explains the one
    commit `head`.
  - `ref` — optional. The branch that `head` came from. `render` warns when that
    branch has moved on. Leave it out for one commit: later commits do not change
    that page. A `ref` written as `PR #12` or `MR !12` is treated as a request
    number too.
  - `pr` / `mr` — optional request number (integer or `#12` / `!12`). Use `pr`
    for GitHub and `mr` for GitLab; the page links the PR/MR page when the remote
    is known.
  Write commit ids, not branch names: a branch moves, and the next render would
  explain other code. A target that git cannot find stops `render` with exit code 2.
  At the top of the page the target note links the explained PR/MR, branch and
  compare view, and base/head commits on the repository's own remote for GitHub
  or GitLab (including self-hosted hosts). Credentials are stripped from the
  remote URL. Only what exists on the remote gets a link: an unpushed commit or
  local-only branch says so instead of a dead link, uncommitted changes show the
  base commit, an unknown host shows text without a link, and no remote says so.
- `skipped` — `change` only. `[{path, why}]`: changed files that the page does not
  explain. The page shows the list. With a `target`, main source files cannot be
  skipped: name file or ranges that fall in one of the exclusion classes below
  in `skipped` with the true reason, or leave them out — the coverage section
  lists every excluded file with its reason anyway. `render` warns when a
  `skipped` path is main source. Explain a main source file in `featureTree`
  instead. In the case `review`, use `review.read`.
- `case` — `change` (default when omitted), `review`, `fault`, `map`, or `wording`.
  An unknown `case` makes `render` exit 2 and write no HTML. The page shows
  only the sections of that row.

  | case | sections |
  | --- | --- |
  | `change` | `background`, `problem`, `fix`, `codeChanges`, `evidence`, `plainTerms`, `behavior`, `endToEndFlows`, `components`, `featureTree`, `coverage` (generated), `lenses.creational`, `lenses.structural`, `lenses.behavioral`, `graph`, `flows`, `skipped`, `plan`, `testResults` |
  | `review` | `background`, `problem`, `fix`, `evidence`, `plainTerms`, `review`, `testResults` |
  | `fault` | `background`, `problem`, `fix`, `evidence`, `plainTerms`, `lenses.structural`, `lenses.behavioral`, `graph`, `flows`, `testResults` |
  | `map` | `background`, `problem`, `fix`, `evidence`, `plainTerms`, `lenses.structural`, `graph`, `flows` |
  | `wording` | `background`, `problem`, `fix`, `evidence`, `plainTerms`, `edits` |

  `fault` warns when `lenses.behavioral` is empty. `map` warns when
  `lenses.structural` is empty. `wording` warns when `edits` is missing, and
  when `lenses.creational` is filled. A filled field that the case does not
  list is a warning. The page omits that field. Every section in this table is
  an HTML section. The page puts `background` first, then `problem`, `fix`,
  and `codeChanges`, then `evidence`, then `plainTerms`, then `behavior`,
  `endToEndFlows`, and
  `components` before the code-reader heading; `featureTree`,
  the coverage list, the lenses, `graph`, and `flows` go under the heading
  "Phần cho người đọc code" ("For readers of code"). Chat never repeats them.
- `title`, `oneLiner` — required. `oneLiner` is item 1 of the chat reply:
  who does what, then what the user sees. Keep it plain: no function or file
  names, no status codes, no unseen numbers. `graph` — required for `change`,
  `fault`, and `map`. `review` and `wording` do not use `graph`.
- `edits` — `wording` only. A list of `{before, after, rule}`. `before` is the
  old words. `after` is the new words. `rule` is the rule that pair follows.
- `featureTree` — a nested tree, not a list grouped by added/modified/removed.
  It shows in the HTML under "Phần cho người đọc code". Split until each leaf
  is the smallest thing a person can point at. The visible change becomes
  `changes` on that node, not an extra child. Each node is
  `{label, children, changes}`. `changes` entries are
  `{kind:"added", text, behavior, hunks}`, `{kind:"modified", old, new,
  behavior, hunks}`, or `{kind:"removed", text, behavior, hunks}`. Features
  only — what the user sees and does. Every change needs `behavior` with the
  triggered behaviour before and after (or `beforeState`/`afterState` none for
  a new/removed feature); the page shows that pair side by side inside the
  feature's floating dialog, and `render` warns when a change has no behaviour.
  **No identifiers or hidden values of any kind**: a config flag becomes its
  user-visible effect (`theo cờ cấu hình dịch vụ preview: tắt thì chụp ngay trên máy`),
  never `previewService`; a file is "ảnh preview", never `preview-utils.ts`;
  a status code, retry count, buffer time, or measurement the user cannot see
  never appears in `label`, `text`, `old`, `new`, or `explain`. A number is
  allowed only when the screen shows it, or when the user waits and the screen
  shows a message with that wait. Text is plain (the renderer escapes it) —
  `render` warns when an item looks like code (camelCase, snake_case,
  `SCREAMING_SNAKE`, `file.ext`, `a/b/c`, `foo()`, `data-*`) or like a status
  code, internal count, or internal duration, when the tree is flat or still
  grouped by change type, or when a leaf has no `changes`.
  `hunks` is `[{path, line, diff, explain, technical?}]`. `path` is repo-relative.
  `line` is the line in the file after the change, when the hunk still has
  one. `diff` is the unified-diff body (` `, `+`, `-` lines) for that
  behavior. `explain` is plain text. Put each hunk on the smallest feature
  it implements, so a parent dialog is the union and does not repeat the
  same lines. `render` warns when a change has no hunks, and when a hunk
  has no `explain`. Path and diff are code; they are not feature prose, so
  they do not count as identifier leaks. `explain` is feature prose, so it
  does. The dialog keeps the real path and diff, and `explain` gives what they
  mean in plain words; any project term or abbreviation in `explain` must be
  explained at first use or in `background.terms`.
  **Coverage is enforced for every `change` page with a `target`.** Every real
  changed hunk of a main source file must be quoted in full in one hunk with a
  plain explanation. A partial quote is uncovered. Added, deleted, and renamed
  files count; a pure rename or an empty file needs a hunk with its new path,
  a non-empty `diff` note, and a plain `explain`. Configuration counts as main
  source. Only these eight exclusion classes may stay out of coverage: `test`
  (test directories and test file names), `formal` (`formal/`, `proofs/`, and
  specification or proof files such as `.tla` or `.lean`),
  `generated` (generated path or header), `lockfile` (lock files), `vendored`
  (vendored third-party directories), `build` (build output paths and
  minified files), `snapshot` (test snapshots), and `binary` (binary
  extensions or NUL bytes). The page lists every excluded changed file with
  its reason under "File thay đổi và độ phủ" / "Changed files and coverage".
  A catch-all feature item such as "Other changes", "Misc", or "Các thay đổi
  khác" cannot satisfy coverage. When any real hunk is uncovered, `render`
  prints `coverage: <path>:<line range> is not covered by any feature change`
  and exits with code 2 before writing HTML.
- `background` — required for every reviewer explanation with a `target`
  (missing exits code 2), and shown at the very top of the page before plain
  terms. It gives a newcomer a short footing: `{product, users, area, problem,
  terms}`. `product` says in everyday words what the product is; `users` says
  who uses it; `area` says which part this change is about; `problem` says what
  was wrong or missing before; `terms` is `[{term, explain}]` (at least one)
  with each term in everyday words. Take the facts from the project README,
  docs, and code — never guess. Never use a project term, code name, abbreviation
  (such as `CSV`, `API`, `PR`), or component nickname before it is explained in
  place: first use in a plain sentence needs the everyday explanation, or the
  term must be listed in `background.terms`. `render` warns on missing fields,
  too few terms, identifier leaks, and an unexplained uppercase abbreviation
  (`reader: "CSV" in oneLiner is not explained ...`). The same rule applies to
  technical layers and hunk explanations: real names stay in `.ref` spans,
  graph nodes, and hunks, and each real name carries plain words — `.ref`
  `data-desc`, node `desc`, `terms`, and the hunk `explain`.
- `problem` — required for every reviewer explanation with a `target`
  (missing exits code 2), shown right after `background`. It is
  `{what, who, when, cause?, causeState?, technical}` (`technical`: HTML fragment
  for code readers, shown in a tab next to the plain fields; `render` warns when missing):
  what was wrong or missing, who saw
  it, when they saw it, and why it happened. Take the cause from the code,
  commit message, or issue; when it cannot be established, set
  `causeState: "unknown"` and leave `cause` out — the page says the cause cannot
  be established. Do not invent a cause. `what`, `who`, `when`, and `cause` are
  plain fields: no identifiers, status codes, or hidden measurements; `render`
  warns on leaks and missing fields, and when `causeState` is `known` with no
  `cause`.
- `fix` — required for every reviewer explanation with a `target` (missing exits
  code 2), shown right after the problem. It is `{what, why, technical}`: what
  was done and why this way, both plain fields under the same rule, plus the
  `technical` HTML fragment for code readers.
- `codeChanges` — required for every `change` explanation with a `target`
  (missing exits code 2), shown after the fix and before the plain terms. It is
  a list of `{path, role, user, what, why}`, one entry for every main source file
  in the coverage list (no tests, no formal specifications). Missing a main
  source file exits code 2. `role` says what the file is for; `user` is the plain
  user view; `what` and `why` are the technical view and may name code. The page
  groups the files under the `featureTree` labels of their hunks and opens each
  file in a floating dialog with its real diffs, each under the hunk's `explain`
  and optional `technical` string.
- `evidence` — shown after the code changes and before the plain terms on every
  reviewer page. With a `target`, a missing field warns; use `evidence: []` when
  none was found and the page states that. Each item is
  `{kind, title, supports, source, when, stage?, url?, file?, text?, alt?}`:
  `kind` is `screenshot`, `video`, `log`, `console`, or `file`; `title` labels
  it; `supports` is `problem`, `fix`, `endToEndFlows[i].steps[j]`, or
  `hunk:path:line` and links to that place (an unknown target warns); `source`
  says where it came from and `when` says when (missing warns); `stage` is
  `before` or `after` when known. Use a public `url` when one exists, otherwise
  a local `file` (copied into `.ns-explain/artifacts/<name>/` and linked by
  relative path) or inline `text`. Gather real attachments, CI runs, logs,
  commit links, files, or what the agent honestly produced by running the
  thing; never fabricate or stage evidence. Text is cleaned of secrets,
  tokens, cookies, credential URLs, emails, phones, and home-directory names;
  credential or token URLs, environment/login files, uncheckable binary files,
  and files over the caps (5 MB each, 20 MB total, 20,000 characters inline)
  are left out with a visible reason. Never upload anything.
- `behavior` — `change` only. Required for the whole change, and required as
  `behavior` on every `featureTree` change and as the before/after pair of every
  touched `endToEndFlows` step. With a `target`, a missing top-level `behavior`
  stops `render` with exit code 2. The HTML shows one side-by-side card per case:
  the same `trigger` above two columns, `before` on the left and `after` on the
  right, plus evidence where you have it. Shape:
  `{cases:[{trigger, kind?, beforeState?, afterState?, before?, after?,
  evidence?, untraced?}], untraced?}` (a single case object or list of cases is
  also accepted). `trigger` is the shared condition in plain words. `kind` is
  `main` (default), `error`, `edge`, `wait`, or `retry`; include error and edge
  cases where they apply. `beforeState` and `afterState` are `present`
  (default when the text is present), `none` (new feature: there was no
  behaviour before; removed feature: it is gone now), or `unknown` (the old
  behaviour could not be established from the base code — say why). `before`
  and `after` are plain sentences under the same rule as the chat reply; when
  a state is `none` or `unknown` the page writes the localized default if the
  sentence is left out. Take `before` from the base code or a real run, never
  from guessing. `evidence` is a list of
  `{stage:"before"|"after", path?, line?, quote?, note?}`: `path`/`line` open
  the embedded file, `quote` is checked against the base version for `before`
  and the explained version for `after`, and a `before` path needs `target`
  (otherwise `render` warns; use a note without path when there is no base
  file). Evidence may keep code names and values; the plain fields stay plain.
  `render` warns on missing triggers/text, invalid states, and evidence quotes
  or lines that do not match the source. The section sits after `plainTerms`
  and before `endToEndFlows`.
- `plainTerms`, `lenses.*` — **HTML fragments**. `plainTerms` is item 4 of the
  chat reply: two or three short sentences that retell the story in everyday
  words. It stays features-only like the feature tree — no `.ref` spans, no
  function or file names, no status codes, and no measurement the user cannot
  see; the same number rule applies. Technical naming (components with `.ref`
  spans), status codes, retry counts, buffer times, and internal measurements
  belong to `endToEndFlows` technical detail, `components` technical detail,
  the lenses, and the graph. `render` warns on identifier, status-code, and
  hidden-measurement leaks in both fields and in behavior/component plain
  fields.
- `endToEndFlows` — `change` only. HTML only; never paste it into chat. The
  section sits between `plainTerms` and the code-reader heading. Write one
  entry per flow the change touches. Walk the whole journey from the user's
  first action to what they finally see, not only the changed part: keep the
  unchanged steps too, mark which steps the change touched, and say what was
  different before. Read callers and callees for every step; facts come from
  the code under the `.ref` contract. If you did not trace a caller, callee, or
  branch, say so in `untraced` instead of guessing. Each flow is
  `{title, steps, untraced?}`:
  - `title` — plain name of the journey.
  - `steps` — ordered list; include the important branches (error, waiting,
    retry), not only the happy path. Each step is
    `{plain, detail?, terms?, change?, trigger?, beforeState?, before?,
    after?, afterState?, evidence?, branch?, untraced?}`:
    - `plain` — required. One plain sentence first: who does what, then what
      happens next; for a touched step it is also the `after` behaviour sentence
      in the side-by-side pair. It follows the plain-text rule: no function or
      file names, no status codes, and no measurement the user cannot see. Write
      a number only when it appears on the screen, or when the user waits and
      the screen shows a message with that wait. `render` warns on leaks here
      and in `trigger`, `before`, `after`, and `untraced`.
    - `detail` — optional HTML fragment with the technical detail right for
      this step: which part of the program runs, the function or data it passes
      to the next part, and what can go wrong. Every named component is a
      `.ref` span. Status codes, retry counts, buffer times, and internal
      measurements live here, never in `plain`. The page shows it inside an
      expandable "Chi tiết kỹ thuật" / "Technical detail" box, visually
      secondary to the plain sentence.
    - `terms` — required when `detail` is present: `[{term, explain}]`. Explain
      each technical term in place in everyday words inside the technical
      detail box. `render` warns when `detail` has no terms, or a term lacks
      `term` or `explain`.
    - `change` — `same` (default), `added`, `modified`, or `removed`. A step
      that is not `same` gets a "Thay đổi" / "Changed" marker, a coloured card,
      and a side-by-side before/after pair. `trigger` is the plain condition
      that leads to the step in both versions; required on a touched step
      (`render` warns when missing). `before` is the plain sentence of what
      happened before under that trigger; `beforeState`/`afterState` are
      `present`, `none`, or `unknown`; for `added` steps the before state
      defaults to `none` (there was no behaviour before), for `removed` steps
      the after state defaults to `none` (it is gone now), and `unknown` says
      the old behaviour could not be established. `after` defaults to `plain`
      when the after state is present. `evidence` follows the same
      `{stage, path?, line?, quote?, note?}` shape as whole-change behaviour.
    - `branch` — `main` (default), `error`, `wait`, or `retry`. Error, waiting,
      and retry branches get a visible tag; use them for the important paths,
      not only the happy path.
  - `untraced` — optional sentence or list of sentences: what you did not trace
    (for example a caller, callee, or branch you could not follow). The page
    shows it under the flow; say it instead of guessing. The plain rule
    applies to these notes.
- `components` — `change` only. HTML only; never paste it into chat. The
  section sits after the end-to-end flow and before the code-reader heading.
  Each entry is `{id, name, what, receives, handsOn, talksTo, external?,
  change?, before?, flowSteps?, graphNodes?, detail, terms, untraced?}`. Write
  one entry per system part the journey touches, unchanged parts and external
  parts included. `id` is a unique stable string. `name`, `what`, `receives`,
  `handsOn`, and `before` are plain text with the same rule as the chat reply:
  no function or file names, no status codes, and no measurement the user
  cannot see. `what` is one plain sentence of what the component is and what
  job it does; `receives` says what comes in; `handsOn` says what passes out.
  `talksTo` lists other component ids or `[]`, and the page links each one.
  `external: true` marks a part outside this system (a payment service, an
  email provider, another team's service); the page shows an "External" tag.
  `detail` is an HTML fragment with the real names, files, and main functions
  under the `.ref` contract; do not put code names in plain fields. `terms` is
  required beside `detail`: `[{term, explain}]` in everyday words. `change` is
  `same` (default), `added`, `modified`, or `removed`; a touched component
  needs a plain `before` sentence. `flowSteps` lists zero-based `{flow, step}`
  links to where the component appears; the page links both ways. `graphNodes`
  lists diagram node ids the page links to and highlights on click. List at
  least one flow step or node. `untraced` is an optional sentence or list of
  sentences of what you did not trace about this component. `render` warns on
  missing fields, unknown ids, duplicate ids, out-of-range links, and
  identifier leaks in plain fields.
- `pseudocode` — HTML only; never paste it into chat. One entry per flow the
  change touches; `code` is plain text rendered into a `<pre>`, comments in the
  document language, real condition values and names verbatim. It ships under
  "Phần cho người đọc code" together with the graph.
- `concepts` — words the user asked about. See "Concepts the user asked about" in the shared rules.
- `theme` — omit or `"system"` to follow `prefers-color-scheme`; set
  `light` or `dark` only when the user asked
  for a fixed look or the project's design dictates one.
- `extraHead` — optional raw HTML appended to `<head>`: the project's font
  links, CSS variables, or design tokens when the subject project has its own
  design system (design-direction order: user request → subject project's own
  system → the template's HeroUI look, which needs nothing).
- `plan` — optional. Repo-relative path to a planner manifest (for example
  `.ns-explain/order-page-size-plan.json`) that this change implements. In the
  `change` case, `render` shows which plan steps this change covers. Leave it
  out when no plan exists.
- `files` — extra repo-relative paths to embed in the file store. Paths already
  referenced by `.ref` spans or graph nodes are embedded automatically; list
  only what nothing references.
- `testResults` — optional; adds a **last** `<section>` titled "Kết quả test" /
  "Test results" after Flows. Include it only when the explained change added
  or edited tests; when absent, no section is rendered. Every number must come
  from a run that actually happened in this session.
  - Ran: `command` (verbatim), `environment` (optional), `scope` — `full` (whole
    repo/suite), `package` (the package or project holding the change), or
    `related` (only specific spec files) — plus `scopeNote`, a plain sentence
    on what the run covered. Then `passed`, `total`, optional `skipped`, and
    `failed: [{name, message}]` (empty list = none failed). The headline is the
    final run; an earlier failing run that a fix turned green goes in
    `earlier: [{label, passed, total, failed, cause}]` as history.
  - Not run: `{"notRun": "reason", "files": […]}` shows "Chưa chạy test" and the
    reason instead of numbers.
  - Changes: `files: [{path, line?, desc?, tests}]`, grouped by spec file
    (repo-relative `path`, rendered as a `.ref` that opens the file view at
    `line`). Each test is `{kind: "added"|"modified", name, line?, behavior}`:
    `name` is verbatim, `behavior` is one plain sentence of what the test checks
    (not a restatement of the name). A test with its own `line` is also a `.ref`.
    Spec files are embedded automatically.

## `review` — find what can go wrong

Use this case when the user asks for a review, not only for an explanation.

```json
"review": {
  "read": { "full": ["src/orders/export.ts"], "partly": [], "notRead": ["test/orders/"] },
  "claims": [
    { "claim": "Only the owner can export an order.", "holds": "no",
      "proof": "The new download route has no owner check.", "path": "src/orders/routes.ts", "line": 31 }
  ],
  "findings": [
    { "title": "Anyone with a link can download an order", "severity": "high", "status": "proven",
      "path": "src/orders/routes.ts", "line": 31,
      "scenario": "A signed-out visitor opens /download/42 and gets the file.",
      "evidence": "Followed the route to the file reader. No step reads the session.",
      "fix": "Call the same owner check as the order page." }
  ],
  "beforeMerge": ["Merge the change that adds the owner check first."]
}
```

- `read` — be exact. Make no claim about a file in `notRead`.
- `claims` — each promise of the description, compared with the diff. `holds` is
  `yes`, `no`, or `unproven`.
- `findings` — worst first. `status` is `proven` only when you followed the
  current code from the input to the wrong result. Otherwise it is `suspected`.
  `scenario` names a real input and the wrong result. An empty list is a valid
  answer.
  `evidence` says what you ran or followed, and what you saw. For `suspected`, also
  say what is still not known and what would settle it. Remove a finding only when
  you have evidence against it. When you are not sure, keep it as `suspected`.
- `beforeMerge` — merge order, deploy order, settings, and data work. Start each
  line with its kind: a fault to fix, a check to do (with the result to expect), or
  a choice for the owner.

Do these five checks. Say in chat which ones you could not do:

1. **Combined result.** Compare with the newest base and with other open or just
   merged changes. Look for a list, a table, a limit, or a test that one change
   closes and another extends.
2. **Same fault elsewhere.** Search for the same pattern in the rest of the code.
   Name each place that this change leaves as it was.
3. **Weaker protection.** When the change adds a route, a pass, or an exception,
   ask who can now do what they could not do before.
4. **True premise.** Check that the fault can happen in the current code. A test
   double must behave like the real part in the point that the test proves.
5. **Proof.** For each important claim, name the test that fails without the
   change. Mark a result that you only read in the description as "reported".

## Who is affected

For `change`, write this at the end of `lenses.behavioral`. For `review`, write it
in `plainTerms`.

- Name the callers and the users that are not in the diff but see a difference.
  Say what they got before and what they get now.
- Do this also when the change is intended. Example: a command loses an option, so
  a script that still passes that option now fails.
- If you find no caller, say where you searched. A search that finds nothing does
  not prove that nobody uses the code.
- If nobody outside the diff sees a difference, leave this out.

## Fit the page to the change

- Small change (about 30 changed code lines or fewer, one behavior): write the
  four chat items in short sentences, then in the HTML write one end-to-end
  flow with a few steps and its important branch, one feature-tree branch, a
  short plain-terms paragraph, and a graph of two or three nodes. Write only
  the lens that has something to say.
- Do not write a lens to fill the page. If nothing is built or discarded, leave
  `lenses.creational` empty.
- Change with no screen (a back-end service, a build file, a test): the leaves
  of the feature tree are what an operator, a caller, or a test can observe.
  Example: "the server answers 'try again' while the user service is down".
- The same edit in many modules: explain it once. Then list the modules and
  name each one that differs.

## Newcomer check (required for every explanation)

Do not skip this check and do not replace it with "write simply". After
`render`, start a fresh reader subagent with **only the exported HTML file** —
no repository, no manifest, no chat history, and no other file. Ask it to
answer in its own words:

1. What is this product, and who uses it?
2. What was wrong or missing before?
3. What changed?
4. What does the user see now?
5. List every project or code word, abbreviation, or name you could not
   understand.

Pass only when the reader answers all four questions correctly from the HTML
alone and lists no unexplained term. If it cannot, guesses, or lists a term,
fix the manifest — `background` fields/terms, `problem`, `fix`,
`codeChanges`, `evidence`, `plainTerms`, `behavior`, technical detail
`terms`/`.ref` descriptions, or hunk `explain` — and render again; repeat until
the fresh reader passes. The four-item chat reply stays
unchanged; this check adds no chat item.

## Content rules

- The chat reply and the HTML come from one reading of the diff. `oneLiner` and
  `plainTerms` carry the plain chat content; the end-to-end flow, feature tree,
  lenses, pseudocode flows, and graph are written for the HTML only, from the
  same reading of the diff and its callers and callees. Do not read the diff a
  second time to re-derive them.
- One concept per section. The chat reply, end-to-end flow plain fields
  (`title`, `plain`, `before`, `untraced`), feature tree, plain terms,
  `problem` fields, and `fix` fields name no function names, no files, no
  paths, no status codes, and no measurement the user cannot see. Write a number only when it is on the screen, or when
  the user waits and the screen shows a message with that wait. Technical
  naming (components with `.ref` spans), status codes, retry counts, buffer
  times, and internal measurements live only in the end-to-end flow technical
  detail and terms, the component technical detail and terms, the lenses, and
  the graph.
- Every change explanation carries before/after behaviour: whole-change
  `behavior`, each feature change's `behavior`, and a before/after pair for
  each touched flow step. The before side comes from the base code or a real
  run; a new feature says there was no behaviour before and an unknown old
  behaviour says so instead of guessing. Evidence quotes and lines are checked
  against the base/current source.
- A change's `hunks` carry the path, the diff, and a plain `explain` of what
  that diff does. Path and diff are the code shown in the dialog under the
  code-reader heading. `explain` is feature prose, so it names no files, no
  identifiers, no status codes, and no hidden measurement. Every real changed
  hunk of a main source file has such a hunk; uncovered hunks stop `render`
  with exit code 2 and a line naming the file and line range. A catch-all
  feature item never counts.
- Evidence is gathered from what exists or honestly produced, never fabricated
  or staged. Each item is tied to `problem`, `fix`, a flow step, or a hunk,
  labelled with its source and when, marked before/after where known, and
  cleaned or left out under the caps. Public links are used when present;
  local files are copied beside the HTML with relative paths. Nothing is
  uploaded, and no evidence is stated when the list is empty.
- Every flow the change touches ships as a `pseudocode` entry in the HTML; this
  flow list never appears in chat. The behavioral outcomes live in `graph.flows`.
- The end-to-end flow section uses facts from reading callers and callees. Mark
  every touched step, state what changed from before, and record anything you
  did not trace in `untraced`; do not guess.
