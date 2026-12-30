// Tests for before/after behaviour comparison: the whole-change section, per feature
// change, per flow step, base-code evidence, required behaviour with a target, and
// new-feature/unknown defaults. Runs the real CLI in scratch git repositories.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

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
  work = mkdtempSync(join(tmpdir(), "nsx-behavior-"));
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
  const write = (files: Record<string, string>) => {
    for (const [path, body] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), body);
    }
  };
  const commit = (files: Record<string, string>) => {
    write(files);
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
          graph: { nodes: [], edges: [], flows: [] },
          ...manifest,
        };
        if (body.target && !("background" in manifest)) body.background = { product: "The orders page is an internal tool.", users: "Staff who handle orders use it.", area: "The page size and the list of orders.", problem: "The list did not show the right number of rows.", terms: [{ term: "orders page", explain: "The screen that lists orders." }] };
        if (body.target && !("problem" in manifest)) body.problem = { what: "The old result was wrong.", who: "The people who use the page.", when: "When they open the page.", cause: "The old code chose the old result.", technical: "<p>The code reads the new value.</p>" };
        if (body.target && !("fix" in manifest)) body.fix = { what: "The new result is shown.", why: "This fixes the problem on the page.", technical: "<p>The code reads the new value.</p>" };
if (body.target && !("evidence" in manifest)) body.evidence = [];
        if (body.target && body.featureTree && (body.case == null || body.case === "change") && !("codeChanges" in manifest)) {
          body.codeChanges = collectHunkPaths(body.featureTree).map((path) => ({ path, role: "Holds the value.", user: "The page shows the new value.", what: `Changed ${path}.`, why: "To fix the problem." }));
        }
        return body;
      })()),
    );
    const run = Bun.spawnSync(["bun", CLI, "render", ".ns-explain/r.json"], { cwd: dir, stdout: "pipe", stderr: "pipe" });
    const err = run.stderr.toString();
    const warnings = err.split("\n").filter((l) => l.startsWith("warning: ")).map((l) => l.slice(9))
      .filter((w) => !w.startsWith("translations."));
    const html = run.exitCode === 0 ? readFileSync(out, "utf8") : "";
    const store = html ? JSON.parse(html.match(/<script id="file-store" type="application\/json">([\s\S]*?)<\/script>/)?.[1] ?? "{}") as Record<string, string> : {};
    return { exitCode: run.exitCode, err, warnings, html, wrote: existsSync(out), store };
  };
  return { git, write, commit, render };
}

function changedRepo() {
  const r = repo();
  const base = r.commit({ "src/a.ts": "export const LIMIT = 10;\nconst two = 2;\n" });
  const head = r.commit({ "src/a.ts": "export const LIMIT = 50;\nconst two = 2;\n" });
  return { ...r, base, head };
}

const featureBehavior = { cases: [{ trigger: "When the list shows.", before: "The old limit applies.", after: "The new limit applies." }] };
const featureTree = (behavior: unknown = featureBehavior) => [{
  label: "list",
  children: [{
    label: "rows per line",
    changes: [{
      kind: "modified", old: "ten", new: "fifty", behavior,
      hunks: [{ path: "src/a.ts", line: 1, diff: "-export const LIMIT = 10;\n+export const LIMIT = 50;", explain: "The limit changes." }],
    }],
  }],
}];

