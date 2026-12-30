// Tests for the explained version (`target`) and for the checks of places and diffs. Each render runs the
// real CLI in a scratch git repository. Run with `bun test`.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { checkHunk, checkPlace, holdsQuote, namesIn, placeProblem } from "./core/locate.ts";
import { parseLines, workingTree } from "./core/target.ts";
import type { CodeVersion } from "./core/target.ts";

const CLI = join(import.meta.dir, "ns-explain.ts");
const collectHunkPaths = (raw: unknown): string[] => {
  const out: string[] = [];
  const walk = (value: unknown) => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (!value || typeof value !== "object") return;
    const rec = value as Record<string, unknown>;
    if (Array.isArray(rec.hunks))
      for (const h of rec.hunks) {
        const p = (h as { path?: unknown } | null)?.path;
        if (typeof p === "string" && p && !out.includes(p)) out.push(p);
      }
    for (const v of Object.values(rec)) if (v && typeof v === "object") walk(v);
  };
  walk(raw);
  return out;
};

let work = "";
let n = 0;

beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), "nsx-target-"));
});
afterAll(() => {
  rmSync(work, { recursive: true, force: true });
});

function repo() {
  const dir = join(work, `repo-${++n}`);
  mkdirSync(dir);
  const git = (...args: string[]) => {
    const run = Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: dir });
    if (run.exitCode !== 0) throw new Error(`git ${args[0]}: ${run.stderr.toString()}`);
    return run.stdout.toString().trim();
  };
  git("init", "-q", "-b", "main");
  const write = (files: Record<string, string>) => {
    for (const [path, body] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), body);
    }
  };
  const commit = (files: Record<string, string>, removed: string[] = []) => {
    write(files);
    for (const path of removed) rmSync(join(dir, path));
    git("add", "-A");
    git("commit", "-qm", "c");
    return git("rev-parse", "HEAD");
  };
  const render = (manifest: Record<string, unknown>, cwd = ".") => {
    const from = join(dir, cwd);
    mkdirSync(join(from, ".ns-explain"), { recursive: true });
    const body = { title: "T", oneLiner: "One.", lang: "en", graph: { nodes: [], edges: [], flows: [] }, ...manifest };
    if (body.target && (body.case == null || body.case === "change") && !("behavior" in manifest))
      body.behavior = { cases: [{ trigger: "When the page opens.", before: "The old result shows.", after: "The new result shows." }] };
    if (body.target && !("background" in manifest))
      body.background = { product: "The orders page is an internal tool.", users: "Staff who handle orders use it.", area: "The page size and the list of orders.", problem: "The list did not show the right number of rows.", terms: [{ term: "orders page", explain: "The screen that lists orders." }] };
    if (body.target && !("problem" in manifest)) body.problem = { what: "The old result was wrong.", who: "The people who use the page.", when: "When they open the page.", cause: "The old code chose the old result.", technical: "<p>The code reads the new value.</p>" };
    if (body.target && !("fix" in manifest)) body.fix = { what: "The new result is shown.", why: "This fixes the problem on the page.", technical: "<p>The code reads the new value.</p>" };
if (body.target && !("evidence" in manifest)) body.evidence = [];
    if (body.target && body.featureTree && (body.case == null || body.case === "change") && !("codeChanges" in manifest)) {
      body.codeChanges = collectHunkPaths(body.featureTree).map((path) => ({ path, role: "Holds the value.", user: "The page shows the new value.", what: `Changed ${path}.`, why: "To fix the problem." }));
    }
    writeFileSync(join(from, ".ns-explain", "r.json"), JSON.stringify(body));
    const run = Bun.spawnSync(["bun", CLI, "render", ".ns-explain/r.json"], { cwd: from, stdout: "pipe", stderr: "pipe" });
    const err = run.stderr.toString();
    const warnings = err.split("\n").filter((l) => l.startsWith("warning: ")).map((l) => l.slice(9))
      .filter((w) => !w.startsWith("translations."));
    const html = run.exitCode === 0 ? readFileSync(join(from, ".ns-explain", "r.html"), "utf8") : "";
    const store = html ? JSON.parse(html.match(/<script id="file-store" type="application\/json">([\s\S]*?)<\/script>/)?.[1] ?? "{}") as Record<string, string> : {};
    return { exitCode: run.exitCode, err, warnings, html, store };
  };
  return { git, write, commit, render };
}

