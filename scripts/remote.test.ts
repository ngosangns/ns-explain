// Tests for remote links at the top of the explanation page: GitHub/GitLab and
// self-hosted URLs, credential stripping, PR/MR/branch/compare/commit links,
// unpushed commits and local-only branches, uncommitted base, and unknown hosts.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseRemoteUrl } from "./core/target.ts";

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
  work = mkdtempSync(join(tmpdir(), "nsx-remote-"));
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
          case: "map",
          lenses: { structural: "<p>The page shows a list.</p>" },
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
    return { exitCode: run.exitCode, err, warnings, html };
  };
  return { git, write, commit, render };
}

function branchRepo() {
  const r = repo();
  const base = r.commit({ "a.ts": "const a = 1;\n" });
  r.git("switch", "-qc", "feature");
  const head = r.commit({ "a.ts": "const a = 2;\n" });
  r.git("switch", "-q", "main");
  return { ...r, base, head };
}

function targetHtml(html: string): string {
  const m = /<p[^>]*data-nsx-field="target"[^>]*>([\s\S]*?)<\/p>/.exec(html);
  return m?.[1] ?? "";
}

describe("remote links at the top of the page", () => {
  test("parses GitHub and GitLab remotes, including self-hosted, and strips credentials", () => {
    expect(parseRemoteUrl("https://user:token@github.com/acme/orders.git")).toEqual({
      host: "github.com", project: "acme/orders", webUrl: "https://github.com/acme/orders", forge: "github",
    });
    expect(parseRemoteUrl("git@github.com:acme/orders.git")).toEqual({
      host: "github.com", project: "acme/orders", webUrl: "https://github.com/acme/orders", forge: "github",
    });
    expect(parseRemoteUrl("ssh://git@gitlab.example.com:2222/team/sub/orders.git")).toEqual({
      host: "gitlab.example.com", project: "team/sub/orders",
      webUrl: "https://gitlab.example.com/team/sub/orders", forge: "gitlab",
    });
    expect(parseRemoteUrl("https://token@github.example.com/acme/orders")).toEqual({
      host: "github.example.com", project: "acme/orders",
      webUrl: "https://github.example.com/acme/orders", forge: "github",
    });
    expect(parseRemoteUrl("/local/path/repo.git")).toBeNull();
    expect(parseRemoteUrl("https://git.example.org/team/repo.git")).toEqual({
      host: "git.example.org", project: "team/repo", webUrl: null, forge: null,
    });
  });

  test("GitHub: links PR, branch, compare view, base and head commits, without credentials", () => {
    const r = branchRepo();
    r.git("remote", "add", "origin", "https://user:secret-token@github.com/acme/orders.git");
    r.git("update-ref", "refs/remotes/origin/main", r.base);
    r.git("update-ref", "refs/remotes/origin/feature", r.head);
    const page = r.render({ target: { base: r.base, head: r.head, ref: "feature", pr: 12 } });
    expect(page.exitCode).toBe(0);
    expect(page.warnings).toEqual([]);
    const top = targetHtml(page.html);
    expect(top).toContain('href="https://github.com/acme/orders/pull/12"');
    expect(top).toContain(">PR #12</a>");
    expect(top).toContain('href="https://github.com/acme/orders/tree/feature"');
    expect(top).toContain(`href="https://github.com/acme/orders/compare/${r.base}...${r.head}"`);
    expect(top).toContain(`href="https://github.com/acme/orders/commit/${r.base}"`);
    expect(top).toContain(`href="https://github.com/acme/orders/commit/${r.head}"`);
    expect(top).not.toContain("secret-token");
    expect(top).not.toContain("user@");
    expect(page.html).not.toContain("secret-token");
  });

  test("GitLab self-hosted: links MR, branch with slash, compare view, and commits under /-/", () => {
    const r = branchRepo();
    r.git("branch", "-m", "feature", "release/v2");
    r.git("remote", "add", "origin", "ssh://git@gitlab.example.com:2222/team/sub/orders.git");
    r.git("update-ref", "refs/remotes/origin/main", r.base);
    r.git("update-ref", "refs/remotes/origin/release/v2", r.head);
    const page = r.render({ target: { base: r.base, head: r.head, ref: "release/v2", mr: "!7" } });
    expect(page.exitCode).toBe(0);
    expect(page.warnings).toEqual([]);
    const top = targetHtml(page.html);
    expect(top).toContain('href="https://gitlab.example.com/team/sub/orders/-/merge_requests/7"');
    expect(top).toContain(">MR !7</a>");
    expect(top).toContain('href="https://gitlab.example.com/team/sub/orders/-/tree/release/v2"');
    expect(top).toContain(`href="https://gitlab.example.com/team/sub/orders/-/compare/${r.base}...${r.head}"`);
    expect(top).toContain(`href="https://gitlab.example.com/team/sub/orders/-/commit/${r.base}"`);
    expect(top).toContain(`href="https://gitlab.example.com/team/sub/orders/-/commit/${r.head}"`);
    expect(top).not.toContain("2222");
    expect(top).not.toContain("git@");
  });

  test("unpushed head and local-only branch say so instead of dead links; base commit links", () => {
    const r = branchRepo();
    r.git("remote", "add", "origin", "https://github.com/acme/orders.git");
    r.git("update-ref", "refs/remotes/origin/main", r.base);
    const page = r.render({ target: { base: r.base, head: r.head, ref: "feature" } });
    expect(page.exitCode).toBe(0);
    const top = targetHtml(page.html);
    expect(top).toContain(`href="https://github.com/acme/orders/commit/${r.base}"`);
    expect(top).not.toContain(`/commit/${r.head}`);
    expect(top).not.toContain("/tree/feature");
    expect(top).not.toContain("/compare/");
    expect(top).toContain(`Commit ${r.head.slice(0, 10)} — not on the remote`);
    expect(top).toContain("Branch feature — local only, not on the remote");
  });

  test("uncommitted changes link the base commit", () => {
    const r = repo();
    const base = r.commit({ "a.ts": "const a = 1;\n" });
    r.write({ "a.ts": "const a = 2;\n" });
    r.git("remote", "add", "origin", "https://github.com/acme/orders.git");
    r.git("update-ref", "refs/remotes/origin/main", base);
    const page = r.render({ target: { base } });
    expect(page.exitCode).toBe(0);
    const top = targetHtml(page.html);
    expect(top).toContain("Explains uncommitted code");
    expect(top).toContain(`href="https://github.com/acme/orders/commit/${base}"`);
    expect(top).toContain(`Base commit ${base.slice(0, 10)}`);
    expect(top).not.toContain("/tree/");
    expect(top).not.toContain("/pull/");
  });

  test("unknown host shows the text without links; no remote says so", () => {
    const r = branchRepo();
    r.git("remote", "add", "origin", "https://git.example.org/team/repo.git");
    r.git("update-ref", "refs/remotes/origin/main", r.base);
    r.git("update-ref", "refs/remotes/origin/feature", r.head);
    const unknown = r.render({ target: { base: r.base, head: r.head, ref: "feature", pr: 3 } });
    expect(unknown.exitCode).toBe(0);
    const top = targetHtml(unknown.html);
    expect(top).toContain("Remote git.example.org/team/repo is not a known GitHub or GitLab host — link omitted.");
    expect(top).toContain("PR #3");
    expect(top).toContain("Branch feature");
    expect(top).not.toContain("nsx-remote-link");
    expect(top).not.toContain("git.example.org/team/repo/pull");
    r.git("remote", "remove", "origin");
    const noRemote = r.render({ target: { base: r.base, head: r.head } });
    expect(targetHtml(noRemote.html)).toContain("No remote is configured for this repository.");
  });

  test("ref written as PR #n still becomes a pull request link", () => {
    const r = branchRepo();
    r.git("remote", "add", "origin", "https://github.com/acme/orders.git");
    r.git("update-ref", "refs/remotes/origin/main", r.base);
    r.git("update-ref", "refs/remotes/origin/feature", r.head);
    const page = r.render({ target: { base: r.base, head: r.head, ref: "PR #21" } });
    expect(targetHtml(page.html)).toContain('href="https://github.com/acme/orders/pull/21"');
    expect(targetHtml(page.html)).toContain(">PR #21</a>");
  });
});
