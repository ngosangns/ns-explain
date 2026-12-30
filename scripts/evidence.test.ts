// Tests for the evidence section: ties to problem/fix/step/hunk, public links,
// local artifact copies, secret scrubbing, caps, and the explicit none-found state.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkEvidenceUrl, sanitizeEvidenceText } from "./core/evidence.ts";

const CLI = join(import.meta.dir, "ns-explain.ts");
let work = "";
let n = 0;

beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), "nsx-evidence-"));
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
  mkdirSync(join(dir, "src"), { recursive: true });
  const commit = (body: string) => {
    writeFileSync(join(dir, "src", "a.ts"), body);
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
    return { dir, exitCode: run.exitCode, err, warnings, html, wrote: existsSync(out) };
  };
  return { dir, commit, render };
}

function changedRepo() {
  const r = repo();
  const base = r.commit("export const LIMIT = 10;\nline two\n");
  const head = r.commit("export const LIMIT = 50;\nline two\n");
  return { ...r, base, head };
}

const background = {
  product: "The page is an internal tool.", users: "Staff use it every day.",
  area: "The part this change touches is one limit on the page.",
  problem: "The page showed the wrong limit.", terms: [{ term: "page", explain: "The screen staff open." }],
};
const problem = {
  technical: "<p>The code reads the new value.</p>",
  what: "The page showed the wrong limit.",
  who: "Staff who use the page.",
  when: "When they open the page.",
  cause: "The old code kept the old limit.",
};
const fix = { what: "The limit was changed to the new number.", why: "This corrects what staff see on the page.", technical: "<p>The code reads the new value.</p>" };
const tree = [{
  label: "page limit",
  children: [{
    label: "limit",
    changes: [{
      kind: "modified", old: "ten", new: "fifty",
      behavior: { cases: [{ trigger: "When the page opens.", before: "The old limit shows.", after: "The new limit shows." }] },
      hunks: [{ path: "src/a.ts", line: 1, diff: "-export const LIMIT = 10;\n+export const LIMIT = 50;", explain: "The limit changes." }],
    }],
  }],
}];
const behavior = { cases: [{ trigger: "When the page opens.", before: "The old limit shows.", after: "The new limit shows." }] };
const baseManifest = (extra: Record<string, unknown> = {}) => ({
  case: "change",
  plainTerms: "<p>The page now shows the new limit.</p>",
  background, problem, fix,
  codeChanges: [{ path: "src/a.ts", role: "Holds the page values.", user: "The page shows the new values.", what: "The limit value changed.", why: "To show the new limit." }],
  evidence: [],
  featureTree: tree,
  endToEndFlows: [{ title: "Open the page", steps: [{ plain: "Staff open the page and see the new limit." }] }],
  behavior,
  ...extra,
});

describe("evidence helpers", () => {
  test("scrubs secrets, cookies, tokens, credential URLs, emails, phones, and home paths", () => {
    const leaked = [
      "Authorization: Bearer abcdef123456",
      "Cookie: sid=supersecretcookie",
      "https://user:password@example.com/path?token=querytoken",
      "api_key=supersecretkey",
      "github token ghp_abcdefghijklmnopqrstuvwxyz123456",
      "mail alice@example.com",
      "phone +1 415 555 2671",
      "home /Users/alice/project",
      "-----BEGIN PRIVATE KEY-----",
      "MIIBVQIBADANBgkqhkiG9w0BAQEFAASC",
      "-----END PRIVATE KEY-----",
    ].join("\n");
    const { text, redacted } = sanitizeEvidenceText(leaked);
    expect(redacted).toBe(true);
    for (const secret of [
      "abcdef123456", "supersecretcookie", "password", "querytoken", "supersecretkey",
      "ghp_abcdefghijklmnopqrstuvwxyz123456", "alice@example.com", "555 2671",
      "/Users/alice", "MIIBVQIBADANBgkqhkiG9w0BAQEFAASC",
    ]) expect(text).not.toContain(secret);
    expect(text).toContain("[redacted private key]");
    expect(text).toContain("[redacted token]");
    expect(text).toContain("[redacted email]");
  });

  test("uses only public links and rejects credentials or signed query tokens", () => {
    expect(checkEvidenceUrl("https://example.com/a.png")).toEqual({ ok: true, url: "https://example.com/a.png" });
    expect(checkEvidenceUrl("https://user:pass@example.com/a.png").ok).toBe(false);
    expect(checkEvidenceUrl("https://example.com/a.png?token=signed").ok).toBe(false);
    expect(checkEvidenceUrl("https://s3.example.com/a.png?X-Amz-Signature=abc").ok).toBe(false);
    expect(checkEvidenceUrl("javascript:alert(1)").ok).toBe(false);
  });
});