const ref = (path: string, line: number, label: string) =>
  `<span class="ref" tabindex="0" data-path="${path}" data-line="${line}" data-desc="d">${label}</span>`;
const hunk = (path: string, diff: string, line?: number) => [{
  label: "orders page",
  children: [{ label: "rows", changes: [{ kind: "modified", old: "ten", new: "fifty", behavior: { cases: [{ trigger: "When the rows are shown.", before: "The old count applies.", after: "The new count applies." }] }, hunks: [{ path, line, diff, explain: "More rows." }] }] }],
}];
const treeWith = (hunks: { path: string; diff: string; explain?: string }[]) => [{
  label: "orders page",
  children: [{
    label: "rows",
    changes: [{
      kind: "modified", old: "ten", new: "fifty",
      behavior: { cases: [{ trigger: "When the rows are shown.", before: "The old count applies.", after: "The new count applies." }] },
      hunks: hunks.map((h) => ({ ...h, explain: h.explain ?? "More rows." })),
    }],
  }],
}];
const twoBranchTree = () => treeWith([
  { path: "a.ts", diff: "- export const LIMIT = 10;\n+ export const LIMIT = 50;", explain: "More rows." },
  { path: "gone.ts", diff: "- export const old = 1;", explain: "The old file is gone." },
]);
const text = (r: { warnings: string[] }) => r.warnings.join("\n");

