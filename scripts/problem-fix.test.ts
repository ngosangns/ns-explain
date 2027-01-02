// Tests for the required problem and fix, and the real diffs in the feature tree:
// near-top order, hard failures when missing, cause-unknown wording, plain problem/fix
// rules, and coverage tie so every main-file hunk is explained next to its real diff.
import { lens } from "./test-lens.ts";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLI = join(import.meta.dir, "ns-explain.ts");
let work = "";
let n = 0;

beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), "nsx-problem-"));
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
    writeFileSync(join(dir, "src", "a.ts"), body);
    git("add", "-A");
    git("commit", "-qm", "c");
    return git("rev-parse", "HEAD");
  };
  mkdirSync(join(dir, "src"), { recursive: true });
  const render = (manifest: Record<string, unknown>) => {
    mkdirSync(join(dir, ".ns-explain"), { recursive: true });
    const out = join(dir, ".ns-explain", "r.html");
    rmSync(out, { force: true });
    writeFileSync(
      join(dir, ".ns-explain", "r.json"),
      JSON.stringify({
        title: "T", oneLiner: "One.", lang: "en",
        graph: { nodes: [], edges: [], flows: [] },
        ...manifest,
      }),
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

function changedRepo() {
  const r = repo();
  const base = r.commit("export const LIMIT = 10;\nline two\nline three\nexport const MORE = 1;\n");
  const head = r.commit("export const LIMIT = 50;\nline two\nline three\nexport const MORE = 2;\n");
  return { ...r, base, head };
}

const background = {
  product: "The page is an internal tool.", users: "Staff use it every day.",
  area: "The part this change touches is two values on the page.",
  problem: "The page showed the wrong values.", terms: [{ term: "page", explain: "The screen staff open." }],
};
const problem = {
  what: "The page showed the wrong values for the list and the extra count.",
  cause: "The old code kept the old values.",
  technical: "<p>The code reads the new value.</p>",
};
const fix = { what: "The two values were changed to the new numbers.", why: "This corrects what staff see on the page.", technical: "<p>The code reads the new value.</p>" };
const behavior = { cases: [{ trigger: "When the page opens.", before: "The old values show.", after: "The new values show." }] };
const featureChange = {
  kind: "modified", old: "old values", new: "new values", behavior,
  hunks: [
    { path: "src/a.ts", line: 1, diff: "-export const LIMIT = 10;\n+export const LIMIT = 50;", explain: "The first value changes." },
    { path: "src/a.ts", line: 4, diff: "-export const MORE = 1;\n+export const MORE = 2;", explain: "The second value changes." },
  ],
};
const tree = [{ label: "page values", changes: [featureChange] }];
const baseManifest = (extra: Record<string, unknown> = {}) => ({
  case: "change",
  plainTerms: "<p>The page now shows the new values.</p>",
  background,
  problem,
  fix,
  howToReview: [{ check: "Open the page and look at the new result.", expect: "The new result is shown.", at: "fix" }],
  evidence: [],
  featureTree: tree,
  ...extra,
});

describe("problem, fix, and per-file code changes", () => {
  test("refuses a missing problem or fix with a target", () => {
    const r = changedRepo();
    const bgOnly = { case: "map", lenses: { structural: lens("<p>The page shows a list.</p>") }, background, target: { base: r.base, head: r.head } };
    const noProblem = r.render(bgOnly);
    expect(noProblem.exitCode).toBe(2);
    expect(noProblem.wrote).toBe(false);
    expect(noProblem.err).toContain("problem: missing — required near the top of an explanation with a target");

    const noFix = r.render({ ...bgOnly, problem });
    expect(noFix.exitCode).toBe(2);
    expect(noFix.err).toContain("fix: missing — required right after the problem on an explanation with a target");

  });

  test("renders one problem-and-fix card first and every hunk in the feature tree", () => {
    const r = changedRepo();
    const page = r.render(baseManifest({ target: { base: r.base, head: r.head } }));
    expect(page.exitCode).toBe(0);
    expect(page.warnings).toEqual([]);
    for (const id of ["overview", "terms", "howToReview", "featureTree", "evidence"]) expect(page.html).toContain(`id="sec-${id}"`);
    const order = ["overview", "terms", "howToReview", "featureTree", "evidence"].map((id) => page.html.indexOf(`id="sec-${id}"`));
    for (let i = 1; i < order.length; i++) expect(order[i - 1]).toBeLessThan(order[i]);
    for (const text of [">Problem and fix<", "What was wrong or missing", "Cause", "What was done", "Why this way",
      problem.what, problem.cause, fix.what, fix.why, 'data-nsx-field="problem.what"', 'data-nsx-field="fix.why"',
      'id="nsx-hunk-src-a-ts-1"', 'id="nsx-hunk-src-a-ts-4"'])
      expect(page.html).toContain(text);
    expect(page.html).not.toContain("sec-codeChanges");
    for (const text of [
      "The first value changes.", "The second value changes.",
      "-export const LIMIT = 10;", "+export const LIMIT = 50;",
      "-export const MORE = 1;", "+export const MORE = 2;",
    ]) expect(page.html).toContain(text);
  });

  test("says the cause is not established when it cannot be established, and keeps problem/fix plain", () => {
    const r = changedRepo();
    const unknown = r.render(baseManifest({
      target: { base: r.base, head: r.head },
      problem: { what: problem.what, causeState: "unknown", technical: problem.technical },
    }));
    expect(unknown.exitCode).toBe(0);
    expect(unknown.warnings).toEqual([]);
    expect(unknown.html).toContain("The cause could not be established from the code, commit message, or issue.");
    expect(unknown.html).not.toContain("The old code kept the old values.");

    const leaky = r.render(baseManifest({
      target: { base: r.base, head: r.head },
      problem: { ...problem, what: "OrderFilter showed the wrong value." },
      fix: { what: "Changed OrderFilter.", why: "So users see the right value." },
    }));
    expect(leaky.exitCode).toBe(0);
    expect(leaky.warnings.join("\n")).toContain('problem.what: "OrderFilter" looks like a PascalCase identifier');
    expect(leaky.warnings.join("\n")).toContain('fix.what: "OrderFilter" looks like a PascalCase identifier');
  });

  test("warns when a known cause is missing", () => {
    const r = changedRepo();
    const page = r.render(baseManifest({
      target: { base: r.base, head: r.head },
      problem: { what: problem.what, causeState: "known" },
    }));
    expect(page.exitCode).toBe(0);
    expect(page.warnings.join("\n")).toContain("problem: missing cause");

  });
});
