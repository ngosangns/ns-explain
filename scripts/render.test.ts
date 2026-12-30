// Tests for the render CLI. Each case runs the real `ns-explain.ts render` in a scratch directory, because
// render writes `.ns-explain/<name>.html` under the working directory and the CLI runs on import, so there
// is no function to call directly. Run with `bun test` (bun is already required to render).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLI = join(import.meta.dir, "ns-explain.ts");

let work = "";
let n = 0;

beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), "nsx-test-"));
});
afterAll(() => {
  rmSync(work, { recursive: true, force: true });
});

interface Rendered {
  warnings: string[];
  missing: string[];
  html: string;
  exitCode: number;
}

/** Minimal manifest that renders without warnings; tests override or add fields. */
function manifest(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    title: "T",
    oneLiner: "One line.",
    graph: { nodes: [], edges: [], flows: [] },
    ...extra,
  };
}

function render(m: Record<string, unknown>, files: Record<string, string> = {}): Rendered {
  const dir = join(work, `case-${++n}`);
  mkdirSync(join(dir, ".ns-explain"), { recursive: true });
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), body);
  }
  writeFileSync(join(dir, ".ns-explain", "r.json"), JSON.stringify(m));
  const run = Bun.spawnSync(["bun", CLI, "render", ".ns-explain/r.json"], { cwd: dir, stderr: "pipe", stdout: "pipe" });
  const err = run.stderr.toString().split(/\r?\n/);
  return {
    warnings: err.filter((l) => l.startsWith("warning: ")).map((l) => l.slice("warning: ".length)),
    missing: err.filter((l) => l.startsWith("missing file")),
    html: run.exitCode === 0 ? readFileSync(join(dir, ".ns-explain", "r.html"), "utf8") : "",
    exitCode: run.exitCode ?? -1,
  };
}

/** Script elements as an HTML parser sees them (`HTMLRewriter` is Bun's streaming HTML parser), in document order. */
async function scriptsAsParsed(html: string): Promise<{ id: string; length: number }[]> {
  const seen: { id: string; length: number }[] = [];
  let current: { id: string; length: number } | null = null;
  await new HTMLRewriter()
    .on("script", {
      element(el) {
        current = { id: el.getAttribute("id") ?? (el.getAttribute("src") ? "src" : "inline"), length: 0 };
        seen.push(current);
      },
      text(chunk) {
        if (current) current.length += chunk.text.length;
      },
    })
    .transform(new Response(html))
    .text();
  return seen;
}

/** The `<script>` that holds the bundle is the last plain one, and must be the last thing before </body>. */
function bundleTag(html: string): string {
  const at = html.lastIndexOf("<script>");
  return at < 0 ? "" : html.slice(at);
}

/** What a browser reads back from a JSON block: the text between the tags, parsed. */
function jsonBlock(html: string, id: string): unknown {
  const m = html.match(new RegExp(`<script id="${id}" type="application/json">([\\s\\S]*?)</script>`));
  if (!m) throw new Error(`no #${id} block`);
  return JSON.parse(m[1]);
}

const passingRun = {
  command: "bun test",
  scope: "package",
  scopeNote: "The whole package suite.",
  passed: 10,
  total: 10,
  failed: [],
};
const goodTest = { kind: "added", name: "does a thing", behavior: "Checks that the thing happens." };