describe("evidence section", () => {
  test("renders evidence after code changes with local artifacts, public link, tied supports, and scrubbed text", () => {
    const r = changedRepo();
    writeFileSync(join(r.dir, "shot.png"), new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]));
    writeFileSync(
      join(r.dir, "run.log"),
      "step one\nAuthorization: Bearer supersecrettoken123\nemail: alice@example.com\nCookie: sid=abc\n",
    );
    writeFileSync(join(r.dir, "out.txt"), "the page now shows fifty\n");
    writeFileSync(join(r.dir, "dump.bin"), new Uint8Array([0, 1, 2, 3, 4]));
    const page = r.render(baseManifest({
      target: { base: r.base, head: r.head },
      evidence: [
        { kind: "screenshot", title: "Page before", supports: "problem", source: "local run: open page", when: "2026-12-30 05:00", stage: "before", file: "shot.png", alt: "Page with the old limit" },
        { kind: "log", title: "Run log", supports: "hunk:src/a.ts:1", source: "local run: test", when: "2026-12-30 05:01", file: "run.log" },
        { kind: "console", title: "Console output", supports: "endToEndFlows[0].steps[0]", source: "local run", when: "2026-12-30 05:02", stage: "after", text: "token=topsecretvalue\nAll checks passed." },
        { kind: "screenshot", title: "Remote shot", supports: "fix", source: "issue #7", when: "2026-12-30 05:03", url: "https://example.com/evidence/shot.png" },
        { kind: "file", title: "Binary dump", supports: "fix", source: "local build", when: "2026-12-30 05:04", file: "dump.bin" },
        { kind: "file", title: "Page text", supports: "hunk:src/a.ts:1", source: "local run", when: "2026-12-30 05:05", file: "out.txt" },
      ],
    }));
    expect(page.exitCode).toBe(0);
    expect(page.warnings.join("\n")).toContain("evidence[4]: left out — binary file cannot be checked for secrets");
    expect(page.warnings.join("\n")).not.toContain("evidence[0]:");
    const order = ["background", "problem", "fix", "codeChanges", "evidence", "plainTerms"].map((id) => page.html.indexOf(`id="sec-${id}"`));
    for (let i = 1; i < order.length; i++) expect(order[i - 1]).toBeLessThan(order[i]);

    const artifacts = join(r.dir, ".ns-explain", "artifacts", "r");
    expect(existsSync(join(artifacts, "shot.png"))).toBe(true);
    const copiedLog = readFileSync(join(artifacts, "run.log"), "utf8");
    expect(copiedLog).toContain("[redacted]");
    expect(copiedLog).not.toContain("supersecrettoken123");
    expect(copiedLog).not.toContain("alice@example.com");
    expect(copiedLog).not.toContain("sid=abc");
    expect(readFileSync(join(artifacts, "out.txt"), "utf8")).toContain("fifty");
    expect(existsSync(join(artifacts, "dump.bin"))).toBe(false);

    expect(page.html).toContain('src="artifacts/r/shot.png"');
    expect(page.html).toContain("Page with the old limit");
    expect(page.html).toContain('href="#sec-problem"');
    expect(page.html).toContain('href="#sec-fix"');
    expect(page.html).toContain('href="#nsx-cc-hunk-0-0"');
    expect(page.html).toContain('href="#nsx-flow-0-step-0"');
    expect(page.html).toContain("Before");
    expect(page.html).toContain("After");
    expect(page.html).toContain("local run: open page");
    expect(page.html).toContain("2026-12-30 05:01");
    expect(page.html).toContain("https://example.com/evidence/shot.png");
    expect(page.html).toContain("Sensitive details removed");
    expect(page.html).toContain("Left out");
    expect(page.html).not.toContain("supersecrettoken123");
    expect(page.html).not.toContain("topsecretvalue");
    expect(page.html).not.toContain("alice@example.com");
    expect(page.html).not.toContain("sid=abc");
    expect(page.html).not.toContain(r.dir);
  });

  test("states when no evidence was found and warns about a missing field", () => {
    const r = changedRepo();
    const empty = r.render(baseManifest({ target: { base: r.base, head: r.head }, evidence: [] }));
    expect(empty.exitCode).toBe(0);
    expect(empty.warnings).toEqual([]);
    expect(empty.html).toContain("No evidence was found or produced for this change.");

    const missing = r.render(baseManifest({ target: { base: r.base, head: r.head }, evidence: undefined }));
    expect(missing.exitCode).toBe(0);
    expect(missing.warnings.join("\n")).toContain("evidence: missing");
    expect(missing.html).toContain("No evidence was found or produced for this change.");
  });

  test("warns on missing labels or bad supports and leaves out unsafe links and oversized files", () => {
    const r = changedRepo();
    writeFileSync(join(r.dir, "big.log"), "a".repeat(5 * 1024 * 1024 + 10));
    const page = r.render(baseManifest({
      target: { base: r.base, head: r.head },
      evidence: [
        { kind: "log", supports: "nowhere", text: "hello" },
        { kind: "screenshot", title: "Bad link", supports: "fix", source: "issue", when: "today", url: "https://user:pass@example.com/a.png" },
        { kind: "log", title: "Too big", supports: "fix", source: "CI", when: "today", file: "big.log" },
        { kind: "console", title: "Long output", supports: "problem", source: "run", when: "today", text: "line-".repeat(6000) },
      ],
    }));
    expect(page.exitCode).toBe(0);
    const warnings = page.warnings.join("\n");
    expect(warnings).toContain("evidence[0]: missing title");
    expect(warnings).toContain("evidence[0]: missing source");
    expect(warnings).toContain("evidence[0]: missing when");
    expect(warnings).toContain('evidence[0].supports: "nowhere" does not point to problem, fix, an end-to-end step, or a feature hunk');
    expect(warnings).toContain("evidence[1]: left out — URL contains credentials");
    expect(warnings).toContain("evidence[2]: left out — file is larger than the 5 MB cap");
    expect(page.html).toContain("Truncated to the size cap");
    expect(page.html).toContain("… [truncated]");
    expect(page.html).not.toContain("user:pass");
  });
});
