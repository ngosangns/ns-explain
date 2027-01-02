// Tests for feature-tree coverage of the real change and for the exclusion classes that may stay out.
// Each render runs the real CLI in a scratch git repository. Run with `bun test`.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { isCatchAll } from "./core/coverage.ts";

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
  work = mkdtempSync(join(tmpdir(), "nsx-cov-"));
});
afterAll(() => {
  rmSync(work, { recursive: true, force: true });
});

function repo() {
  const dir = join(work, `repo-${++n}`);
  mkdirSync(dir);
  const git = (...args: string[]) => {
    const run = Bun.spawnSync(
      ["git", "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args],
      { cwd: dir },
    );
    if (run.exitCode !== 0) throw new Error(`git ${args[0]}: ${run.stderr.toString()}`);
    return run.stdout.toString().trim();
  };
  git("init", "-q", "-b", "main");
  const write = (files: Record<string, string | Uint8Array>) => {
    for (const [path, body] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), body);
    }
  };
  const commit = (files: Record<string, string | Uint8Array>, removed: string[] = []) => {
    write(files);
    for (const path of removed) rmSync(join(dir, path));
    git("add", "-A");
    git("commit", "-qm", "c");
    return git("rev-parse", "HEAD");
  };
  const render = (manifest: Record<string, unknown>) => {
    mkdirSync(join(dir, ".ns-explain"), { recursive: true });
    const out = join(dir, ".ns-explain", "r.html");
    rmSync(out, { force: true });
    const body = {
      title: "T", oneLiner: "One.", lang: "en",
      graph: { nodes: [], edges: [], flows: [] },
      ...manifest,
    };
    if (body.target && !("background" in manifest))
      body.background = { product: "The orders page is an internal tool.", users: "Staff who handle orders use it.", area: "The page size and the list of orders.", problem: "The list did not show the right number of rows.", terms: [{ term: "orders page", explain: "The screen that lists orders." }] };
    if (body.target && !("problem" in manifest)) body.problem = { what: "The old result was wrong.", who: "The people who use the page.", when: "When they open the page.", cause: "The old code chose the old result.", technical: "<p>The code reads the new value.</p>" };
    if (body.target && !("fix" in manifest)) body.fix = { what: "The new result is shown.", why: "This fixes the problem on the page.", technical: "<p>The code reads the new value.</p>" };
    if (body.target && !("howToReview" in manifest)) body.howToReview = [{ check: "Open the page and look at the new result.", expect: "The new result is shown.", at: "fix" }];
if (body.target && !("evidence" in manifest)) body.evidence = [];
    writeFileSync(join(dir, ".ns-explain", "r.json"), JSON.stringify(body));
    const run = Bun.spawnSync(["bun", CLI, "render", ".ns-explain/r.json"], { cwd: dir, stdout: "pipe", stderr: "pipe" });
    const err = run.stderr.toString();
    const warnings = err.split("\n").filter((l) => l.startsWith("warning: ")).map((l) => l.slice(9))
      .filter((w) => !w.startsWith("translations."));
    const html = run.exitCode === 0 ? readFileSync(out, "utf8") : "";
    return { exitCode: run.exitCode, err, warnings, html, wrote: existsSync(out) };
  };
  const hunks = (base: string, head: string) =>
    Bun.spawnSync(["bun", CLI, "hunks", base, head], { cwd: dir }).stdout.toString();
  return { git, write, commit, render, hunks };
}

const featureTree = (hunks: { path: string; diff?: string; line?: number; lines?: string; oldLines?: string; explain?: string }[], label = "orders page") => [{
  label,
  children: [{
    label: "rows",
    changes: [{
      kind: "modified", old: "ten", new: "fifty",
      behavior: { cases: [{ trigger: "When the rows are cut.", before: "The old rule applies.", after: "The new rule applies." }] },
      hunks: hunks.map((h) => ({ ...h, explain: h.explain ?? "Shows more rows." })),
    }],
  }],
}];

