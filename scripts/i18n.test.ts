// The two language tabs, the change tree of the main files, the two views, and shortened paths.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prefixIds, translate } from "./core/i18n.ts";
import { classifyChangedFile } from "./core/coverage.ts";
import { shortPath } from "./core/ui.ts";
import { workingTree } from "./core/target.ts";

const CLI = join(import.meta.dir, "ns-explain.ts");
let work = "";

beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), "nsx-i18n-"));
});
afterAll(() => {
  rmSync(work, { recursive: true, force: true });
});

describe("translation overlay", () => {
  const base = {
    title: "Tiêu đề", name: "a", lang: "vi",
    codeChanges: [{ path: "src/a.ts", what: "Đổi số." }],
    edits: [{ before: "old words", after: "new words", rule: "Luật." }],
    graph: { nodes: [{ id: "n", label: "OrderFilter", desc: "Lọc." }], edges: [], flows: [] },
  };

  test("replaces text by position and keeps data", () => {
    const warnings: string[] = [];
    const out = translate(base, {
      title: "Title", codeChanges: [{ what: "The number changed." }],
      edits: [{ rule: "Rule." }], graph: { nodes: [{ desc: "Filters." }] },
    }, "en", warnings) as typeof base;
    expect(warnings).toEqual([]);
    expect(out.title).toBe("Title");
    expect(out.lang).toBe("en");
    expect(out.codeChanges[0]).toEqual({ path: "src/a.ts", what: "The number changed." });
    expect(out.edits[0].before).toBe("old words");
    expect(out.graph.nodes[0]).toEqual({ id: "n", label: "OrderFilter", desc: "Filters." });
  });

  test("names what is left untranslated, unknown, or not text", () => {
    const warnings: string[] = [];
    const out = translate(base, { codeChanges: [{ path: "src/b.ts", nope: "x" }] }, "en", warnings) as typeof base;
    const all = warnings.join("\n");
    expect(all).toContain("translations.en.codeChanges[0].path: not text that can be translated");
    expect(all).toContain("translations.en.codeChanges[0].nope: the manifest has no such field");
    expect(all).toContain("4 text(s) not translated, shown in the original language: title, codeChanges[0].what, edits[0].rule, graph.nodes[0].desc");
    expect(out.codeChanges[0].path).toBe("src/a.ts");
  });

  test("prefixes ids and only the references to them", () => {
    const html = '<section id="sec-a"><a href="#sec-a">x</a><a href="#other">y</a><span aria-controls="ref-popover">z</span></section>';
    expect(prefixIds(html, "en-")).toBe(
      '<section id="en-sec-a"><a href="#en-sec-a">x</a><a href="#other">y</a><span aria-controls="ref-popover">z</span></section>',
    );
  });
});

describe("main files", () => {
  const kind = (path: string) => classifyChangedFile({ path, status: "modified" }, workingTree).kind;

  test("tests and formal specifications are not main source", () => {
    for (const path of ["a/b.test.ts", "a/b.spec.tsx", "pkg/x_test.go", "tests/a.py", "src/__tests__/a.js", "UserTest.java"])
      expect([path, kind(path)]).toEqual([path, "test"]);
    for (const path of ["formal/a.ts", "spec/model.tla", "proofs/x.lean"])
      expect([path, kind(path)]).toEqual([path, "formal"]);
    for (const path of ["src/latest.java", "src/contest.ts", "api/spec/openapi.yaml", "src/testing.ts"])
      expect([path, kind(path)]).toEqual([path, "main"]);
  });

  test("a short path keeps the file name apart from the folders", () => {
    expect(shortPath("a/b/c/file.ts", 7)).toBe(
      '<span class="nsx-path"><span class="nsx-path-head">a/b/</span><span class="nsx-path-parent">c/</span><span class="nsx-path-file">file.ts:7</span></span>',
    );
    expect(shortPath("file.ts")).toBe('<span class="nsx-path"><span class="nsx-path-file">file.ts</span></span>');
  });
});

