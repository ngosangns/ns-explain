// Integration tests for the own loopback review server: token/origin/host guard,
// send -> poll -> reply -> live-reload round trip, and plain serve. Runs real child
// processes with a PATH that has no lavish-axi. Run with `bun test`.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readReviewSession } from "../scripts/core/review.ts";
import { buildCommentPrompt, buildReportPrompt } from "../scripts/src/comments-report.ts";

const SERVE = join(import.meta.dir, "serve.ts");
const CLI = join(import.meta.dir, "ns-explain.ts");

let work = "";
let n = 0;

beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), "nsx-review-"));
});
afterAll(() => {
  rmSync(work, { recursive: true, force: true });
});

const envWithoutLavish = { ...process.env, PATH: "/nonexistent" };

interface Started {
  child: ChildProcess;
  file: string;
  url: string;
  origin: string;
  stop(): Promise<void>;
}

async function start(args: string[]): Promise<Started> {
  const dir = join(work, `case-${++n}`);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "doc.html");
  writeFileSync(file, "<!doctype html><html><head><title>T</title></head><body><p>one</p></body></html>");
  const child = spawn(process.execPath, [SERVE, join(file), "--port", "0", "--no-open", ...args], {
    env: envWithoutLavish,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const url = await new Promise<string>((resolve, reject) => {
    let out = "";
    const timer = setTimeout(() => reject(new Error(`serve did not start: ${out}`)), 5000);
    child.stdout!.on("data", (chunk: Buffer) => {
      out += chunk.toString();
      const m = /http:\/\/127\.0\.0\.1:\d+\/\S+/.exec(out);
      if (m) {
        clearTimeout(timer);
        resolve(m[0]);
      }
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`serve exited early (${code}): ${out}`));
    });
  });
  const origin = new URL(url).origin;
  return {
    child,
    file,
    url,
    origin,
    stop: () => new Promise((resolve) => {
      if (child.exitCode != null) return resolve();
      child.once("exit", () => resolve());
      child.kill("SIGTERM");
    }),
  };
}

async function tokenOf(url: string): Promise<string> {
  const res = await fetch(url);
  expect(res.status).toBe(200);
  const html = await res.text();
  return /<meta name="nsx-review-token" content="([^"]+)">/.exec(html)?.[1] ?? "";
}