describe("coverage of the real change", () => {
  test("fails loudly with the file and line range when a hunk is not covered", () => {
    const r = repo();
    const base = r.commit({ "a.ts": "line 1\nline 2 old\nline 3\nline 4\nline 5 old\n" });
    const head = r.commit({ "a.ts": "line 1\nline 2 new\nline 3\nline 4\nline 5 new\n" });
    const page = r.render({
      target: { base, head },
      featureTree: featureTree([{ path: "a.ts", diff: "-line 2 old\n+line 2 new" }]),
    });
    expect(page.exitCode).toBe(2);
    expect(page.wrote).toBe(false);
    expect(page.html).toBe("");
    expect(page.err).toContain("coverage: a.ts:5 is not covered by any feature change");
    expect(page.err).toContain("name every changed line of it in a feature change's hunks");
  });

  test("counts a partial quote as uncovered", () => {
    const r = repo();
    const base = r.commit({ "a.ts": "one\ntwo\nthree\nfour\n" });
    const head = r.commit({ "a.ts": "one\nTWO\nTHREE\nfour\n" });
    const page = r.render({
      target: { base, head },
      featureTree: featureTree([{ path: "a.ts", diff: "-two\n+TWO" }]),
    });
    expect(page.exitCode).toBe(2);
    expect(page.wrote).toBe(false);
    expect(page.err).toContain("coverage: a.ts:2-3 is not covered by any feature change");
    expect(page.err).toContain("a feature hunk quotes only part of this hunk");
  });

  test("rejects catch-all feature items", () => {
    const r = repo();
    const base = r.commit({ "a.ts": "old\n" });
    const head = r.commit({ "a.ts": "new\n" });
    const full = featureTree([{ path: "a.ts", diff: "-old\n+new" }]);
    for (const label of ["Other changes", "Misc", "Các thay đổi khác"]) {
      const page = r.render({ target: { base, head }, featureTree: full.map((node) => ({ ...node, label })) });
      expect(page.exitCode).toBe(2);
      expect(page.wrote).toBe(false);
      expect(page.err).toContain("coverage: a.ts:1 is not covered by any feature change");
      expect(page.err).toContain("a catch-all feature item cannot cover it");
    }
    expect(isCatchAll("Other changes")).toBe(true);
    expect(isCatchAll("Phần còn lại")).toBe(true);
    expect(isCatchAll("orders page")).toBe(false);
  });

  test("requires a plain explanation on the covering hunk", () => {
    const r = repo();
    const base = r.commit({ "a.ts": "old\n" });
    const head = r.commit({ "a.ts": "new\n" });
    const tree = featureTree([{ path: "a.ts", diff: "-old\n+new" }]);
    tree[0].children[0].changes[0].hunks[0].explain = "";
    const page = r.render({ target: { base, head }, featureTree: tree });
    expect(page.exitCode).toBe(2);
    expect(page.wrote).toBe(false);
    expect(page.err).toContain("coverage: a.ts:1 is not covered by any feature change");
    expect(page.err).toContain("its feature hunk has no plain explanation");
  });

  test("covers added, deleted, and renamed files and lists excluded files with reasons", () => {
    const r = repo();
    const renamedBody = "const one = 1;\nconst two = 2;\nconst three = 3;\nconst four = 4;\nconst five = 5;\n";
    const movedBody = "const alpha = 1;\nconst beta = 2;\nconst gamma = 3;\nconst delta = 4;\nconst epsilon = 5;\n";
    const base = r.commit({
      "src/a.ts": "export const a = 1;\n",
      "src/gone.ts": "export const gone = 1;\n",
      "src/old.ts": renamedBody,
      "src/rename-src.ts": movedBody,
      "src/generated.generated.ts": "// generated old\n",
      "vendor/lib.ts": "vendor old\n",
      "package-lock.json": "lock old\n",
      "dist/app.js": "build old\n",
      "__snapshots__/view.snap": "snapshot old\n",
      "assets/logo.png": new Uint8Array([0, 1, 2]),
    });
    const head = r.commit({
      "src/a.ts": "export const a = 2;\n",
      "src/old.ts": renamedBody,
      "src/renamed.ts": renamedBody,
      "src/rename-dst.ts": movedBody.replace("const beta = 2;", "const beta = 20;"),
      "src/added.ts": "export const added = 1;\nexport const added2 = 2;\n",
      "src/empty.ts": "",
      "src/generated.generated.ts": "// generated new\n",
      "vendor/lib.ts": "vendor new\n",
      "package-lock.json": "lock new\n",
      "dist/app.js": "build new\n",
      "__snapshots__/view.snap": "snapshot new\n",
      "assets/logo.png": new Uint8Array([0, 1, 3]),
    }, ["src/gone.ts", "src/old.ts", "src/rename-src.ts"]);
    const page = r.render({
      target: { base, head },
      featureTree: featureTree([
        { path: "src/a.ts", diff: "-export const a = 1;\n+export const a = 2;" },
        { path: "src/gone.ts", diff: "-export const gone = 1;", explain: "The old file is gone." },
        { path: "src/renamed.ts", diff: "rename: src/old.ts → src/renamed.ts", explain: "The file moved." },
        { path: "src/rename-dst.ts", diff: "-const beta = 2;\n+const beta = 20;", explain: "The moved file changes one value." },
        { path: "src/added.ts", diff: "+export const added = 1;\n+export const added2 = 2;", explain: "Adds a new file." },
        { path: "src/empty.ts", diff: "(empty added file)", explain: "Adds an empty file." },
      ]),
    });
    expect(page.warnings).toEqual([]);
    expect(page.exitCode).toBe(0);
    expect(page.html).toContain('data-kind="main"');
    expect(page.html).toContain('data-status="added"');
    expect(page.html).toContain('data-status="deleted"');
    expect(page.html).toContain('data-status="renamed"');
    // The tree shows the rename with the old path as a copyable marker.
    expect(page.html).toContain('class="nsx-cov-rename" data-nsx-path="src/old.ts"');
    expect(page.html).toContain('data-nsx-path="src/renamed.ts"');
    // The file lists render as a folder tree: one src/ folder row, files under it.
    expect(page.html).toContain('class="ftree nsx-cov-tree');
    expect(page.html).toContain('data-nsx-path="src/"');
    expect(page.html).toContain('data-kind="generated"');
    expect(page.html).toContain('data-kind="lockfile"');
    expect(page.html).toContain('data-kind="vendored"');
    expect(page.html).toContain('data-kind="build"');
    expect(page.html).toContain('data-kind="snapshot"');
    expect(page.html).toContain('data-kind="binary"');
    for (const reason of [
      "Generated file", "Lockfile", "Vendored third-party code", "Build output", "Test snapshot", "Binary file",
    ]) expect(page.html).toContain(reason);
  });

  test("keeps configuration in main source and leaves tests and formal specifications out", () => {
    const r = repo();
    const base = r.commit({ "src/a.test.ts": "test('old', () => {});\n", "formal/a.tla": "A == 1\n", "config/app.json": "{\"a\":1}\n" });
    const head = r.commit({ "src/a.test.ts": "test('new', () => {});\n", "formal/a.tla": "A == 2\n", "config/app.json": "{\"a\":2}\n" });
    const missing = r.render({ target: { base, head } });
    expect(missing.exitCode).toBe(2);
    expect(missing.err).not.toContain("coverage: src/a.test.ts");
    expect(missing.err).not.toContain("coverage: formal/a.tla");
    expect(missing.err).toContain("coverage: config/app.json:1 is not covered");
    const covered = r.render({
      target: { base, head },
      featureTree: featureTree([{ path: "config/app.json", diff: "-{\"a\":1}\n+{\"a\":2}", explain: "The setting changes." }]),
    });
    expect(covered.warnings).toEqual([]);
    expect(covered.exitCode).toBe(0);
    expect(covered.html).toContain('data-kind="test"');
    expect(covered.html).toContain('data-kind="formal"');
    expect(covered.html).toContain('data-kind="main"');
  });

  test("warns when a main source file is put in skipped", () => {
    const r = repo();
    const base = r.commit({ "a.ts": "old\n" });
    const head = r.commit({ "a.ts": "new\n" });
    const page = r.render({
      target: { base, head },
      featureTree: featureTree([{ path: "a.ts", diff: "-old\n+new" }]),
      skipped: [{ path: "a.ts", why: "Not explained." }],
    });
    expect(page.exitCode).toBe(0);
    expect(page.warnings).toEqual([
      'skipped[0]: "a.ts" is a main source file — explain its hunks in featureTree instead of skipping it',
    ]);
  });
});