describe("the page shows the explained version", () => {
  /** `main` is checked out with LIMIT = 10. `feature` has LIMIT = 50. */
  function twoBranches() {
    const r = repo();
    const base = r.commit({ "a.ts": "export const LIMIT = 10;\n", "gone.ts": "export const old = 1;\n" });
    r.git("switch", "-qc", "feature");
    const head = r.commit({ "a.ts": "export const LIMIT = 50;\n" }, ["gone.ts"]);
    r.git("switch", "-q", "main");
    return { ...r, base, head };
  }

  test("should embed the file of a branch that is not checked out", () => {
    const r = twoBranches();
    const page = r.render({
      target: { base: r.base, head: r.head, ref: "feature" },
      oneLiner: `${ref("a.ts", 1, "LIMIT")} is 50.`,
      featureTree: twoBranchTree(),
    });
    expect(page.warnings).toEqual([]);
    expect(page.store["a.ts"]).toBe("export const LIMIT = 50;\n");
    expect(page.html).toContain(`Explains the code at commit <code class="font-mono">${r.head.slice(0, 10)}</code> (feature)`);
    expect(page.html).toContain('data-kind="main"');
  });

  test("should still render an old manifest from the working tree", () => {
    const page = twoBranches().render({ oneLiner: `${ref("a.ts", 1, "LIMIT")} is 10.` });
    expect(page.warnings).toEqual([]);
    expect(page.store["a.ts"]).toBe("export const LIMIT = 10;\n");
    expect(page.html).not.toContain('data-nsx-field="target"');
  });

  test("should embed the last text of a deleted file", () => {
    const r = twoBranches();
    const page = r.render({
      target: { base: r.base, head: r.head },
      oneLiner: `${ref("gone.ts", 1, "old")} and ${ref("a.ts", 1, "LIMIT")}.`,
      featureTree: twoBranchTree(),
    });
    expect(page.warnings).toEqual([]);
    expect(page.store["gone.ts"]).toBe("export const old = 1;\n");
  });

  test("should report a file that is on disk but not in the explained commit", () => {
    const r = twoBranches();
    r.write({ "later.ts": "x" });
    const page = r.render({ target: { base: r.base, head: r.head }, files: ["later.ts"], featureTree: twoBranchTree() });
    expect(page.err).toContain("missing file (referenced but unreadable): later.ts");
    expect(page.store).toEqual({});
  });

  test("should compare with the point where the branch started", () => {
    const r = twoBranches();
    const main = r.commit({ "other.ts": "x\n" });
    const page = r.render({ target: { base: main, head: r.head }, files: ["a.ts", "gone.ts"], featureTree: twoBranchTree() });
    expect(page.warnings).toEqual([]);
  });

  test("should explain one commit when base is left out, also the first commit", () => {
    const r = twoBranches();
    const modified = treeWith([
      { path: "a.ts", diff: "- export const LIMIT = 10;\n+ export const LIMIT = 50;" },
      { path: "gone.ts", diff: "- export const old = 1;" },
    ]);
    const first = treeWith([
      { path: "a.ts", diff: "+ export const LIMIT = 10;" },
      { path: "gone.ts", diff: "+ export const old = 1;" },
    ]);
    expect(r.render({ target: { head: r.head }, featureTree: modified }).warnings).toEqual([]);
    expect(r.render({ target: { head: r.base }, featureTree: first }).warnings).toEqual([]);
  });

  test("should read paths from a folder below the repository root", () => {
    const r = repo();
    const base = r.commit({ "app/a.ts": "old\n", "lib/b.ts": "old\n" });
    const head = r.commit({ "app/a.ts": "new\n", "lib/b.ts": "new\n" });
    const tree = treeWith([
      { path: "a.ts", diff: "-old\n+new" },
      { path: "../lib/b.ts", diff: "-old\n+new" },
    ]);
    const page = r.render({ target: { base, head }, featureTree: tree }, "app");
    expect(page.warnings).toEqual([]);
    expect(page.html).toContain("../lib/b.ts");
    expect(r.render({ target: { base, head }, files: ["a.ts", "../lib/b.ts"], featureTree: tree }, "app").store).toEqual({ "a.ts": "new\n", "../lib/b.ts": "new\n" });
  });

  test("should explain uncommitted work with a base only, new files included", () => {
    const r = repo();
    const base = r.commit({ "a.ts": "old\n" });
    r.write({ "a.ts": "new\n", "[id].ts": "fresh\n" });
    const page = r.render({
      target: { base },
      featureTree: treeWith([
        { path: "[id].ts", diff: "+fresh\n+invented" },
        { path: "a.ts", diff: "-old\n+new" },
      ]),
    });
    expect(page.warnings).toEqual([
      'featureTree: featureTree[0].children[0] "rows" hunks[0]: this line is not in the change of [id].ts: "+ invented"',
    ]);
    expect(page.html).toContain("Explains uncommitted code");
    expect(page.html).toContain('data-status="added"');
  });

  test("should stop when the target cannot be used", () => {
    const r = twoBranches();
    for (const target of [{ head: "nope" }, { head: r.head, base: "nope" }, { head: "--all" }, {}, "main", { head: 3 }]) {
      const page = r.render({ target });
      expect(page.exitCode).toBe(2);
      expect(page.err).toContain("manifest: target");
    }
  });

  test("should warn when a target is a moving name, or when the branch moved on", () => {
    const r = twoBranches();
    const files = ["a.ts", "gone.ts"];
    const named = text(r.render({ target: { base: "main", head: "feature" }, files, featureTree: twoBranchTree() }));
    expect(named).toContain(`target.head: "feature" can move to another commit — write "${r.head}"`);
    expect(named).toContain(`target.base: "main" can move to another commit — write "${r.base}"`);
    r.git("switch", "-q", "feature");
    r.commit({ "a.ts": "export const LIMIT = 99;\n" });
    const moved = r.render({ target: { base: r.base, head: r.head, ref: "feature" }, files, featureTree: twoBranchTree() });
    expect(text(moved)).toContain("target: feature is now at");
    expect(moved.store["a.ts"]).toContain("50");
  });

  test("should keep a secret out of the page when only the explained commit has it", () => {
    const r = repo();
    const base = r.commit({ "a.ts": "x\n" });
    const header = ["-----BEGIN", "PRIVATE", "KEY-----"].join(" ");
    const head = r.commit({ "k.txt": `${header}\nonly-a-test-value\n` });
    r.git("checkout", "-q", base);
    const page = r.render({ target: { base, head }, files: ["k.txt"], case: "map", lenses: { structural: "<p>s</p>" } });
    expect(text(page)).toContain("k.txt: not embedded — it holds a private key");
    expect(page.html + page.err).not.toContain("only-a-test-value");
  });
});