describe("behaviour before and after", () => {
  test("requires whole-change behaviour with a target and renders side-by-side cases with evidence", () => {
    const r = changedRepo();
    const missing = r.render({ target: { base: r.base, head: r.head }, featureTree: featureTree() });
    expect(missing.exitCode).toBe(2);
    expect(missing.wrote).toBe(false);
    expect(missing.err).toContain("behavior: missing — required for a change with a target");

    const page = r.render({
      target: { base: r.base, head: r.head },
      plainTerms: "<p>The list shows more rows.</p>",
      featureTree: featureTree(),
      behavior: {
        cases: [
          {
            trigger: "When the list shows.",
            before: "The old limit applies.",
            after: "The new limit applies.",
            evidence: [
              { stage: "before", path: "src/a.ts", line: 1, quote: "export const LIMIT = 10;", note: "Base code." },
              { stage: "after", path: "src/a.ts", line: 1, quote: "export const LIMIT = 50;", note: "Explained code." },
            ],
          },
          { trigger: "When the count is shown.", kind: "edge", beforeState: "none", after: "The page shows the count." },
          {
            trigger: "When the store is busy.", kind: "error", beforeState: "unknown",
            after: "The page reports it cannot load.", untraced: ["The old error path was not traced."],
          },
        ],
      },
    });
    expect(page.exitCode).toBe(0);
    expect(page.warnings).toEqual([]);
    expect(page.html).toContain('id="sec-behavior"');
    expect(page.html).toContain("Behaviour before and after");
    expect(page.html).toContain("nsx-ba-sides");
    expect(page.html).toContain("When the list shows.");
    expect(page.html).toContain("The old limit applies.");
    expect(page.html).toContain("The new limit applies.");
    expect(page.html).toContain("There was no behaviour before — this is new.");
    expect(page.html).toContain("The behaviour before could not be established from the base code.");
    expect(page.html).toContain("Edge case");
    expect(page.html).toContain("Error");
    expect(page.html).toContain("Not established:");
    expect(page.html).toContain('data-nsx-field="behavior.cases[0]"');
    expect(page.html).toContain('data-nsx-open-path="src/a.ts"');
    expect(page.html).toContain("export const LIMIT = 10;");
    expect(page.html).toContain("export const LIMIT = 50;");
    expect(page.store["src/a.ts"]).toBe("export const LIMIT = 50;\nconst two = 2;\n");
    expect(page.html.indexOf('id="sec-plainTerms"')).toBeLessThan(page.html.indexOf('id="sec-behavior"'));
    expect(page.html.indexOf('id="sec-behavior"')).toBeLessThan(page.html.indexOf('data-nsx-group="code-readers"'));
  });

  test("checks before evidence against the base code and after evidence against the explained code", () => {
    const r = changedRepo();
    const behavior = (evidence: unknown[]) => ({ cases: [{ trigger: "When the list shows.", before: "Old.", after: "New.", evidence }] });
    const beforeWrong = r.render({
      target: { base: r.base, head: r.head }, featureTree: featureTree(),
      behavior: behavior([{ stage: "before", path: "src/a.ts", line: 1, quote: "export const LIMIT = 50;" }]),
    });
    expect(beforeWrong.exitCode).toBe(0);
    expect(beforeWrong.warnings.join("\n")).toContain("before quote is not in the base version of src/a.ts");

    const afterWrong = r.render({
      target: { base: r.base, head: r.head }, featureTree: featureTree(),
      behavior: behavior([{ stage: "after", path: "src/a.ts", line: 1, quote: "export const LIMIT = 10;" }]),
    });
    expect(afterWrong.warnings.join("\n")).toContain("after quote is not in src/a.ts");

    const noTarget = r.render({
      featureTree: featureTree(),
      behavior: behavior([{ stage: "before", path: "src/a.ts", line: 1, quote: "export const LIMIT = 10;" }]),
    });
    expect(noTarget.exitCode).toBe(0);
    expect(noTarget.warnings.join("\n")).toContain("before evidence for src/a.ts needs a target");
  });

  test("warns on missing feature behaviour and renders it inside the feature change", () => {
    const r = changedRepo();
    const missing = r.render({
      target: { base: r.base, head: r.head },
      featureTree: featureTree(null),
      behavior: { cases: [{ trigger: "When the list shows.", before: "Old.", after: "New." }] },
    });
    expect(missing.exitCode).toBe(0);
    expect(missing.warnings.join("\n")).toContain("change has no behaviour before/after");

    const page = r.render({
      target: { base: r.base, head: r.head },
      featureTree: featureTree(),
      behavior: { cases: [{ trigger: "When the list shows.", before: "Old.", after: "New." }] },
    });
    expect(page.warnings).toEqual([]);
    expect(page.html).toContain("ft-behavior");
    expect(page.html).toContain('data-nsx-field="featureTree[0].children[0].changes[0].behavior.cases[0]"');
    expect(page.html).toContain("The old limit applies.");
    expect(page.html).toContain("The new limit applies.");
  });

  test("renders flow-step pairs, requires a trigger on touched steps, and defaults new and removed states", () => {
    const r = repo();
    r.commit({ "src/a.ts": "const one = 1;\n" });
    const flow = {
      title: "Show the list",
      steps: [
        {
          plain: "The page shows the list.",
          change: "modified", trigger: "When the page opens.",
          before: "The page showed ten rows.",
        },
        {
          plain: "The page shows the count.",
          change: "added", trigger: "When the count is shown.",
        },
        {
          plain: "The download button is gone.",
          change: "removed", trigger: "When the user looks for download.",
          before: "The page showed a download button.",
        },
        { plain: "The user scrolls." },
      ],
    };
    const page = r.render({ endToEndFlows: [flow] });
    expect(page.exitCode).toBe(0);
    expect(page.warnings).toEqual([]);
    expect(page.html).toContain("When the page opens.");
    expect(page.html).toContain("The page showed ten rows.");
    expect(page.html).toContain("The page shows the list.");
    expect(page.html).toContain("There was no behaviour before — this is new.");
    expect(page.html).toContain("This behaviour is gone now.");
    expect(page.html).toContain("nsx-ba-sides");

    const bad = r.render({
      endToEndFlows: [{
        title: "Show the list",
        steps: [{ plain: "The page shows the list.", change: "modified" }],
      }],
    });
    const warnings = bad.warnings.join("\n");
    expect(warnings).toContain("endToEndFlows[0].steps[0]: touched step needs trigger");
    expect(warnings).toContain("endToEndFlows[0].steps[0]: touched step needs before");
  });

  test("warns when behavior is present in a case that does not show it", () => {
    const r = repo();
    r.commit({ "src/a.ts": "x\n" });
    const page = r.render({
      case: "map",
      lenses: { structural: "<p>The page shows a list.</p>" },
      behavior: { cases: [{ trigger: "When the page opens.", before: "Old.", after: "New." }] },
    });
    expect(page.warnings.join("\n")).toContain("behavior is not in this case");
    expect(page.html).not.toContain('id="sec-behavior"');
  });
});