describe("hunks that name a place and leave the diff to git", () => {
  const two = (r: ReturnType<typeof repo>) => {
    const base = r.commit({ "a.ts": "line 1\nline 2 old\nline 3\nline 4\nline 5 old\n" });
    const head = r.commit({ "a.ts": "line 1\nline 2 new\nline 3\nline 4\nline 5 new\n" });
    return { base, head };
  };
  const added = (n: number) => Array.from({ length: n }, (_, i) => `const v${i + 1} = ${i + 1};`).join("\n") + "\n";

  test("path and line are enough, and the page shows the real diff", () => {
    const r = repo();
    const page = r.render({ target: two(r), featureTree: featureTree([{ path: "a.ts", line: 2 }, { path: "a.ts", line: 5 }]) });
    expect(page.exitCode).toBe(0);
    expect(page.html).toContain("line 5 new");
    expect(page.html).toContain("line 2 old");
    expect(page.warnings).toEqual([]);
  });

  test("a line outside every changed hunk, or no line with two hunks, stops the page", () => {
    const r = repo();
    const target = two(r);
    const outside = r.render({ target, featureTree: featureTree([{ path: "a.ts", line: 3 }]) });
    expect(outside.exitCode).toBe(2);
    expect(outside.err).toContain("line 3 is in no changed hunk — changed places: 2, 5");
    const vague = r.render({ target, featureTree: featureTree([{ path: "a.ts" }]) });
    expect(vague.exitCode).toBe(2);
    expect(vague.err).toContain("the file has 2 changed hunks");
  });

  test("a shortened line in a hand-written diff covers nothing", () => {
    const r = repo();
    const page = r.render({
      target: two(r),
      featureTree: featureTree([{ path: "a.ts", diff: "-…\n+…" }, { path: "a.ts", diff: "-...\n+..." }]),
    });
    expect(page.exitCode).toBe(2);
    expect(page.err).toContain("coverage: a.ts:2 is not covered");
    expect(page.err).toContain("coverage: a.ts:5 is not covered");
  });

  test("line ranges cover one long hunk together", () => {
    const r = repo();
    const base = r.commit({ "keep.ts": "k\n" });
    const head = r.commit({ "new.ts": added(10) });
    const page = r.render({
      target: { base, head },
      featureTree: featureTree([{ path: "new.ts", lines: "1-4" }, { path: "new.ts", lines: "5-10" }]),
    });
    expect(page.exitCode).toBe(0);
    expect(page.html).toContain("const v10 = 10;");
  });

  test("line ranges with a gap name the missing lines", () => {
    const r = repo();
    const base = r.commit({ "keep.ts": "k\n" });
    const head = r.commit({ "new.ts": added(10) });
    const page = r.render({
      target: { base, head },
      featureTree: featureTree([{ path: "new.ts", lines: "1-3" }, { path: "new.ts", lines: "6-8" }]),
    });
    expect(page.exitCode).toBe(2);
    expect(page.err).toContain("missing lines 4-5, 9-10");
  });

  test("oldLines names removed lines", () => {
    const r = repo();
    const base = r.commit({ "a.ts": "one\ntwo\nthree\nfour\n" });
    const head = r.commit({ "a.ts": "one\nfour\n" });
    const page = r.render({ target: { base, head }, featureTree: featureTree([{ path: "a.ts", oldLines: "2-3" }]) });
    expect(page.exitCode).toBe(0);
    expect(page.html).toContain("three");
  });

  test("a filled diff passes the secret filter", () => {
    const r = repo();
    const base = r.commit({ "a.ts": "const a = 1;\n" });
    const token = "NOTAREALKEYbody0123456789";
    const head = r.commit({ "a.ts": `const a = \`-----BEGIN ${"PRIVATE"} KEY-----${token}\`;\n` });
    const page = r.render({ target: { base, head }, featureTree: featureTree([{ path: "a.ts", line: 1 }]) });
    expect(page.exitCode).toBe(0);
    expect(page.html).not.toContain(token);
    expect(page.warnings.join("\n")).toContain("diff of a.ts left out");
  });

  test("hunks lists the places to name", () => {
    const r = repo();
    const base = r.commit({ "a.ts": "one\ntwo\n", "a.test.ts": "t\n" });
    const head = r.commit({ "a.ts": "one\nTWO\n", "a.test.ts": "T\n" });
    const out = r.hunks(base, head);
    expect(out).toContain("a.ts\t2\t+1 -1");
    expect(out).toContain("a.test.ts\ttest");
  });
});