describe("wrong places and diffs warn", () => {
  const body = `${"// line\n".repeat(20)}export function total() {}\n`;

  test("should warn about a line past the end, a wrong line, and a made-up diff line", () => {
    const r = repo();
    r.commit({ "a.ts": body });
    const page = r.render({
      oneLiner: `${ref("a.ts", 99, "total")} ${ref("a.ts", 2, "total")} ${ref("a.ts", 21, "total")} ${ref("a.ts", 1, "missing")}`,
      featureTree: hunk("a.ts", "+ export function total() {}\n+ export function sum() {}"),
    });
    expect(page.exitCode).toBe(0);
    expect(page.warnings).toEqual([
      'ref "total": a.ts:99 is past the end of the file (21 lines)',
      'ref "total": "total" is not at a.ts:2 — the nearest one is at line 21',
      'ref "missing": "missing" is not in a.ts',
      'featureTree: featureTree[0].children[0] "rows" hunks[0]: this line is not in a.ts: "+ export function sum() {}"',
    ]);
  });

  test("should check diagram nodes by name, and packages and edges by line only", () => {
    const r = repo();
    r.commit({ "a.ts": body });
    const page = r.render({ graph: {
      nodes: [
        { id: "p", label: "orders", kind: "package", path: "a.ts", line: 1 },
        { id: "t", label: "total", path: "a.ts", line: 1 },
      ],
      edges: [{ id: "e", source: "p", target: "t", label: "calls", path: "a.ts", line: 40 }],
      flows: [],
    } });
    expect(page.warnings).toEqual([
      'node "t": "total" is not at a.ts:1 — the nearest one is at line 21',
      'edge "e": a.ts:40 is past the end of the file (21 lines)',
    ]);
  });

  test("should check both sides of the diff when the target is known", () => {
    const r = repo();
    const base = r.commit({ "a.ts": "const a = 1;\nconst b = 2;\n" });
    const head = r.commit({ "a.ts": "const a = 9;\nconst b = 2;\n" });
    const check = (diff: string) => text(r.render({
      target: { base, head },
      files: ["a.ts"],
      featureTree: treeWith([{ path: "a.ts", diff }]),
    }));
    expect(check("-const a = 1;\n+const a = 9;\n const b = 2;")).toBe("");
    expect(check("-const a = 7;\n-const a = 1;\n+const a = 9;")).toContain('not in the change of a.ts: "- const a = 7;"');
    expect(check("-const a = 1;\n+const a = 9;\n+const b = 2;")).toContain('not in the change of a.ts: "+ const b = 2;"');
    const wrongPath = text(r.render({
      target: { base, head },
      files: ["a.ts"],
      featureTree: treeWith([
        { path: "a.ts", diff: "-const a = 1;\n+const a = 9;" },
        { path: "b.ts", diff: "+x" },
      ]),
    }));
    expect(wrongPath).toContain("b.ts has no changed lines in the target");
  });

  test("should count a changed file as named by a hunk, a read list, or a folder", () => {
    const r = repo();
    const base = r.commit({ "x.ts": "1\n" });
    const files = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`src/${String(i).padStart(2, "0")}.ts`, "1\n"]));
    const head = r.commit({ ...files, "srcs.ts": "1\n" });
    const target = { base, head };
    const uncovered = r.render({ target });
    expect(uncovered.exitCode).toBe(2);
    expect(uncovered.html).toBe("");
    expect(uncovered.err).toContain("coverage: src/00.ts:1");
    expect(uncovered.err).toContain("coverage: srcs.ts:1");
    expect((uncovered.err.match(/^coverage:/gm) ?? []).length).toBe(13);
    const review = { findings: [], read: { full: ["src/"], partly: [], notRead: [] } };
    expect(r.render({ target, case: "review", graph: undefined, review }).warnings)
      .toEqual(["target: 1 of 13 changed files are not named on the page: srcs.ts"]);
    // `map` explains code, not a change, so it owes no list of files.
    expect(text(r.render({ target, case: "map", lenses: { structural: "<p>s</p>" } }))).toBe("");
  });

  test("should check the quotes of a draft plan only", () => {
    const r = repo();
    r.commit({ "a.ts": body });
    const plan = (status: string) => r.render({
      template: "planner", status, request: { original: "o", summary: "s" },
      oneLiner: `Add ${ref("a.ts", 21, "notWrittenYet")}.`,
      sources: [{ id: "S1", kind: "code", title: "t", path: "a.ts", line: 21, quote: "function sum()" }],
      findings: [{ id: "F1", text: "f", sources: ["S1"] }], phases: [],
    });
    expect(text(plan("draft"))).toContain("sources[S1]: the quote is not in a.ts");
    expect(text(plan("draft"))).not.toContain("notWrittenYet");
    expect(text(plan("in-progress"))).not.toContain("quote is not in");
  });
});