describe("embedded files cannot break the page", () => {
  // A file that holds `<!--` then `<script` puts the HTML parser in the "double escaped" state, where the
  // `</script>` of the file-store block no longer ends it, so the bundle after it is swallowed. render still
  // reports no warning, which is why this needs a test.
  const trap = "const a = '<!--';\nconst b = '<script>';\nconst c = '</script>';\n";

  test("a file with <!-- and <script keeps every JSON block parseable and intact", () => {
    const r = render(
      manifest({ files: ["trap.txt"] }),
      { "trap.txt": trap },
    );
    expect(r.exitCode).toBe(0);
    const store = jsonBlock(r.html, "file-store") as Record<string, string>;
    expect(store["trap.txt"]).toBe(trap);
  });

  test("an HTML parser still sees the bundle as its own script after the file store", async () => {
    // This is the failure the page showed: the parser kept reading the file store until the end of the
    // document, so no separate bundle script existed and no mounted UI ran. A string check on the file
    // cannot see that; only a parser can.
    const r = render(manifest({ files: ["trap.txt"] }), { "trap.txt": trap });
    const scripts = await scriptsAsParsed(r.html);
    const store = scripts.find((s) => s.id === "file-store");
    const bundle = scripts[scripts.length - 1];
    expect(store).toBeDefined();
    expect(bundle.id).toBe("inline");
    expect(bundle.length).toBeGreaterThan(50_000);
  });

  test("the bundle is the last script and the page closes right after it", () => {
    const r = render(manifest({ files: ["trap.txt"] }), { "trap.txt": trap });
    const tail = bundleTag(r.html);
    expect(tail.endsWith("</script>\n</body>\n</html>\n")).toBe(true);
    expect(tail).toContain("mountComments");
  });

  test("no raw < is left inside any JSON block", () => {
    const r = render(manifest({ files: ["trap.txt"] }), { "trap.txt": trap });
    for (const m of r.html.matchAll(/<script [^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/g)) {
      expect(m[1]).not.toContain("<");
    }
  });

  test("a file that holds the bundle marker does not receive the bundle", () => {
    const marker = "// @@NSX_BUNDLE@@\n";
    const r = render(manifest({ files: ["marker.txt"] }), { "marker.txt": marker });
    const store = jsonBlock(r.html, "file-store") as Record<string, string>;
    expect(store["marker.txt"]).toBe(marker);
    expect(bundleTag(r.html)).toContain("mountComments");
  });
});

describe("testResults section", () => {
  const section = (html: string) => html.match(/<h2[^>]*>Kết quả test<\/h2>|<h2[^>]*>Test results<\/h2>/);

  test("is absent when the manifest has no testResults", () => {
    const r = render(manifest());
    expect(section(r.html)).toBeNull();
    expect(r.warnings).toEqual([]);
  });

  test("renders last, after the flows section, with the counts", () => {
    const r = render(manifest({
      lang: "en",
      pseudocode: [{ title: "A flow", code: "do it" }],
      testResults: { ...passingRun, files: [] },
    }));
    expect(r.warnings).toEqual([]);
    const main = r.html.indexOf("<main");
    const flows = r.html.indexOf(">Flows<", main);
    const tests = r.html.indexOf(">Test results</h2>", main);
    expect(flows).toBeGreaterThan(-1);
    expect(tests).toBeGreaterThan(flows);
    expect(r.html).toContain("10/10 passed");
    // the last section in <main>
    const mainEnd = r.html.indexOf("</main>");
    expect(r.html.lastIndexOf("<section", mainEnd)).toBeLessThan(tests);
    expect(r.html.slice(tests, mainEnd)).not.toContain("<section");
  });

  test("uses the fail tone when a test failed", () => {
    const r = render(manifest({
      testResults: { ...passingRun, passed: 9, total: 10, failed: [{ name: "x", message: "boom" }], files: [] },
    }));
    expect(r.html).toContain('class="tr-chip tr-fail ');
    expect(r.html).toContain("boom");
  });

  test("notRun shows the reason and no counts", () => {
    const r = render(manifest({ lang: "en", testResults: { notRun: "no runner in this repo", files: [] } }));
    expect(r.warnings).toEqual([]);
    expect(r.html).toContain("no runner in this repo");
    // `.tr-pass` also appears in the template's stylesheet, so look for the chip element itself.
    expect(r.html).not.toContain('class="tr-chip tr-pass ');
    expect(r.html).toContain('class="tr-chip tr-info ');
  });

  test("escapes HTML in test names and messages", () => {
    const r = render(manifest({
      testResults: { ...passingRun, passed: 0, total: 1, failed: [{ name: "<b>n</b>", message: "<i>m</i>" }], files: [] },
    }));
    expect(r.html).toContain("&lt;b&gt;n&lt;/b&gt;");
    expect(r.html).not.toContain("<b>n</b>");
  });

  test("a spec path becomes a ref and its file is embedded", () => {
    const body = "describe('x', () => {});\n";
    const r = render(
      manifest({ testResults: { ...passingRun, files: [{ path: "a/x.spec.ts", tests: [goodTest] }] } }),
      { "a/x.spec.ts": body },
    );
    expect(r.warnings).toEqual([]);
    expect(r.html).toContain('data-path="a/x.spec.ts"');
    expect((jsonBlock(r.html, "file-store") as Record<string, string>)["a/x.spec.ts"]).toBe(body);
  });
});

describe("testResults warnings", () => {
  const warn = (tr: Record<string, unknown>, files: Record<string, string> = {}) =>
    render(manifest({ testResults: tr }), files).warnings.join("\n");

  test("passed above total", () => {
    expect(warn({ ...passingRun, passed: 11, total: 10 })).toContain("passed (11) is more than total (10)");
  });

  test("failed tests listed while the counts say all passed", () => {
    expect(warn({ ...passingRun, failed: [{ name: "x", message: "m" }] })).toContain("counts say every test passed");
  });

  test("a failed test without a message", () => {
    expect(warn({ ...passingRun, passed: 9, failed: [{ name: "x", message: "" }] })).toContain("needs a name and its failure message");
  });

  test("an unknown scope", () => {
    expect(warn({ ...passingRun, scope: "everything" })).toContain("scope must be full, package, or related");
  });

  test("missing command and scopeNote", () => {
    const w = warn({ ...passingRun, command: "", scopeNote: "" });
    expect(w).toContain("missing command");
    expect(w).toContain("missing scopeNote");
  });

  test("notRun without a reason", () => {
    expect(warn({ notRun: "  " })).toContain("notRun needs a reason");
  });

  test("a test with no behavior", () => {
    const w = warn({ ...passingRun, files: [{ path: "x.ts", tests: [{ kind: "added", name: "t", behavior: "" }] }] }, { "x.ts": "" });
    expect(w).toContain('test "t" has no behavior');
  });

  test("a test with a bad kind", () => {
    const w = warn({ ...passingRun, files: [{ path: "x.ts", tests: [{ ...goodTest, kind: "removed" }] }] }, { "x.ts": "" });
    expect(w).toContain("needs kind added or modified");
  });

  test("a spec that cannot be read", () => {
    const r = render(manifest({ testResults: { ...passingRun, files: [{ path: "gone.spec.ts", tests: [goodTest] }] } }));
    expect(r.warnings.join("\n")).toContain('spec "gone.spec.ts" cannot be read');
  });

  test("an earlier run is checked like the main run", () => {
    const w = warn({ ...passingRun, earlier: [{ label: "first", passed: 5, total: 3, failed: [] }] });
    expect(w).toContain("testResults.earlier[0]: passed (5) is more than total (3)");
  });

  test("a clean run produces no warning", () => {
    expect(warn({ ...passingRun, files: [{ path: "x.ts", tests: [goodTest] }] }, { "x.ts": "" })).toBe("");
  });
});

describe("manifest checks", () => {
  test("a missing required field exits non-zero and writes nothing", () => {
    const r = render({ title: "T", graph: { nodes: [], edges: [], flows: [] } });
    expect(r.exitCode).not.toBe(0);
    expect(r.html).toBe("");
  });

  test("the UI block carries the report name, title and comment strings for the page", () => {
    const r = render(manifest({ lang: "en", title: "My report" }));
    const ui = jsonBlock(r.html, "nsx-ui") as { name: string; title: string; comments: Record<string, string> };
    expect(ui.name).toBe("r");
    expect(ui.title).toBe("My report");
    expect(ui.comments.copy).toBe("Copy comments");
    expect(ui.comments.list).toBe("Comments");
  });

  test("Vietnamese is the default language", () => {
    const ui = jsonBlock(render(manifest()).html, "nsx-ui") as { comments: Record<string, string> };
    expect(ui.comments.copy).toBe("Sao chép bình luận");
  });

  test("a title with HTML is escaped in the page head and heading", () => {
    const r = render(manifest({ title: "<b>T</b> & more" }));
    expect(r.exitCode).toBe(0);
    expect(r.html).toContain("<title>&lt;b&gt;T&lt;/b&gt; &amp; more</title>");
    expect(r.html).toContain('<h1 class="text-2xl font-semibold tracking-tight wrap-anywhere md:text-3xl">&lt;b&gt;T&lt;/b&gt; &amp; more</h1>');
    expect(r.html).not.toContain("<h1 class=\"text-2xl font-semibold tracking-tight wrap-anywhere md:text-3xl\"><b>T</b>");
  });
});

/** Run any CLI command in a scratch directory. */
function cli(args: string[], m?: Record<string, unknown>) {
  const dir = join(work, `case-${++n}`);
  mkdirSync(join(dir, ".ns-explain"), { recursive: true });
  if (m) writeFileSync(join(dir, ".ns-explain", "r.json"), JSON.stringify(m));
  const run = Bun.spawnSync(["bun", CLI, ...args], { cwd: dir, stderr: "pipe", stdout: "pipe" });
  return { stdout: run.stdout.toString(), stderr: run.stderr.toString(), exitCode: run.exitCode ?? -1 };
}

describe("templates", () => {
  test("an unknown template exits 2 and lists the valid ids", () => {
    const r = cli(["render", ".ns-explain/r.json"], manifest({ template: "nope" }));
    expect(r.exitCode).toBe(2);
    expect(r.stderr).toContain('unknown template "nope"');
    expect(r.stderr).toContain("reviewer");
    expect(r.stderr).toContain("planner");
  });

  test("a manifest without template renders as the reviewer", () => {
    const r = render(manifest({ lang: "en", lenses: { structural: "<p>s</p>" } }));
    expect(r.exitCode).toBe(0);
    expect(r.html).toContain(">Features affected<");
    expect(r.html).toContain(">Structural<");
  });

  test("should omit a lens heading when a change has no text for that lens", () => {
    const r = render(manifest({ lang: "en", lenses: { creational: "  ", structural: "<p>s</p>" } }));
    expect(r.exitCode).toBe(0);
    expect(r.html).toContain(">Structural<");
    expect(r.html).not.toContain(">Creational<");
    expect(r.html).not.toContain(">Behavioral<");
  });

  test("Vietnamese renders the lens headings in Vietnamese", () => {
    const r = render(manifest({
      lang: "vi",
      lenses: { creational: "<p>c</p>", structural: "<p>s</p>", behavioral: "<p>b</p>" },
    }));
    expect(r.exitCode).toBe(0);
    expect(r.html).toContain(">Khởi tạo<");
    expect(r.html).toContain(">Cấu trúc<");
    expect(r.html).toContain(">Hành vi<");
    expect(r.html).not.toContain(">Creational<");
  });

  test("an interactive element in prose is not wrapped twice", () => {
    const r = render(manifest({
      lang: "en",
      oneLiner: "The cache opens <a href='/x'>cache</a> or <button>cache</button>.",
      concepts: [{ term: "cache", explain: "Stored data kept nearby." }],
    }));
    expect(r.exitCode).toBe(0);
    expect(r.warnings).toEqual([]);
    expect(r.html).toContain("<a href='/x'>cache</a>");
    expect(r.html).toContain("<button>cache</button>");
    expect(r.html).toContain("The <span class=\"term\"");
  });

  test("template reviewer renders the same page as no template", () => {
    const a = render(manifest({ lang: "en" })).html;
    const b = render(manifest({ lang: "en", template: "reviewer" })).html;
    expect(b).toBe(a);
  });

  test("`templates` lists reviewer and planner with a summary", () => {
    const r = cli(["templates"]);
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain("reviewer");
    expect(r.stdout).toContain("planner");
    expect(r.stdout).toContain("Lên kế hoạch: yêu cầu");
  });

  test("bare `playbook` lists the templates and prints no rules", () => {
    const r = cli(["playbook"]);
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain("reviewer");
    expect(r.stdout).toContain("planner");
    expect(r.stdout).not.toContain("# ns-explain artifact playbook");
  });

  test("`playbook reviewer` prints the shared rules and the reviewer schema", () => {
    const r = cli(["playbook", "reviewer"]);
    expect(r.exitCode).toBe(0);
    const shared = r.stdout.indexOf("# ns-explain artifact playbook");
    const reviewer = r.stdout.indexOf("# Reviewer template");
    expect(shared).toBeGreaterThan(-1);
    expect(reviewer).toBeGreaterThan(shared);
    expect(r.stdout).toContain("## Naming components in prose");
    expect(r.stdout).toContain("## Manifest schema");
    expect(r.stdout).toContain("## Answers");
  });

  test("`playbook` with an unknown template exits 2", () => {
    const r = cli(["playbook", "nope"]);
    expect(r.exitCode).toBe(2);
    expect(r.stderr).toContain("reviewer");
  });

  test("`tasks` rejects a reviewer manifest", () => {
    const r = cli(["tasks", ".ns-explain/r.json"], manifest());
    expect(r.exitCode).toBe(2);
    expect(r.stderr).toContain("only planner manifests have steps");
  });
});

function withoutGraph(extra: Record<string, unknown> = {}): Record<string, unknown> {
  const m = manifest(extra);
  delete m.graph;
  return m;
}

describe("reviewer cases", () => {
  test("an unknown case exits 2 and writes no html", () => {
    const dir = join(work, `case-${++n}`);
    mkdirSync(join(dir, ".ns-explain"), { recursive: true });
    writeFileSync(join(dir, ".ns-explain", "r.json"), JSON.stringify(manifest({ case: "nope" })));
    const run = Bun.spawnSync(["bun", CLI, "render", ".ns-explain/r.json"], { cwd: dir, stderr: "pipe", stdout: "pipe" });
    expect(run.exitCode).toBe(2);
    expect(run.stderr.toString()).toContain('unknown case "nope"');
    expect(run.stderr.toString()).toContain("change, review, fault, map, wording");
    expect(existsSync(join(dir, ".ns-explain", "r.html"))).toBe(false);
  });

  test("a case name from Object.prototype is rejected", () => {
    const dir = join(work, `case-${++n}`);
    mkdirSync(join(dir, ".ns-explain"), { recursive: true });
    writeFileSync(join(dir, ".ns-explain", "r.json"), JSON.stringify(manifest({ case: "toString" })));
    const run = Bun.spawnSync(["bun", CLI, "render", ".ns-explain/r.json"], { cwd: dir, stderr: "pipe", stdout: "pipe" });
    expect(run.exitCode).toBe(2);
    expect(run.stderr.toString()).toContain('unknown case "toString"');
    expect(existsSync(join(dir, ".ns-explain", "r.html"))).toBe(false);
  });

  test("change without graph exits 2 and writes nothing", () => {
    const r = render(withoutGraph());
    expect(r.exitCode).toBe(2);
    expect(r.html).toBe("");
  });

  test("fault shows the cause and hides the feature tree", () => {
    const r = render(manifest({
      case: "fault",
      lang: "vi",
      plainTerms: "<p>Nút lưu báo lỗi.</p>",
      lenses: {
        structural: "<p>Nút gọi máy chủ.</p>",
        behavioral: "<p>Kết quả sai là lỗi. Kết quả đúng là đã lưu.</p>",
      },
      pseudocode: [{ title: "Lưu", code: "khi bấm lưu" }],
    }));
    expect(r.exitCode).toBe(0);
    expect(r.warnings).toEqual([]);
    expect(r.html).toContain("Nói cho dễ hiểu");
    expect(r.html).toContain(">Cấu trúc<");
    expect(r.html).toContain(">Hành vi<");
    expect(r.html).toContain(">Luồng chạy<");
    expect(r.html).not.toContain("Tính năng bị ảnh hưởng");
    expect(r.html).not.toContain(">Khởi tạo<");
  });

  test("fault without behavioral warns and omits that section", () => {
    const r = render(manifest({
      case: "fault",
      lang: "en",
      plainTerms: "<p>Save fails.</p>",
      lenses: { structural: "<p>The button calls the server.</p>" },
    }));
    expect(r.exitCode).toBe(0);
    expect(r.warnings.join("\n")).toContain("lenses.behavioral");
    expect(r.html).not.toContain(">Behavioral<");
    expect(r.html).toContain(">Structural<");
  });

  test("map shows who talks to whom and hides the other lenses", () => {
    const r = render(manifest({
      case: "map",
      lang: "en",
      plainTerms: "<p>The page loads orders.</p>",
      lenses: { structural: "<p>The page asks the store.</p>" },
      pseudocode: [{ title: "Load", code: "when the page opens" }],
    }));
    expect(r.exitCode).toBe(0);
    expect(r.warnings).toEqual([]);
    expect(r.html).toContain(">In plain terms<");
    expect(r.html).toContain(">Structural<");
    expect(r.html).toContain(">Flows<");
    expect(r.html).not.toContain(">Features affected<");
    expect(r.html).not.toContain(">Creational<");
    expect(r.html).not.toContain(">Behavioral<");
  });

  test("map without structural warns", () => {
    const r = render(manifest({
      case: "map",
      plainTerms: "<p>The page loads.</p>",
    }));
    expect(r.exitCode).toBe(0);
    expect(r.warnings.join("\n")).toContain("lenses.structural");
  });

  test("wording without graph exits 0 and shows the edit", () => {
    const r = render(withoutGraph({
      case: "wording",
      lang: "vi",
      plainTerms: "<p>Câu mới ngắn hơn.</p>",
      edits: [{ before: "câu cũ dài", after: "câu mới", rule: "câu ngắn" }],
    }));
    expect(r.exitCode).toBe(0);
    expect(r.warnings).toEqual([]);
    expect(r.html).toContain('data-nsx-field="edits"');
    expect(r.html).toContain("câu cũ dài");
    expect(r.html).toContain("câu mới");
    expect(r.html).toContain("Sửa câu chữ");
    expect(r.html).toContain("Nói cho dễ hiểu");
    expect(r.html).not.toContain(">Sơ đồ<");
    expect(r.html).not.toContain(">Khởi tạo<");
  });

  test("wording shows each rule and no creational heading", () => {
    const r = render(withoutGraph({
      case: "wording",
      lang: "en",
      plainTerms: "<p>Two sentences change.</p>",
      edits: [
        { before: "old one", after: "new one", rule: "rule one" },
        { before: "old two", after: "new two", rule: "rule two" },
      ],
    }));
    expect(r.exitCode).toBe(0);
    expect(r.html).toContain("rule one");
    expect(r.html).toContain("rule two");
    expect(r.html).toContain(">Edits<");
    expect(r.html).not.toContain(">Creational<");
  });

  test("wording warns when creational is filled", () => {
    const r = render(withoutGraph({
      case: "wording",
      plainTerms: "<p>The sentence is shorter.</p>",
      lenses: { creational: "<p>An object is born.</p>" },
      edits: [{ before: "old sentence", after: "new sentence", rule: "short sentences" }],
    }));
    expect(r.exitCode).toBe(0);
    expect(r.warnings.join("\n")).toContain("lenses.creational is not in this case");
    expect(r.html).not.toContain(">Creational<");
  });

  test("`playbook reviewer` prints every case row", () => {
    const r = cli(["playbook", "reviewer"]);
    expect(r.exitCode).toBe(0);
    for (const id of ["change", "review", "fault", "map", "wording"])
      expect(r.stdout).toContain(`\`${id}\``);
  });
});

describe("reviewer case review", () => {
  const review = {
    read: { full: ["a.ts"], partly: [], notRead: ["test/"] },
    claims: [{ claim: "Only the owner can export.", holds: "no", proof: "No owner check.", path: "a.ts", line: 1 }],
    findings: [{
      title: "Anyone can download", severity: "high", status: "proven", path: "src/routes.ts", line: 1,
      scenario: "A visitor opens /download/42.",
      evidence: "Followed the route: no owner check.", fix: "Check the owner.",
    }],
    beforeMerge: ["Merge the owner check first."],
  };
  const reviewManifest = (extra: Record<string, unknown> = {}) =>
    withoutGraph({ case: "review", lang: "en", plainTerms: "<p>Someone downloads an order.</p>", review, ...extra });
  const files = { "a.ts": "body-of-the-claim-file", "src/routes.ts": "body-of-the-finding-file" };

  test("should show findings, claims, merge steps and what was read when the case is review", () => {
    const r = render(reviewManifest(), files);
    expect(r.exitCode).toBe(0);
    expect(r.warnings).toEqual([]);
    for (const shown of [
      "Anyone can download", "A visitor opens /download/42.", "Check the owner.", "Followed the route: no owner check.", "Only the owner can export.",
      "Does not hold", "Proven", "Merge the owner check first.", "Not read", 'data-nsx-field="review.findings[0]"',
      'data-path="src/routes.ts"',
    ]) expect(r.html).toContain(shown);
    for (const body of Object.values(files)) expect(r.html).toContain(body);
  });

  test("should warn when a finding has no scenario, no path, or an unknown status", () => {
    const r = render(reviewManifest({
      review: { ...review, findings: [{ title: "t", severity: "low", status: "maybe" }] },
    }), files);
    expect(r.exitCode).toBe(0);
    const warnings = r.warnings.join("\n");
    expect(warnings).toContain("review.findings[0]: missing scenario");
    expect(warnings).toContain("review.findings[0]: missing path");
    expect(warnings).toContain("review.findings[0]: missing evidence");
    expect(warnings).toContain('status must be proven or suspected (got "maybe")');
  });

  test("should accept an empty findings list as an answer", () => {
    const r = render(reviewManifest({ review: { ...review, findings: [] } }), files);
    expect(r.warnings).toEqual([]);
    expect(r.html).toContain("No fault found.");
  });

  test("should warn when a review page has no review", () => {
    const r = render(reviewManifest({ review: undefined }), files);
    expect(r.warnings.join("\n")).toContain("case review: missing review");
  });

  test("should warn when another case carries a review", () => {
    const r = render(manifest({ lang: "en", review }), files);
    expect(r.warnings.join("\n")).toContain("review is not in this case");
    expect(r.html).not.toContain("Anyone can download");
  });
});

describe("rules of a repository", () => {
  const playbook = (rules?: string) => {
    const dir = join(work, `case-${++n}`);
    mkdirSync(join(dir, ".ns-explain"), { recursive: true });
    mkdirSync(join(dir, ".git"));
    mkdirSync(join(dir, "home"));
    if (rules != null) writeFileSync(join(dir, ".ns-explain", "rules.md"), rules);
    const run = Bun.spawnSync(["bun", CLI, "playbook", "reviewer"], {
      cwd: dir, stderr: "pipe", stdout: "pipe", env: { ...process.env, HOME: join(dir, "home") },
    });
    // The empty glossary block names the folder of this case.
    return { out: run.stdout.toString().replaceAll(dir, "<dir>").replaceAll("/private<dir>", "<dir>"), exitCode: run.exitCode };
  };

  test("should print the repository rules last when the repository has them", () => {
    const r = playbook("- Run the route check after you add a route.\n");
    expect(r.exitCode).toBe(0);
    expect(r.out).toEndWith("# Rules of this repository\n\n- Run the route check after you add a route.\n");
  });

  test("should print nothing more when the repository has no rules", () => {
    const without = playbook();
    expect(without.exitCode).toBe(0);
    expect(without.out).not.toContain("# Rules of this repository\n\n-");
    expect(playbook("x").out.startsWith(without.out)).toBe(true);
    expect(playbook("  \n").out).toBe(without.out);
  });
});

describe("secrets stay out of the page", () => {
  // Built at run time, so no key text sits in the repository.
  const header = ["-----BEGIN", "RSA", "PRIVATE", "KEY-----"].join(" ");
  const fakeKey = `${header}\nTHIS-IS-NOT-A-KEY-only-a-test-value\n`;
  const tree = (path: string, diff: string) => [{
    label: "sign-in",
    changes: [{
      kind: "added", text: "a key",
      behavior: { cases: [{ trigger: "When the key is loaded.", beforeState: "none", after: "The key is used." }] },
      hunks: [{ path, diff, explain: "Adds a key." }],
    }],
  }];

  test("should not embed a file that holds a private key", () => {
    const r = render(manifest({ lang: "en", files: ["deploy.pem", "a.ts"] }), {
      "deploy.pem": fakeKey,
      "a.ts": "body-of-the-plain-file",
    });
    expect(r.exitCode).toBe(0);
    expect(r.warnings).toContain("deploy.pem: not embedded — it holds a private key");
    expect(r.html).toContain("body-of-the-plain-file");
    expect(r.html).not.toContain("only-a-test-value");
  });

  test("should not embed an environment file but should embed its example", () => {
    const r = render(manifest({ lang: "en", files: [".env", ".env.example"] }), {
      ".env": "VALUE=only-a-test-value",
      ".env.example": "VALUE=body-of-the-example",
    });
    expect(r.warnings).toContain(".env: not embedded — it is an environment file");
    expect(r.html).toContain("body-of-the-example");
    expect(r.html).not.toContain("only-a-test-value");
  });

  test("should not embed the login files of common tools", () => {
    const logins = [".netrc", "_netrc", ".pypirc", ".dockercfg"];
    const r = render(manifest({ lang: "en", files: logins }), Object.fromEntries(logins.map((f) => [f, "only-a-test-value"])));
    for (const f of logins) expect(r.warnings).toContain(`${f}: not embedded — it is a login file`);
    expect(r.html).not.toContain("only-a-test-value");
  });

  test("should embed an .npmrc only when it holds no login", () => {
    const files = ["a/.npmrc", "b/.npmrc", "c/.npmrc"];
    const r = render(manifest({ lang: "en", files }), {
      "a/.npmrc": "//registry.example/:_authToken=only-a-test-value",
      "b/.npmrc": "engine-strict=true",
      "c/.npmrc": "//registry.example/:_authToken=${NPM_TOKEN}",
    });
    expect(r.warnings).toEqual(["a/.npmrc: not embedded — it holds a login"]);
    expect(r.html).toContain("engine-strict=true");
    expect(r.html).toContain("${NPM_TOKEN}");
    expect(r.html).not.toContain("only-a-test-value");
  });

  test("should leave out a hunk diff that shows a private key", () => {
    const r = render(manifest({ lang: "en", featureTree: tree("gone.pem", `+${fakeKey}`) }));
    expect(r.exitCode).toBe(0);
    expect(r.warnings.join("\n")).toContain("diff of gone.pem left out — it holds a private key");
    expect(r.html).toContain("Adds a key.");
    expect(r.html).not.toContain("only-a-test-value");
  });

  test("should leave out a diff from the middle of a key file", () => {
    const r = render(manifest({ lang: "en", featureTree: tree("deploy.pem", "+only-a-test-value") }), {
      "deploy.pem": fakeKey,
    });
    expect(r.warnings.join("\n")).toContain("diff of deploy.pem left out");
    expect(r.html).not.toContain("only-a-test-value");
  });
});

describe("data-nsx-field hooks", () => {
  const full = manifest({
    lang: "en",
    featureTree: [{
      label: "orders page",
      changes: [{
        kind: "added", text: "a date filter",
        behavior: { cases: [{ trigger: "When the filter is used.", beforeState: "none", after: "The rows narrow." }] },
        hunks: [{ path: "a.ts", diff: "+ x", explain: "Adds a filter." }],
      }],
    }],
    plainTerms: "<p>Someone opens the page.</p>",
    lenses: { creational: "<p>c</p>", structural: "<p>s</p>", behavioral: "<p>b</p>" },
    pseudocode: [{ title: "A", code: "do a" }, { title: "B", code: "do b" }],
    testResults: { ...passingRun, files: [] },
  });

  test("every reviewer block carries the manifest path it comes from", async () => {
    const r = render(full, { "a.ts": "x" });
    expect(r.exitCode).toBe(0);
    const seen: string[] = [];
    await new HTMLRewriter()
      .on("[data-nsx-field]", { element(el) { seen.push(`${el.tagName}:${el.getAttribute("data-nsx-field")}`); } })
      .transform(new Response(r.html))
      .text();
    expect(seen).toEqual([
      "p:oneLiner",
      "section:evidence",
      "section:plainTerms",
      "section:featureTree",
      "article:featureTree[0].changes[0].behavior.cases[0]",
      "section:lenses.creational",
      "section:lenses.structural",
      "section:lenses.behavioral",
      "section:graph",
      "figure:pseudocode[0]",
      "figure:pseudocode[1]",
      "section:testResults",
    ]);
  });
});

describe("features-only fields stay plain", () => {
  test("warns on identifiers, status codes, and hidden measurements", () => {
    const r = render(manifest({
      lang: "en",
      oneLiner: "OrderFilter returns HTTP 503 after 3 retries.",
      plainTerms: "<p>OrderFilter reads filter.go, gets HTTP 503, and retries 3 times with a 300ms buffer.</p>",
      featureTree: [{
        label: "rows per page",
        changes: [{
          kind: "added", text: "Update OrderFilter",
          behavior: { cases: [{ trigger: "When the rows are used.", beforeState: "none", after: "The rows update." }] },
          hunks: [{ path: "a.ts", diff: "+ x", explain: "Adds a filter." }],
        }],
      }],
    }), { "a.ts": "x" });
    expect(r.exitCode).toBe(0);
    const warnings = r.warnings.join("\n");
    expect(warnings).toContain('oneLiner: "OrderFilter" looks like a PascalCase identifier');
    expect(warnings).toContain('oneLiner: "HTTP 503" looks like a status code');
    expect(warnings).toContain('oneLiner: "3 retries" looks like an internal count or duration');
    expect(warnings).toContain('plainTerms: "filter.go" looks like a file name');
    expect(warnings).toContain('plainTerms: "OrderFilter" looks like a PascalCase identifier');
    expect(warnings).toContain('plainTerms: "HTTP 503" looks like a status code');
    expect(warnings).toContain('plainTerms: "503" looks like a status code');
    expect(warnings).toContain('plainTerms: "retries 3" looks like an internal count or duration');
    expect(warnings).toContain('plainTerms: "300ms" looks like an internal duration');
    expect(warnings).toContain('featureTree: "OrderFilter" looks like a PascalCase identifier');
  });

  test("allows a number shown on screen or a wait with a message", () => {
    const r = render(manifest({
      lang: "en",
      plainTerms: "<p>The page shows 50 orders. While the page waits, the screen says it will take at most 30 seconds.</p>",
    }));
    expect(r.warnings).toEqual([]);
  });
});

describe("code-reader part", () => {
  const page = (lang: string) => render(manifest({
    lang,
    plainTerms: "<p>The page now shows more rows.</p>",
    featureTree: [{
      label: "orders page",
      changes: [{
        kind: "added", text: "more rows",
        behavior: { cases: [{ trigger: "When the page opens.", beforeState: "none", after: "More rows show." }] },
        hunks: [{ path: "a.ts", diff: "+ const rows = 1;", explain: "Shows more rows." }],
      }],
    }],
    lenses: { structural: "<p><span class=\"ref\" data-path=\"a.ts\" data-line=\"1\" data-desc=\"Shows rows.\">rows</span> asks the list.</p>" },
    pseudocode: [{ title: "Load", code: "show rows" }],
  }), { "a.ts": "const rows = 1;\n" });

  test("groups the feature tree, lenses, diagram, and flows under the Vietnamese heading", () => {
    const r = page("vi");
    expect(r.warnings).toEqual([]);
    expect(r.html).toContain("Phần cho người đọc code");
    const start = r.html.indexOf('data-nsx-group="code-readers"');
    const group = r.html.slice(start, r.html.indexOf("</main>", start));
    expect(group).toContain("Tính năng bị ảnh hưởng");
    expect(group).toContain(">Cấu trúc<");
    expect(group).toContain(">Sơ đồ<");
    expect(group).toContain(">Luồng chạy<");
    expect(r.html.indexOf(">Nói cho dễ hiểu<")).toBeLessThan(start);
  });

  test("uses the English heading when the page is in English", () => {
    const r = page("en");
    expect(r.warnings).toEqual([]);
    expect(r.html).toContain("For readers of code");
  });
});

describe("end-to-end flow", () => {
  const files = { "orders/loader.ts": "export function loadOrders() {}\n" };
  const flow = {
    title: "Tải danh sách đơn",
    steps: [
      { plain: "Người dùng mở trang đơn hàng.", change: "same" },
      {
        plain: "Trang chờ máy chủ rồi thử lại.",
        trigger: "Khi máy chủ bận, trang chờ rồi thử lại.",
        detail: "<p><span class=\"ref\" tabindex=\"0\" data-path=\"orders/loader.ts\" data-line=\"1\" data-desc=\"Tải một trang đơn từ máy chủ.\">loadOrders</span> thử lại 3 lần, chờ 300 ms, khi gặp 503.</p>",
        terms: [
          { term: "503", explain: "Máy chủ báo đang quá tải." },
          { term: "bộ đệm", explain: "Khoảng chờ ngắn giữa hai lần thử." },
        ],
        change: "modified",
        before: "Trước đây trang báo lỗi ngay.",
        branch: "retry",
      },
      { plain: "Nếu vẫn lỗi, trang báo không tải được đơn.", branch: "error" },
      { plain: "Người dùng thấy danh sách đơn." },
    ],
    untraced: ["Chưa lần theo phần vẽ bảng ở giao diện."],
  };

  test("shows the whole journey with plain steps, expandable technical detail, terms, and branches", () => {
    const r = render(manifest({
      lang: "vi",
      plainTerms: "<p>Người dùng thấy danh sách đơn.</p>",
      featureTree: [{
        label: "trang đơn hàng",
        changes: [{
          kind: "added", text: "tải đơn",
          behavior: { cases: [{ trigger: "Khi trang mở.", beforeState: "none", after: "Trang tải danh sách đơn." }] },
          hunks: [{ path: "orders/loader.ts", diff: "+ export function loadOrders() {}", explain: "Tải danh sách đơn." }],
        }],
      }],
      endToEndFlows: [flow],
    }), files);
    expect(r.exitCode).toBe(0);
    expect(r.warnings).toEqual([]);
    expect(r.html).toContain('id="sec-endToEndFlows"');
    expect(r.html).toContain(">Luồng từ đầu đến cuối<");
    expect(r.html).toContain(">Tải danh sách đơn<");
    expect(r.html).toContain("Người dùng mở trang đơn hàng.");
    expect(r.html).toContain("Trang chờ máy chủ rồi thử lại.");
    expect(r.html).toContain("Chi tiết kỹ thuật");
    expect(r.html).toContain("<details class=\"nsx-j-detail\">");
    expect(r.html).not.toContain("<details class=\"nsx-j-detail\" open");
    expect(r.html).toContain("<dt>503</dt><dd>Máy chủ báo đang quá tải.</dd>");
    expect(r.html).toContain("<dt>bộ đệm</dt><dd>Khoảng chờ ngắn giữa hai lần thử.</dd>");
    expect(r.html).toContain("Thay đổi · Sửa");
    expect(r.html).toContain('Trước đây trang báo lỗi ngay.');
    expect(r.html).toContain("nsx-ba-sides");
    expect(r.html).toContain("Thử lại");
    expect(r.html).toContain("Lỗi");
    expect(r.html).toContain("Chưa lần theo:");
    expect(r.html).toContain("Chưa lần theo phần vẽ bảng ở giao diện.");
    expect(r.html).toContain('data-path="orders/loader.ts"');
    expect((jsonBlock(r.html, "file-store") as Record<string, string>)["orders/loader.ts"]).toBe(files["orders/loader.ts"]);
    expect(r.html.indexOf(">Nói cho dễ hiểu<")).toBeLessThan(r.html.indexOf(">Luồng từ đầu đến cuối<"));
    expect(r.html.indexOf(">Luồng từ đầu đến cuối<")).toBeLessThan(r.html.indexOf('data-nsx-group="code-readers"'));
  });

  test("plain fields warn on identifiers, status codes, and hidden values while technical detail may keep them", () => {
    const r = render(manifest({
      lang: "en",
      endToEndFlows: [{
        title: "OrderFilter load",
        steps: [
          { plain: "", change: "modified" },
          {
            plain: "Uses OrderFilter at 503.",
            detail: "<p>Retries 3 times; 503.</p>",
          },
          {
            plain: "The page waits.",
            change: "removed",
            before: "Before it did not wait.",
            detail: "<p>Calls <span class=\"ref\" data-path=\"orders/loader.ts\" data-line=\"1\" data-desc=\"Loads orders.\">loadOrders</span>.</p>",
            terms: [{ term: "retry", explain: "" }],
          },
        ],
        untraced: ["Calls loadOrders next."],
      }],
    }), files);
    expect(r.exitCode).toBe(0);
    const warnings = r.warnings.join("\n");
    expect(warnings).toContain('endToEndFlows[0].title: "OrderFilter" looks like a PascalCase identifier');
    expect(warnings).toContain("endToEndFlows[0].steps[0]: missing plain");
    expect(warnings).toContain("endToEndFlows[0].steps[0]: touched step needs before");
    expect(warnings).toContain('endToEndFlows[0].steps[1].plain: "OrderFilter" looks like a PascalCase identifier');
    expect(warnings).toContain('endToEndFlows[0].steps[1].plain: "503" looks like a status code');
    expect(warnings).toContain("endToEndFlows[0].steps[1]: detail needs terms");
    expect(warnings).toContain("endToEndFlows[0].steps[2].terms[0]: missing explain");
    expect(warnings).toContain('endToEndFlows[0].untraced[0]: "loadOrders" looks like a camelCase identifier');

    const clean = render(manifest({
      lang: "en",
      endToEndFlows: [{
        title: "Load orders",
        steps: [{
          plain: "The page waits for the server.",
          detail: "<p>Retries 3 times before 503.</p>",
          terms: [{ term: "503", explain: "The server says it is busy." }, { term: "retry", explain: "Try again." }],
        }],
      }],
    }));
    expect(clean.warnings).toEqual([]);
  });

  test("renders one block per flow and keeps the section only in the change case", () => {
    const two = render(manifest({
      lang: "vi",
      endToEndFlows: [
        { title: "Tải danh sách đơn", steps: [{ plain: "Người dùng mở trang đơn hàng." }] },
        { title: "Lọc đơn theo ngày", steps: [{ plain: "Người dùng chọn một ngày." }] },
      ],
    }));
    expect(two.warnings).toEqual([]);
    expect(two.html).toContain('data-nsx-field="endToEndFlows[0]"');
    expect(two.html).toContain('data-nsx-field="endToEndFlows[1]"');
    expect(two.html).toContain(">Tải danh sách đơn<");
    expect(two.html).toContain(">Lọc đơn theo ngày<");

    const fault = render(manifest({
      case: "fault",
      lang: "en",
      plainTerms: "<p>Save fails.</p>",
      lenses: { structural: "<p>The button calls the server.</p>", behavioral: "<p>The save fails.</p>" },
      endToEndFlows: [{ title: "Save", steps: [{ plain: "The person saves." }] }],
    }));
    expect(fault.warnings.join("\n")).toContain("endToEndFlows is not in this case");
    expect(fault.html).not.toContain('id="sec-endToEndFlows"');
  });
});

describe("components", () => {
  const files = {
    "orders/filter.ts": "export const PAGE_SIZE = 10;\nexport function pageOfOrders() {}\nexport function hasMore() {}\n",
    "orders/page.ts": "export function renderPage() {}\n",
  };
  const graph = {
    nodes: [
      { id: "page", label: "renderPage", kind: "function", path: "orders/page.ts", line: 1, change: "same" },
      { id: "handler", label: "pageOfOrders", kind: "function", path: "orders/filter.ts", line: 2, change: "modified" },
      { id: "hasMore", label: "hasMore", kind: "function", path: "orders/filter.ts", line: 3, change: "modified" },
    ],
    edges: [],
    flows: [],
  };
  const flows = [{
    title: "Xem một trang đơn hàng",
    steps: [
      { plain: "Người dùng mở trang đơn hàng." },
      { plain: "Trang hỏi máy chủ một trang đơn.", change: "same" },
    ],
  }];
  const components = [
    {
      id: "page", name: "orders page",
      what: "The screen where someone opens the list of orders.",
      receives: "A request to open the page and one page of orders.",
      handsOn: "The list of orders shown on the screen, or an error sentence.",
      talksTo: ["handler"], change: "same", flowSteps: [{ flow: 0, step: 0 }, { flow: 0, step: 1 }],
      graphNodes: ["page"],
      detail: "<p>Renders the rows through <span class=\"ref\" tabindex=\"0\" data-path=\"orders/page.ts\" data-line=\"1\" data-desc=\"Draws the orders page.\">renderPage</span>.</p>",
      terms: [{ term: "renderPage", explain: "The part that draws the orders page." }],
      untraced: ["The code that draws each order row was not traced."],
    },
    {
      id: "handler", name: "orders request handler",
      what: "Takes a request for one page of orders from the page and asks for that page.",
      receives: "A request for one page of orders from the page.",
      handsOn: "The rows of that page and whether another page is waiting.",
      talksTo: ["page", "filter"], change: "modified",
      before: "Before, the handler kept ten orders per page.",
      flowSteps: [{ flow: 0, step: 1 }], graphNodes: ["handler", "hasMore"],
      detail: "<p><span class=\"ref\" tabindex=\"0\" data-path=\"orders/filter.ts\" data-line=\"2\" data-desc=\"Cuts one page.\">pageOfOrders</span> calls <span class=\"ref\" tabindex=\"0\" data-path=\"orders/filter.ts\" data-line=\"3\" data-desc=\"Tells whether another page is waiting.\">hasMore</span>.</p>",
      terms: [
        { term: "pageOfOrders", explain: "The part that cuts one page of orders." },
        { term: "hasMore", explain: "A yes or no value that tells whether another page is waiting." },
      ],
    },
    {
      id: "filter", name: "page cutter",
      what: "Cuts the full list of orders into one page of rows.",
      receives: "The full list of orders and the page number to show.",
      handsOn: "Only the orders that belong to that page.",
      talksTo: ["handler"], change: "modified", before: "Before, the cutter kept ten orders per page.",
      flowSteps: [{ flow: 0, step: 1 }], graphNodes: ["handler"],
      detail: "<p><span class=\"ref\" tabindex=\"0\" data-path=\"orders/filter.ts\" data-line=\"2\" data-desc=\"Cuts one page.\">pageOfOrders</span> reads <span class=\"ref\" tabindex=\"0\" data-path=\"orders/filter.ts\" data-line=\"1\" data-desc=\"How many rows one page holds.\">PAGE_SIZE</span>.</p>",
      terms: [{ term: "PAGE_SIZE", explain: "How many rows one page holds." }],
    },
    {
      id: "bank", name: "payment service", external: true,
      what: "A service outside this program that takes payments.",
      receives: "A payment request from the handler.",
      handsOn: "A yes or no answer about the payment.",
      talksTo: ["handler"], change: "same", flowSteps: [{ flow: 0, step: 1 }], graphNodes: [],
      detail: "<p>The handler waits for an answer before it shows the orders.</p>",
      terms: [{ term: "payment", explain: "Money sent for an order." }],
      untraced: ["The payment service itself was not traced."],
    },
  ];
  const manifestWith = (extra: Record<string, unknown> = {}) => manifest({
    lang: "en",
    graph,
    endToEndFlows: flows,
    components,
    ...extra,
  });

  test("shows each component in plain words with links, expandable detail, external tag, and untraced notes", () => {
    const r = render(manifestWith({ plainTerms: "<p>Someone opens the orders page.</p>" }), files);
    expect(r.exitCode).toBe(0);
    expect(r.warnings).toEqual([]);
    expect(r.html).toContain('id="sec-components"');
    expect(r.html).toContain(">Components<");
    expect(r.html).toContain('id="nsx-comp-page"');
    expect(r.html).toContain('id="nsx-comp-bank"');
    expect(r.html).toContain('data-nsx-field="components[0]"');
    expect(r.html).toContain('data-nsx-field="components[3]"');
    expect(r.html).toContain("orders page");
    expect(r.html).toContain("What it is and does");
    expect(r.html).toContain("Receives");
    expect(r.html).toContain("Hands on");
    expect(r.html).toContain("Talks to");
    expect(r.html).toContain("External");
    expect(r.html).toContain('href="#nsx-comp-handler"');
    expect(r.html).toContain('href="#nsx-flow-0-step-1"');
    expect(r.html).toContain('id="nsx-flow-0-step-1"');
    expect(r.html).toContain('data-graph-node="hasMore"');
    expect(r.html).toContain("nsx-j-step-components");
    expect(r.html).toContain('href="#nsx-comp-page"');
    expect(r.html).toContain("Before:</span> Before, the handler kept ten orders per page.");
    expect(r.html).toContain("Changed · Modified");
    expect(r.html).toContain("Not traced:");
    expect(r.html).toContain("The code that draws each order row was not traced.");
    expect(r.html).toContain('<details class="nsx-j-detail nsx-comp-detail">');
    expect(r.html).toContain("Technical detail");
    expect(r.html).toContain("<dt>hasMore</dt><dd>A yes or no value that tells whether another page is waiting.</dd>");
    const store = jsonBlock(r.html, "file-store") as Record<string, string>;
    expect(store["orders/page.ts"]).toBe(files["orders/page.ts"]);
    expect(store["orders/filter.ts"]).toBe(files["orders/filter.ts"]);
    expect(r.html.indexOf('id="sec-endToEndFlows"')).toBeLessThan(r.html.indexOf('id="sec-components"'));
    expect(r.html.indexOf('id="sec-components"')).toBeLessThan(r.html.indexOf('data-nsx-group="code-readers"'));
  });

  test("warns on missing, invalid, and leaky component fields and keeps them out of other cases", () => {
    const r = render(manifest({
      lang: "en",
      endToEndFlows: flows,
      graph: { nodes: [], edges: [], flows: [] },
      components: [{
        id: "x", name: "OrderFilter", what: "", receives: "", handsOn: "",
        external: "yes", talksTo: ["nope"], change: "modified",
        flowSteps: [{ flow: 0, step: 9 }], graphNodes: ["missing"],
        detail: "<p>Does a thing.</p>", untraced: ["Calls loadOrders next."],
      }],
    }), files);
    expect(r.exitCode).toBe(0);
    const warnings = r.warnings.join("\n");
    expect(warnings).toContain("components[0]: missing what");
    expect(warnings).toContain("components[0]: missing receives");
    expect(warnings).toContain("components[0]: missing handsOn");
    expect(warnings).toContain("components[0]: external must be true or false");
    expect(warnings).toContain('components[0].talksTo: "nope" is not a component id');
    expect(warnings).toContain("components[0]: touched component needs before");
    expect(warnings).toContain("components[0]: detail needs terms");
    expect(warnings).toContain('components[0].flowSteps[0]: step 9 is out of range in flow 0');
    expect(warnings).toContain('components[0].graphNodes[0]: "missing" is not a graph node');
    expect(warnings).toContain("components[0].name: \"OrderFilter\" looks like a PascalCase identifier");
    expect(warnings).toContain("components[0].untraced[0]: \"loadOrders\" looks like a camelCase identifier");

    const fault = render(manifest({
      case: "fault",
      lang: "en",
      plainTerms: "<p>Save fails.</p>",
      lenses: { structural: "<p>The button calls the server.</p>", behavioral: "<p>The save fails.</p>" },
      components,
    }), files);
    expect(fault.warnings.join("\n")).toContain("components is not in this case");
    expect(fault.html).not.toContain('id="sec-components"');
  });
});

describe("brand icon", () => {
  test("inlines the original icon as favicon and header logo, offline", () => {
    const r = render(manifest({ lang: "en" }));
    expect(r.exitCode).toBe(0);
    expect(r.warnings).toEqual([]);
    expect(r.html).toContain('<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,');
    expect(r.html).toContain("%230F766E");
    expect(r.html).toContain("%2399F6E4");
    expect(r.html).toContain('class="nsx-brand-icon size-6 shrink-0"');
    expect(r.html.match(/class="nsx-brand-icon/g)?.length).toBe(2);
    expect(r.html).toContain('viewBox="0 0 32 32"');
    expect(r.html).not.toContain('rel="icon" href="http');
    expect(r.html).not.toContain("<link rel=\"icon\" href=\"/");
  });
});

describe("review page wiring", () => {
  test("the page allows same-origin review API calls, carries the send labels, and has no token in a standalone copy", () => {
    const r = render(manifest({ lang: "en" }));
    expect(r.exitCode).toBe(0);
    expect(r.html).toContain("connect-src 'self'");
    expect(r.html).not.toContain('<meta name="nsx-review-token" content=');
    expect(r.html).not.toContain("data-lavish-ui");
    const ui = jsonBlock(r.html, "nsx-ui") as { comments: Record<string, string> };
    expect(ui.comments.send).toBe("Send to agent");
    expect(ui.comments.sent).toBe("Sent");
    expect(ui.comments.replies).toBe("Agent replies");
  });
});

describe("reviewer plan link", () => {
  const step = (id: string, title: string, files: string[], extra: Record<string, unknown> = {}) => ({
    id, title, detail: "", files, dependsOn: [], verify: "bun test", owner: "agent", state: "todo", ...extra,
  });
  const planner = (phases: unknown[]) => JSON.stringify({
    template: "planner", title: "Order plan", oneLiner: "Plan.", status: "in-progress",
    request: { original: "Do it.", summary: "Do it." }, phases,
  });
  const change = (extra: Record<string, unknown> = {}) => manifest({
    lang: "en",
    graph: { nodes: [{ id: "a", label: "A", path: "src/a.ts", line: 1 }], edges: [], flows: [] },
    ...extra,
  });
  const sectionOf = (html: string) => html.match(/<section[^>]*data-nsx-field="plan"[\s\S]*?<\/section>/)?.[0] ?? "";

  test("lists only the plan steps that touch the change and counts them", () => {
    const plan = planner([{ id: "P1", title: "Build", goal: "g", steps: [
      step("T1.1", "Edit A", ["src/a.ts:12"], { state: "done" }),
      step("T1.2", "Edit B", ["src/b.ts"]),
      step("T1.3", "Test C", ["src/a.ts"], { state: "doing" }),
    ] }]);
    const r = render(change({ plan: ".ns-explain/plan.json", testResults: { ...passingRun, files: [] } }), { ".ns-explain/plan.json": plan, "src/a.ts": "const A = 1" });
    expect(r.exitCode).toBe(0);
    expect(r.warnings).toEqual([]);
    const s = sectionOf(r.html);
    expect(s).toContain("Related plan");
    expect(s).toContain("Order plan");
    expect(s).toContain("T1.1");
    expect(s).toContain("T1.3");
    expect(s).not.toContain("T1.2");
    expect(s).toContain("2 / 3 plan steps touch this change");
    expect(s.match(/data-plan-done/g)?.length).toBe(1);
    expect(r.html.indexOf("Related plan")).toBeLessThan(r.html.indexOf("Test results"));
  });

  test("an unreadable plan path warns and renders no section", () => {
    const r = render(change({ plan: ".ns-explain/nope.json" }), { "src/a.ts": "const A = 1" });
    expect(r.exitCode).toBe(0);
    expect(r.warnings).toContain("plan: cannot read .ns-explain/nope.json");
    expect(sectionOf(r.html)).toBe("");
  });

  test("a plan with a dependency cycle warns and renders no section", () => {
    const plan = planner([{ id: "P1", title: "Build", goal: "g", steps: [
      step("T1.1", "A", ["src/a.ts"], { dependsOn: ["T1.2"] }),
      step("T1.2", "B", ["src/a.ts"], { dependsOn: ["T1.1"] }),
    ] }]);
    const r = render(change({ plan: ".ns-explain/plan.json" }), { ".ns-explain/plan.json": plan, "src/a.ts": "const A = 1" });
    expect(r.exitCode).toBe(0);
    expect(r.warnings.some((w) => w.startsWith("plan: cannot be used"))).toBe(true);
    expect(sectionOf(r.html)).toBe("");
  });

  test("a manifest without plan renders no plan section", () => {
    const r = render(change(), { "src/a.ts": "const A = 1" });
    expect(r.exitCode).toBe(0);
    expect(sectionOf(r.html)).toBe("");
    expect(r.html).not.toContain("Related plan");
  });
});
