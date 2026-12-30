// Tests for the newcomer background at the top of an explanation: required with a
// target, everyday fields, terms, first-use abbreviation check, and section order.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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
  work = mkdtempSync(join(tmpdir(), "nsx-background-"));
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
  const commit = (body: string) => {
    writeFileSync(join(dir, "a.ts"), body);
    git("add", "-A");
    git("commit", "-qm", "c");
    return git("rev-parse", "HEAD");
  };
  const render = (manifest: Record<string, unknown>) => {
    mkdirSync(join(dir, ".ns-explain"), { recursive: true });
    const out = join(dir, ".ns-explain", "r.html");
    rmSync(out, { force: true });
    writeFileSync(
      join(dir, ".ns-explain", "r.json"),
      JSON.stringify((() => {
        const body: Record<string, unknown> = {
          title: "T", oneLiner: "One.", lang: "en",
          case: "map",
          lenses: { structural: "<p>The page shows a list.</p>" },
          graph: { nodes: [], edges: [], flows: [] },
          ...manifest,
        };
        if (body.target && !("problem" in manifest)) body.problem = { what: "The old result was wrong.", who: "The people who use the page.", when: "When they open the page.", cause: "The old code chose the old result.", technical: "<p>The code reads the new value.</p>" };
        if (body.target && !("fix" in manifest)) body.fix = { what: "The new result is shown.", why: "This fixes the problem on the page.", technical: "<p>The code reads the new value.</p>" };
if (body.target && !("evidence" in manifest)) body.evidence = [];
        return body;
      })()),
    );
    const run = Bun.spawnSync(["bun", CLI, "render", ".ns-explain/r.json"], { cwd: dir, stdout: "pipe", stderr: "pipe" });
    const err = run.stderr.toString();
    const warnings = err.split("\n").filter((l) => l.startsWith("warning: ")).map((l) => l.slice(9))
      .filter((w) => !w.startsWith("translations."));
    const html = run.exitCode === 0 ? readFileSync(out, "utf8") : "";
    return { exitCode: run.exitCode, err, warnings, html, wrote: existsSync(out) };
  };
  return { commit, render };
}

const background = {
  product: "The orders page is an internal tool for the shop team.",
  users: "Order staff use it during the day to check orders.",
  area: "The part this change touches is how many orders one page lists.",
  problem: "Before, the list showed only a few orders at a time.",
  terms: [
    { term: "orders page", explain: "The screen that lists orders." },
    { term: "CSV", explain: "A simple table file that opens in a spreadsheet." },
  ],
};

describe("newcomer background", () => {
  test("requires background with a target and renders it first with fields and terms", () => {
    const r = repo();
    const base = r.commit("const a = 1;\n");
    const head = r.commit("const a = 2;\n");
    const missing = r.render({ target: { base, head } });
    expect(missing.exitCode).toBe(2);
    expect(missing.wrote).toBe(false);
    expect(missing.err).toContain("background: missing — required for an explanation with a target");

    const page = r.render({
      target: { base, head },
      plainTerms: "<p>The orders page shows more orders; the CSV button is gone.</p>",
      background,
    });
    expect(page.exitCode).toBe(0);
    expect(page.warnings).toEqual([]);
    expect(page.html).toContain('id="sec-background"');
    expect(page.html).toContain(">Background<");
    expect(page.html).toContain("What the product is");
    expect(page.html).toContain("Who uses it");
    expect(page.html).toContain("The part this change is about");
    expect(page.html).toContain("What was wrong or missing");
    expect(page.html).toContain("A few terms to know");
    expect(page.html).toContain("The orders page is an internal tool for the shop team.");
    expect(page.html).toContain("<dt>CSV</dt><dd>A simple table file that opens in a spreadsheet.</dd>");
    expect(page.html).toContain('data-nsx-field="background.product"');
    expect(page.html).toContain('data-nsx-field="background.terms[0]"');
    expect(page.html.indexOf('id="sec-background"')).toBeLessThan(page.html.indexOf('id="sec-plainTerms"'));
    expect(page.html.indexOf('id="sec-plainTerms"')).toBeLessThan(page.html.indexOf('data-nsx-group="code-readers"'));
  });

  test("warns on missing background fields, terms, and unexplained abbreviations", () => {
    const r = repo();
    const base = r.commit("const a = 1;\n");
    const head = r.commit("const a = 2;\n");
    const missing = r.render({
      target: { base, head },
      background: { product: "", users: "", area: "", problem: "", terms: [] },
    });
    const warnings = missing.warnings.join("\n");
    expect(warnings).toContain("background: missing product");
    expect(warnings).toContain("background: missing users");
    expect(warnings).toContain("background: missing area");
    expect(warnings).toContain("background: missing problem");
    expect(warnings).toContain("background: terms needs at least one");

    const unexplained = r.render({
      target: { base, head },
      oneLiner: "The CSV export is gone.",
      background: { ...background, terms: [{ term: "orders page", explain: "The screen that lists orders." }] },
    });
    expect(unexplained.warnings.join("\n")).toContain(
      'reader: "CSV" in oneLiner is not explained — add it to background.terms or explain it in plain words at first use',
    );

    const fixed = r.render({
      target: { base, head },
      oneLiner: "The CSV export is gone.",
      background,
    });
    expect(fixed.warnings).toEqual([]);
  });
});