describe("matching rules", () => {
  test("should take the name out of a label", () => {
    const cases: [string, string[]][] = [
      ["total", ["total"]], ["Order.total()", ["total"]], ["(*Server).Handle", ["Handle"]], ["load(id, now)", ["load"]],
      ["Map<string, Order>", ["Map"]], ["<Button>", ["Button"]], ["Outer::inner", ["inner"]], ["@Injectable", ["Injectable"]],
      ["GET /orders", ["GET", "orders"]], ["data-nsx-field", ["data-nsx-field"]], ["giảmGiá", ["giảmGiá"]], ["a.ts", []], ["", []], ["42", []],
    ];
    for (const [label, names] of cases) expect([label, namesIn(label, "src/a.ts")]).toEqual([label, names]);
  });

  test("should accept a name within three lines and refuse a part of a longer word", () => {
    const file = "/** doc */\n@tag\n@more\nclass Orders {}\n";
    expect(placeProblem(file, "a", 1, "Orders")).toBeNull();
    expect(placeProblem(file, "a", 4, "Orders")).toBeNull();
    expect(placeProblem(file, "a", 5)).toContain("past the end");
    expect(placeProblem(file, "a", 4, "Order")).toContain("is not in a");
  });

  test("should accept a place that is right in the version before the change", () => {
    const code: CodeVersion = { read: () => "new\n", readBefore: () => "a\nb\nc\nd\ne\nremoved\n", target: null };
    const warnings: string[] = [];
    checkPlace(code, "w", "a.ts", 6, "removed", warnings);
    expect(warnings).toEqual([]);
    checkPlace(code, "w", "a.ts", 6, "other", warnings);
    expect(warnings).toHaveLength(1);
  });

  test("should ignore spaces, headers, and shortened parts in a hunk", () => {
    const code: CodeVersion = { ...workingTree, read: () => "\tcall(first,  second, third)\r\n...rest\n" };
    const warnings: string[] = [];
    checkHunk(code, "w", "a.ts", "+++ b/a.ts\n@@ -1 +1 @@\n+   call(first, second, third)\n+call(first, …)\n+...\n+...rest\n+\n-any old line", warnings);
    expect(warnings).toEqual([]);
    checkHunk(code, "w", "a.ts", "+call(third, … first)\n+two", warnings);
    expect(warnings).toEqual(['w: this line is not in a.ts: "+ call(third, … first)" (and 1 more)']);
  });

  test("should read only the changed lines of a git diff", () => {
    const diff = "diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,2 +1 @@ f\n--- old comment\n-b\n+++ c\n\\ No newline at end of file\n";
    expect(parseLines(diff)).toEqual({ added: ["++ c"], removed: ["-- old comment", "b"] });
  });

  test("should find a quote across line breaks and an ellipsis", () => {
    expect(holdsQuote("one\n  two three four", "one two")).toBe(true);
    expect(holdsQuote("one\n  two three four", "one … four")).toBe(true);
    expect(holdsQuote("one\n  two three four", "one five")).toBe(false);
  });
});