describe("size of the change", () => {
  test("the line comes with watch and not without it", () => {
    const r = repo();
    const base = r.commit({ "a.ts": "export const a = 1;\n" });
    const head = r.commit({ "a.ts": "export const a = 2;\n" });
    const tree = [{ label: "Value", changes: [{ kind: "modified", old: "One.", new: "Two.", behavior: { cases: [{ trigger: "Open the page.", before: "One.", after: "Two.", beforeState: "unknown" }] }, hunks: [{ path: "a.ts", line: 1, explain: "The value is now two." }] }] }];
    const size = /class="nsx-scale[^"]*">([^<]*)</;
    const page = r.render({ target: { base, head }, featureTree: tree, watch: [] });
    expect(page.html).toMatch(size);
    expect(page.html.match(size)![1]).toContain("1");
    expect(r.render({ target: { base, head }, featureTree: tree }).html).not.toMatch(size);
  });
});

describe("a large change", () => {
  const change = (text: string, hunks: unknown[]) =>
    ({ kind: "added", text, behavior: { cases: [{ trigger: "Open the page.", beforeState: "none", after: "It shows." }] }, hunks });

  test("long coverage lists fold, a parent links to the diffs below it, and the branch to read first is named", () => {
    const r = repo();
    const base = r.commit({ "keep.txt": "x\n" });
    const names = Array.from({ length: 31 }, (_, i) => `src/f${i}.ts`);
    const body = Array.from({ length: 8 }, (_, i) => `export const v${i} = ${i};`).join("\n") + "\n";
    const head = r.commit(Object.fromEntries(names.map((name) => [name, body])));
    const tree = [{
      label: "Asking", readFirst: "A mistake here shows other people's data.",
      children: names.map((path, i) => ({ label: `Part ${i}`, changes: [change("New part.", [{ path, line: 1, explain: "Adds a part." }])] })),
    }];
    const page = r.render({ target: { base, head }, featureTree: tree });
    expect(page.warnings.filter((w) => w.includes("readFirst"))).toEqual([]);
    expect(page.html).toContain('class="nsx-cov-more"');
    expect(page.html).toMatch(/class="nsx-first[^>]*>.*Asking.*A mistake here/);
    expect(page.html).toContain("nsx-read-first");
    // Each diff is drawn once: the parent only links to it.
    expect(page.html.split("export const v7 = 7;").length - 1).toBe(31);
    expect(page.html).toContain('href="#nsx-hunk-src-f30-ts-1"');
    expect(page.html).toContain('id="nsx-hunk-src-f30-ts-1"');
  });

  test("a small change keeps the lists open and a parent shows the diffs", () => {
    const r = repo();
    const base = r.commit({ "a.ts": "export const a = 1;\n" });
    const head = r.commit({ "a.ts": "export const a = 2;\n" });
    const tree = [{ label: "Value", children: [{ label: "Number", changes: [{ ...change("It changed.", [{ path: "a.ts", line: 1, explain: "It is two now." }]) }] }] }];
    const page = r.render({ target: { base, head }, featureTree: tree });
    expect(page.html).not.toContain('class="nsx-cov-more"');
    expect(page.html).not.toContain('class="nsx-first');
    expect(page.html.split("export const a = 2;").length - 1).toBe(2);
  });
});

describe("reading all of the code", () => {
  const tree = (hunk: Record<string, unknown>, extra: Record<string, unknown> = {}) => [{
    label: "Value", ...extra,
    changes: [{ kind: "modified", old: "One.", new: "Two.", behavior: { cases: [{ trigger: "Open the page.", beforeState: "unknown", after: "Two." }] }, hunks: [{ path: "a.ts", line: 1, ...hunk }] }],
  }];
  const setup = () => {
    const r = repo();
    const base = r.commit({ "a.ts": "export const a = 1;\n" });
    const head = r.commit({ "a.ts": "export const a = 2;\n" });
    return { r, target: { base, head } };
  };

  test("a placeholder or trailing ellipsis does not explain a hunk", () => {
    const { r, target } = setup();
    for (const explain of ["TODO later please", "Changes the value and…", "See the diff", "Value."]) {
      const page = r.render({ target, featureTree: tree({ explain }) });
      expect(page.exitCode).toBe(2);
    }
  });

  test("notes sit under their line, each diff has a read tick, and a branch can ask a question", () => {
    const { r, target } = setup();
    const page = r.render({
      target,
      featureTree: tree(
        { explain: "The value is now two.", notes: [{ line: 1, text: "Callers read this." }, { oldLine: 1, text: "The old value goes." }, { line: 99, text: "Nowhere." }] },
        { selfCheck: [{ ask: "What is the value now?", answer: "Two of them." }, { ask: "Alone" }] },
      ),
    });
    expect(page.exitCode).toBe(0);
    expect(page.html).toMatch(/export const a = 2;<\/span><\/span><span class="ft-note">Callers read this\./);
    expect(page.html).toMatch(/export const a = 1;<\/span><\/span><span class="ft-note">The old value goes\./);
    expect(page.warnings.some((w) => w.includes("notes[2] names no line"))).toBe(true);
    expect(page.html).toContain('data-nsx-read="a.ts:1"');
    expect(page.html).toContain("data-nsx-read-count");
    expect(page.html).toMatch(/<details class="nsx-selfcheck[^>]*><summary>[^<]*What is the value now\?/);
    expect(page.warnings.some((w) => w.includes("selfCheck[1] needs ask and answer"))).toBe(true);
  });

  test("a long hunk without notes warns", () => {
    const r = repo();
    const base = r.commit({ "keep.txt": "x\n" });
    const head = r.commit({ "a.ts": Array.from({ length: 70 }, (_, i) => `export const v${i} = ${i};`).join("\n") + "\n" });
    const page = r.render({ target: { base, head }, featureTree: tree({ explain: "Adds seventy values." }) });
    expect(page.warnings.some((w) => w.includes("add notes on the lines that matter"))).toBe(true);
  });

  test("the hunks of a change the page drops explain nothing", () => {
    const { r, target } = setup();
    const broken = tree({ explain: "The value is now two." });
    delete (broken[0]!.changes[0] as { old?: string }).old;
    const page = r.render({ target, featureTree: broken });
    expect(page.exitCode).toBe(2);
  });
});