describe("bilingual page", () => {
  const dir = () => join(work, "repo");
  const git = (...args: string[]) => {
    const run = Bun.spawnSync(
      ["git", "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args],
      { cwd: dir() },
    );
    if (run.exitCode !== 0) throw new Error(run.stderr.toString());
    return run.stdout.toString().trim();
  };
  const FILE = "src/orders/list/page-size.ts";
  let manifest: Record<string, unknown>;
  const render = (extra: Record<string, unknown> = {}) => {
    mkdirSync(join(dir(), ".ns-explain"), { recursive: true });
    writeFileSync(join(dir(), ".ns-explain", "r.json"), JSON.stringify({ ...manifest, ...extra }));
    const run = Bun.spawnSync(["bun", CLI, "render", ".ns-explain/r.json"], { cwd: dir(), stdout: "pipe", stderr: "pipe" });
    const err = run.stderr.toString();
    if (run.exitCode !== 0) throw new Error(err);
    return {
      warnings: err.split("\n").filter((l) => l.startsWith("warning: ")).map((l) => l.slice(9)),
      html: readFileSync(join(dir(), ".ns-explain", "r.html"), "utf8"),
    };
  };

  const behavior = { cases: [{
    trigger: "Mở trang.", before: "Thấy mười dòng.", after: "Thấy năm mươi dòng.",
    evidence: [{ stage: "before", path: FILE, line: 1 }, { stage: "after", path: FILE, line: 1 }],
  }] };
  const behaviorEn = { cases: [{ trigger: "Open the page.", before: "Ten rows show.", after: "Fifty rows show." }] };

  beforeAll(() => {
    mkdirSync(join(dir(), "src/orders/list"), { recursive: true });
    git("init", "-q", "-b", "main");
    const commit = (body: string) => {
      writeFileSync(join(dir(), FILE), body);
      git("add", "-A");
      git("commit", "-qm", "c");
      return git("rev-parse", "HEAD");
    };
    const base = commit("export const SIZE = 10;\n");
    const head = commit("export const SIZE = 50;\n");
    manifest = {
      title: "Năm mươi dòng", oneLiner: "Trang hiện năm mươi dòng.", target: { base, head }, evidence: [],
      graph: { nodes: [], edges: [], flows: [] },
      background: { product: "Trang đơn.", users: "Nhân viên.", area: "Danh sách.", problem: "Ít dòng.", terms: [{ term: "dòng", explain: "Một đơn." }] },
      problem: { what: "Ít dòng.", who: "Nhân viên.", when: "Khi mở trang.", cause: "Giới hạn cũ.", technical: "<p>Giới hạn là mười.</p>" },
      fix: { what: "Tăng số dòng.", why: "Đỡ bấm.", technical: "<p>Đổi một hằng số.</p>" },
      behavior,
      featureTree: [{ label: "trang đơn", children: [{ label: "số dòng", changes: [{
        kind: "modified", old: "mười", new: "năm mươi", behavior,
        hunks: [{ path: FILE, line: 1, diff: "-export const SIZE = 10;\n+export const SIZE = 50;", explain: "Số dòng đổi.", technical: "Hằng số đổi giá trị." }],
      }] }] }],
      codeChanges: [{ path: FILE, role: "Giữ số dòng của một trang.", user: "Thấy nhiều dòng hơn.", what: "Đổi hằng số.", why: "Đỡ bấm." }],
      translations: { en: {
        title: "Fifty rows", oneLiner: "The page shows fifty rows.",
        background: { product: "An order page.", users: "Staff.", area: "The list.", problem: "Few rows.", terms: [{ term: "row", explain: "One order." }] },
        problem: { what: "Few rows.", who: "Staff.", when: "On opening the page.", cause: "The old limit.", technical: "<p>The limit was ten.</p>" },
        fix: { what: "More rows.", why: "Fewer clicks.", technical: "<p>One constant changes.</p>" },
        behavior: behaviorEn,
        featureTree: [{ label: "order page", children: [{ label: "rows", changes: [{ old: "ten", new: "fifty", behavior: behaviorEn, hunks: [{ explain: "The row count changes.", technical: "A constant changes value." }] }] }] }],
        codeChanges: [{ role: "Holds the rows of one page.", user: "More rows show.", what: "The constant changed.", why: "Fewer clicks." }],
      } },
    };
  });

  test("shows both languages under tabs, each with all content and its own ids", () => {
    const { html, warnings } = render();
    expect(warnings).toEqual([]);
    expect(html.match(/role="tab" id="nsx-tab-/g)).toHaveLength(2);
    expect(html).toContain('data-nsx-panel="vi"');
    expect(html).toContain('data-nsx-panel="en"');
    expect(html).toContain('id="sec-codeChanges"');
    expect(html).toContain('id="en-sec-codeChanges"');
    expect(html).toContain('id="en-nsx-cc-hunk-0-0"');
    expect(html).toContain('href="#en-sec-problem"');
    expect(html).toContain("Góc nhìn kỹ thuật");
    expect(html).toContain("Technical view");
    for (const text of ["Hằng số đổi giá trị.", "A constant changes value.", "One constant changes."]) expect(html).toContain(text);
    const ids = [...html.slice(0, html.indexOf('<script id="file-store"')).matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toHaveLength(new Set(ids).size);
  });

  test("puts the file in a feature tree with its role, both views and its diff", () => {
    const { html } = render();
    const section = html.slice(html.indexOf('id="sec-codeChanges"'), html.indexOf('id="sec-evidence"'));
    expect(section).toContain('<p class="nsx-cc-feature">trang đơn</p>');
    expect(section).toContain('<p class="nsx-cc-feature">số dòng</p>');
    for (const text of ["Giữ số dòng của một trang.", "Thấy nhiều dòng hơn.", "Đổi hằng số.", "ft-diff", "Số dòng đổi."])
      expect(section).toContain(text);
    expect(section).toContain("trang đơn › số dòng");
    expect(section).not.toContain("hunks[0]");
  });

  test("shortens evidence paths and embeds the base version for before evidence", () => {
    const { html } = render();
    expect(html).toContain('data-nsx-open-base="1"');
    expect(html).toContain(`title="${FILE}:1"`);
    expect(html).toContain('<span class="nsx-path-file">page-size.ts:1</span>');
    expect(html).toContain(`"base:${FILE}":"export const SIZE = 10;\\n"`);
  });

  test("renders a manifest without translations as one language, with a reminder", () => {
    const { html, warnings } = render({ translations: undefined });
    expect(html).not.toContain("data-nsx-tab=\"");
    expect(html).toContain('id="sec-problem"');
    expect(warnings).toEqual(['translations.en: missing — add the text in "en" so the page has both language tabs']);
  });

  test("renders an older manifest without the new fields", () => {
    const { html, warnings } = render({
      translations: undefined,
      problem: { what: "Ít dòng.", who: "Nhân viên.", when: "Khi mở trang.", cause: "Giới hạn cũ." },
      codeChanges: [{ path: FILE, what: "Đổi hằng số.", why: "Đỡ bấm." }],
    });
    expect(html).toContain('id="sec-codeChanges"');
    expect(warnings.join("\n")).toContain("problem: missing technical");
    expect(warnings.join("\n")).toContain("codeChanges[0]: missing role");
    expect(warnings.join("\n")).toContain("codeChanges[0]: missing user");
  });
});
