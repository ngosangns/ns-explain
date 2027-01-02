// Tests for remote links at the top of the explanation page: GitHub/GitLab and
// self-hosted URLs, credential stripping, PR/MR/branch/compare/commit links,
// unpushed commits and local-only branches, uncommitted base, and unknown hosts.
import { lens } from "./test-lens.ts";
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
          lenses: { structural: lens("<p>The page shows a list.</p>") },
          graph: { nodes: [], edges: [], flows: [] },
          ...manifest,
        };
        if (body.target && !("background" in manifest)) body.background = { product: "The orders page is an internal tool.", users: "Staff who handle orders use it.", area: "The page size and the list of orders.", problem: "The list did not show the right number of rows.", terms: [{ term: "orders page", explain: "The screen that lists orders." }] };
        if (body.target && !("problem" in manifest)) body.problem = { what: "The old result was wrong.", who: "The people who use the page.", when: "When they open the page.", cause: "The old code chose the old result.", technical: "<p>The code reads the new value.</p>" };
        if (body.target && !("fix" in manifest)) body.fix = { what: "The new result is shown.", why: "This fixes the problem on the page.", technical: "<p>The code reads the new value.</p>" };
        if (body.target && !("howToReview" in manifest)) body.howToReview = [{ check: "Open the page and look at the new result.", expect: "The new result is shown.", at: "fix" }];
if (body.target && !("evidence" in manifest)) body.evidence = [];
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

  test("GitHub: the only remote link is the pull request, without credentials", () => {
    const r = branchRepo();
    r.git("remote", "add", "origin", "https://user:secret-token@github.com/acme/orders.git");
    r.git("update-ref", "refs/remotes/origin/main", r.base);
    r.git("update-ref", "refs/remotes/origin/feature", r.head);
    const page = r.render({ target: { base: r.base, head: r.head, ref: "feature", pr: 12 } });
    expect(page.exitCode).toBe(0);
    expect(page.warnings).toEqual([]);
    const top = targetHtml(page.html);
    expect(top.match(/href="[^"]*"/g)).toEqual(['href="https://github.com/acme/orders/pull/12"']);
    expect(top).toContain(">PR #12</a>");
    expect(page.html).not.toContain("secret-token");
  });

  test("GitLab self-hosted: the only remote link is the merge request", () => {
    const r = branchRepo();
    r.git("remote", "add", "origin", "ssh://git@gitlab.example.com:2222/team/sub/orders.git");
    r.git("update-ref", "refs/remotes/origin/main", r.base);
    const page = r.render({ target: { base: r.base, head: r.head, ref: "feature", mr: "!7" } });
    expect(page.exitCode).toBe(0);
    const top = targetHtml(page.html);
    expect(top.match(/href="[^"]*"/g)).toEqual(['href="https://gitlab.example.com/team/sub/orders/-/merge_requests/7"']);
    expect(top).toContain(">MR !7</a>");
  });

  test("without a request, or on an unknown host, the top note has no remote link or remote line", () => {
    const r = branchRepo();
    r.git("remote", "add", "origin", "https://github.com/acme/orders.git");
    r.git("update-ref", "refs/remotes/origin/feature", r.head);
    const none = r.render({ target: { base: r.base, head: r.head, ref: "feature" } });
    expect(targetHtml(none.html)).toContain("(feature)");
    expect(targetHtml(none.html)).not.toContain("href=");
    r.git("remote", "set-url", "origin", "https://git.example.org/team/repo.git");
    const unknown = r.render({ target: { base: r.base, head: r.head, pr: 3 } });
    expect(targetHtml(unknown.html)).not.toContain("href=");
    expect(targetHtml(unknown.html)).not.toContain("git.example.org");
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