function api(origin: string, path: string, token: string, body?: unknown, extraHeaders: Record<string, string> = {}) {
  return fetch(`${origin}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      ...(token ? { "x-nsx-review-token": token } : {}),
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...extraHeaders,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

function rawHost(origin: string, host: string, path: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = new URL(origin);
    const req = request(
      { hostname: url.hostname, port: url.port, path, method: "GET", headers: { host } },
      (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode ?? 0));
      },
    );
    req.on("error", reject);
    req.end();
  });
}

describe("own review server", () => {
  test("injects a token, keeps the API behind token/origin/loopback host, and serves plain without review", async () => {
    const server = await start([]);
    try {
      const token = await tokenOf(server.url);
      expect(token.length).toBeGreaterThan(20);
      expect(await api(server.origin, "/api/state", "")).toHaveProperty("status", 403);
      expect(await api(server.origin, "/api/send", "wrong", { prompts: [] })).toHaveProperty("status", 403);
      const badOrigin = await api(server.origin, "/api/send", token, { prompts: [] }, { origin: "https://evil.example" });
      expect(badOrigin.status).toBe(403);
      const textPlain = await fetch(`${server.origin}/api/send`, {
        method: "POST",
        headers: { "x-nsx-review-token": token, "content-type": "text/plain", origin: server.origin },
        body: "x",
      });
      expect(textPlain.status).toBe(415);
      expect(await rawHost(server.origin, "evil.example", "/")).toBe(403);
      const ok = await api(server.origin, "/api/state", token, undefined, { origin: server.origin });
      expect(ok.status).toBe(200);
    } finally {
      await server.stop();
    }

    const plain = await start(["--plain"]);
    try {
      const res = await fetch(plain.url);
      const html = await res.text();
      expect(html).not.toContain('<meta name="nsx-review-token"');
      expect((await api(plain.origin, "/api/state", "anything")).status).toBe(404);
    } finally {
      await plain.stop();
    }
  });

  test("a no-timeout poll waits and wakes when a comment is sent; server stop removes session metadata", async () => {
    const server = await start([]);
    try {
      const token = await tokenOf(server.url);
      const comment = buildCommentPrompt({ title: "Doc", name: "doc" }, {
        where: "Summary", field: "oneLiner", excerpt: "One.", quote: "", files: [], text: "Waiting works.",
      });
      const poll = spawn(process.execPath, [CLI, "poll", server.file], {
        env: envWithoutLavish,
        stdio: ["ignore", "pipe", "pipe"],
      });
      let out = "";
      poll.stdout!.on("data", (chunk: Buffer) => { out += chunk.toString(); });
      await new Promise((resolve) => setTimeout(resolve, 180));
      expect(poll.exitCode).toBeNull();
      const sent = await api(server.origin, "/api/send", token, { prompts: [comment] }, { origin: server.origin });
      expect(sent.status).toBe(200);
      const code = await new Promise<number | null>((resolve) => poll.on("exit", (value) => resolve(value)));
      expect(code).toBe(0);
      expect(out).toContain("Waiting works.");
      const session = await readReviewSession(server.file);
      expect(session?.url).toBe(server.url);
      await server.stop();
      expect(await readReviewSession(server.file)).toBeNull();
    } finally {
      await server.stop();
    }
  });

  test("round trip: send -> poll -> reply -> live reload, without lavish-axi on PATH", async () => {
    const server = await start([]);
    try {
      const token = await tokenOf(server.url);
      const comment = buildCommentPrompt({ title: "Doc", name: "doc" }, {
        where: "Feature tree › rows",
        field: "featureTree",
        excerpt: "Rows are here.",
        quote: "",
        files: ["a.ts:1"],
        text: "Please shorten this sentence.",
      });
      const report = buildReportPrompt({
        title: "Doc",
        name: "doc",
        comments: [],
        answers: [{ label: "Which?", field: "questions[Q1]", value: "Postgres" }],
        decision: { verdict: "", note: "" },
      });
      expect(report).not.toBeNull();
      const sent = await api(server.origin, "/api/send", token, { prompts: [comment, report] }, { origin: server.origin });
      expect(sent.status).toBe(200);
      expect(await sent.json()).toMatchObject({ ok: true, queued: 2 });

      const pollFile = server.file;
      const firstPoll = spawnSync(process.execPath, [CLI, "poll", pollFile], {
        env: envWithoutLavish,
        encoding: "utf8",
      });
      expect(firstPoll.status).toBe(0);
      expect(firstPoll.stdout).toContain("## 1. Feature tree › rows");
      expect(firstPoll.stdout).toContain("Field: featureTree");
      expect(firstPoll.stdout).toContain("Please shorten this sentence.");
      expect(firstPoll.stdout).toContain('"kind":"ns-explain-comment"');
      expect(firstPoll.stdout).toContain('"kind":"ns-explain-report"');
      expect(firstPoll.stdout).toContain("Postgres");
      expect(firstPoll.stderr).toContain("waiting for review feedback");
      expect(firstPoll.stdout).not.toContain("queueKey");

      const emptyPoll = spawnSync(process.execPath, [CLI, "poll", pollFile, "--timeout-ms", "60"], {
        env: envWithoutLavish,
        encoding: "utf8",
      });
      expect(emptyPoll.status).toBe(0);
      expect(emptyPoll.stdout).toBe("");
      expect(emptyPoll.stderr).toContain("no feedback yet");

      const replyPoll = spawnSync(process.execPath, [CLI, "poll", pollFile, "--agent-reply", "Applied in the manifest.", "--timeout-ms", "60"], {
        env: envWithoutLavish,
        encoding: "utf8",
      });
      expect(replyPoll.status).toBe(0);
      expect(replyPoll.stderr).toContain("reply recorded for the page");

      const state = await api(server.origin, "/api/state", token);
      const data = await state.json() as { version: number; replies: { id: number; text: string }[] };
      expect(data.replies).toEqual([expect.objectContaining({ id: 1, text: "Applied in the manifest." })]);
      const versionBefore = data.version;
      writeFileSync(pollFile, "<!doctype html><html><head><title>T</title></head><body><p>two</p></body></html>");
      const stateAfter = await api(server.origin, "/api/state", token);
      const dataAfter = await stateAfter.json() as { version: number };
      expect(dataAfter.version).toBeGreaterThan(versionBefore);

      const session = await readReviewSession(pollFile);
      expect(session?.url).toBe(server.url);
    } finally {
      await server.stop();
    }
  });
});
