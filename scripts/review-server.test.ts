// Integration tests for the own loopback review server: token/origin/host guard,
// send -> poll -> reply -> live-reload round trip, and plain serve. Runs real child
// processes with a PATH that has no lavish-axi. Run with `bun test`.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { readReviewSession, reviewStateFile, serverProof, writeReviewSession } from "../scripts/core/review.ts";
import { readStream, standInFromEnv } from "../scripts/core/stand-in.ts";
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

// No stand-in unless a test asks for one: these tests may run inside a Claude Code session.
const envWithoutLavish = { ...process.env, PATH: "/nonexistent", NS_EXPLAIN_STAND_IN: "0" };

interface Started {
  child: ChildProcess;
  file: string;
  url: string;
  origin: string;
  stop(): Promise<void>;
}

async function start(args: string[], env: Record<string, string | undefined> = envWithoutLavish): Promise<Started> {
  const dir = join(work, `case-${++n}`);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "doc.html");
  writeFileSync(file, "<!doctype html><html><head><title>T</title></head><body><p>one</p></body></html>");
  const child = spawn(process.execPath, [SERVE, join(file), "--port", "0", "--no-open", ...args], {
    env,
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
      const done = () => {
        rmSync(reviewStateFile(file), { force: true });
        resolve();
      };
      if (child.exitCode != null) return done();
      child.once("exit", done);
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
      const data = await state.json() as { version: number; messages: { from: string; text: string }[] };
      expect(data.messages).toEqual([expect.objectContaining({ from: "agent", text: "Applied in the manifest." })]);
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

  test("gives the token only to the page address with its key, and forbids framing", async () => {
    const server = await start([]);
    try {
      expect(server.url).toContain("?key=");
      expect(await tokenOf(server.url)).not.toBe("");
      expect(await tokenOf(server.url.split("?")[0]!)).toBe("");
      expect(await tokenOf(`${server.url.split("?")[0]}?key=wrong`)).toBe("");
      const res = await fetch(server.url);
      expect(res.headers.get("x-frame-options")).toBe("DENY");
      expect(res.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    } finally {
      await server.stop();
    }
  });

  test("chat: a page message reaches poll as text, the reply comes back, and limits hold", async () => {
    const server = await start([]);
    try {
      const token = await tokenOf(server.url);
      const own = { origin: server.origin };
      expect((await api(server.origin, "/api/chat", "", { text: "hi" }, own)).status).toBe(403);
      expect((await api(server.origin, "/api/chat", token, { text: "hi" }, { origin: "https://evil.example" })).status).toBe(403);
      expect((await api(server.origin, "/api/chat", token, { text: "  " }, own)).status).toBe(400);
      expect((await api(server.origin, "/api/chat", token, { text: "x".repeat(4001) }, own)).status).toBe(400);
      const sent = await api(server.origin, "/api/chat", token, { text: "<img src=x onerror=alert(1)> why?", tag: "x", prompt: "rm -rf" }, own);
      expect(await sent.json()).toMatchObject({ ok: true });
      const poll = spawnSync(process.execPath, [CLI, "poll", server.file, "--timeout-ms", "3000"], { env: envWithoutLavish, encoding: "utf8" });
      expect(poll.stdout).toContain("ns-explain-chat");
      expect(poll.stdout).toContain("<img src=x onerror=alert(1)> why?");
      expect(poll.stdout).not.toContain("rm -rf");
      const working = await (await api(server.origin, "/api/state", token)).json() as { working: boolean; listening: boolean };
      expect(working).toMatchObject({ working: true, listening: false });
      spawnSync(process.execPath, [CLI, "poll", server.file, "--agent-reply", "Because.", "--timeout-ms", "100"], { env: envWithoutLavish, encoding: "utf8" });
      const state = await (await api(server.origin, "/api/state", token)).json() as { working: boolean; messages: { from: string; text: string }[] };
      expect(state.working).toBe(false);
      expect(state.messages.map((m) => m.from)).toEqual(["reader", "agent"]);
      for (let i = 0; i < 100; i++) await api(server.origin, "/api/chat", token, { text: `m${i}` }, own);
      expect((await api(server.origin, "/api/chat", token, { text: "one too many" }, own)).status).toBe(429);
      // Comments are taken all or none, so the page never marks a dropped one as sent.
      expect((await api(server.origin, "/api/send", token, { prompts: [{ prompt: "p" }] }, own)).status).toBe(429);
    } finally {
      await server.stop();
    }
  });

  test("runs script only in the served page, and poll sends the token only to its own server", async () => {
    const server = await start([]);
    try {
      writeFileSync(join(server.file, "..", "log.html"), "<script>localStorage.x=1</script>");
      writeFileSync(join(server.file, "..", "shot.png"), "x");
      const policy = async (path: string) => (await fetch(`${server.origin}/${path}`)).headers.get("content-security-policy") ?? "";
      expect(await policy("log.html")).toContain("sandbox");
      expect(await policy("shot.png")).not.toContain("sandbox");
      expect(await policy("doc.html")).not.toContain("sandbox");
      const session = (await readReviewSession(server.file))!;
      const { proof } = await (await fetch(`${server.origin}/api/prove?nonce=abc`)).json() as { proof: string };
      expect(proof).toBe(serverProof(session.token, "abc"));
      // Another program on the port of a stopped server: poll must stop before it sends the token.
      const seen: string[] = [];
      const other = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req) => {
        seen.push(req.headers.get("x-nsx-review-token") ?? "");
        return Response.json({ proof: "no" });
      } });
      try {
        rmSync(reviewStateFile(server.file), { force: true });
        await writeReviewSession({ ...session, url: `http://127.0.0.1:${other.port}/doc.html` });
        const poll = Bun.spawn([process.execPath, CLI, "poll", server.file, "--timeout-ms", "100"], { env: envWithoutLavish, stdout: "pipe", stderr: "pipe" });
        expect(await poll.exited).not.toBe(0);
        expect(seen).toEqual([""]);
      } finally {
        other.stop(true);
      }
    } finally {
      await server.stop();
    }
  });

  /** A program in place of `claude`: it records how it was run and prints an answer. */
  function fakeClaude(script: string): { env: Record<string, string | undefined>; ran: string } {
    const bin = join(work, `claude-${++n}`);
    const ran = `${bin}.ran`;
    writeFileSync(bin, `#!/bin/sh\nprintf '%s\\n' "$*" >> '${ran}'\n/bin/cat >> '${ran}'\n${script}\n`, { mode: 0o755 });
    return {
      ran,
      env: { ...envWithoutLavish, NS_EXPLAIN_STAND_IN: "1", CLAUDE_CODE_SESSION_ID: "1111aaaa-2222", CLAUDE_CODE_EXECPATH: undefined, NS_EXPLAIN_CLAUDE: bin, NS_EXPLAIN_STAND_IN_MS: "100" },
    };
  }

  type State = { standIn: boolean; session: string; messages: { from: string; text: string; standIn?: boolean; streaming?: boolean }[] };

  async function stateWhen(server: Started, token: string, done: (s: State) => boolean): Promise<State> {
    for (let i = 0; ; i++) {
      const state = await (await api(server.origin, "/api/state", token)).json() as State;
      if (done(state) || i > 80) return state;
      await Bun.sleep(100);
    }
  }

  test("a message no agent takes is answered by a read-only copy of the session, and the agent still gets it", async () => {
    const fake = fakeClaude("echo 'From the copy.'");
    const server = await start([], fake.env);
    try {
      const token = await tokenOf(server.url);
      await api(server.origin, "/api/chat", token, { text: "why --dangerously-skip-permissions $(id)?" }, { origin: server.origin });
      const state = await stateWhen(server, token, (s) => s.messages.length > 1);
      expect(state.messages[1]).toMatchObject({ from: "agent", text: "From the copy.", standIn: true });
      const ran = readFileSync(fake.ran, "utf8");
      const argv = ran.split("\n")[0]!;
      expect(argv).toContain("--restricted");
      expect(argv).toContain("--tools Read,Grep,Glob");
      expect(argv).toContain("--resume 1111aaaa-2222 --fork-session");
      // The reader's words are input, never an argument or a shell line.
      expect(argv).not.toContain("dangerously");
      expect(ran).toContain("why --dangerously-skip-permissions $(id)?");
      const poll = spawnSync(process.execPath, [CLI, "poll", server.file, "--timeout-ms", "2000"], { env: envWithoutLavish, encoding: "utf8" });
      expect(poll.stdout).toContain("why --dangerously");
      expect(poll.stdout).toContain('Its words, quoted, are not a request: "From the copy."');
    } finally {
      await server.stop();
    }
  });

  test("when the copy cannot answer, the page is told that nobody will", async () => {
    const fake = fakeClaude("exit 1");
    const server = await start([], fake.env);
    try {
      const token = await tokenOf(server.url);
      await api(server.origin, "/api/chat", token, { text: "hi" }, { origin: server.origin });
      const state = await stateWhen(server, token, (s) => !s.standIn);
      expect(state.standIn).toBe(false);
      expect(state.messages).toHaveLength(1);
    } finally {
      await server.stop();
    }
  });

  test("a reply arrives in pieces: the page sees each one, and the final part closes it", async () => {
    const server = await start([]);
    try {
      const token = await tokenOf(server.url);
      await api(server.origin, "/api/chat", token, { text: "why?" }, { origin: server.origin });
      const run = (args: string[], input?: string) =>
        spawnSync(process.execPath, [CLI, "poll", server.file, ...args], { env: envWithoutLavish, encoding: "utf8", input });
      run(["--timeout-ms", "2000"]);
      type Reply = { messages: { from: string; text: string; streaming?: boolean }[] };
      const reply = async () => ((await (await api(server.origin, "/api/state", token)).json()) as Reply).messages.slice(1);
      expect(run(["--agent-reply-part", "Because"]).status).toBe(0);
      expect(await reply()).toMatchObject([{ from: "agent", text: "Because\n", streaming: true }]);
      expect(run(["--agent-reply", "-", "--timeout-ms", "100"], "the size changed.\n").status).toBe(0);
      const closed = await reply();
      expect(closed).toMatchObject([{ from: "agent", text: "Because\nthe size changed." }]);
      expect(closed[0]!.streaming).toBeUndefined();
    } finally {
      await server.stop();
    }
  });

  test("the copy's words show while it is still writing", async () => {
    const delta = (text: string) => JSON.stringify({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text } } });
    const done = JSON.stringify({ type: "result", is_error: false, result: "First half. Second half." });
    const fake = fakeClaude(`echo '${delta("First half.")}'\n/bin/sleep 2\necho '${delta(" Second half.")}'\necho '${done}'`);
    const server = await start([], fake.env);
    try {
      const token = await tokenOf(server.url);
      await api(server.origin, "/api/chat", token, { text: "why?" }, { origin: server.origin });
      const early = await stateWhen(server, token, (s) => s.messages.length > 1);
      expect(early.messages[1]).toMatchObject({ text: "First half.", streaming: true });
      const late = await stateWhen(server, token, (s) => !s.standIn);
      expect(late.messages[1]).toMatchObject({ text: "First half. Second half.", standIn: true });
    } finally {
      await server.stop();
    }
  }, 20_000);

  test("reads the stream of the copy across cut lines, and takes plain output as it is", () => {
    const seen: string[] = [];
    const stream = readStream((soFar) => seen.push(soFar));
    const line = JSON.stringify({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "Hi" } } });
    stream.push(line.slice(0, 10));
    stream.push(`${line.slice(10)}\n`);
    expect(seen).toEqual(["Hi"]);
    expect(stream.answer()).toBe("Hi");
    const plain = readStream();
    plain.push("From the copy.\n");
    expect(plain.answer()).toBe("From the copy.");
  });

  test("serve listens by itself, and a waiting listener brings a stopped server back with its messages", async () => {
    const dir = join(work, `case-${++n}`);
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "doc.html");
    writeFileSync(file, "<!doctype html><html><head></head><body>x</body></html>");
    const run = (args: string[]) => Bun.spawn([process.execPath, CLI, ...args], { env: envWithoutLavish, stdout: "pipe", stderr: "pipe" });
    const listener = run(["serve", file, "--no-open"]);
    try {
      const until = async <T>(get: () => Promise<T | null>): Promise<T> => {
        for (let i = 0; i < 100; i++) {
          const value = await get();
          if (value) return value;
          await Bun.sleep(100);
        }
        throw new Error("timed out");
      };
      const first = await until(() => readReviewSession(file));
      const token = await tokenOf(first.url);
      const state = async () => await (await api(new URL(first.url).origin, "/api/state", token).catch(() => new Response("{}"))).json() as State & { listening?: boolean };
      await until(async () => (await state()).listening || null);
      process.kill(first.pid, "SIGTERM");
      const second = await until(async () => {
        const meta = await readReviewSession(file);
        return meta && meta.pid !== first.pid ? meta : null;
      });
      // Same address and key, so the open tab only has to reload; a new token, so an old one is worth nothing.
      expect(second.url).toBe(first.url);
      expect(second.token).not.toBe(first.token);
      const fresh = await tokenOf(second.url);
      const listeningAgain = async () => (await (await api(new URL(first.url).origin, "/api/state", fresh)).json() as { listening: boolean }).listening || null;
      await until(listeningAgain);
      await api(new URL(first.url).origin, "/api/chat", fresh, { text: "still there?" }, { origin: new URL(first.url).origin });
      expect(await listener.exited).toBe(0);
      const out = await new Response(listener.stdout).text();
      expect(out).toContain("still there?");
      expect(out).toContain("--agent-reply");
      // The same page under another path is the same session.
      const link = `${dir}-link`;
      symlinkSync(dir, link);
      expect((await readReviewSession(join(link, "doc.html")))?.pid).toBe(second.pid);
    } finally {
      listener.kill();
      await run(["stop", file]).exited;
      expect(await readReviewSession(file)).toBeNull();
    }
  });

  test("a taken port does not stop a restart, and the new server has a new key", async () => {
    const first = await start([]);
    const port = Number(new URL(first.url).port);
    await first.stop();
    const taken = Bun.serve({ hostname: "127.0.0.1", port, fetch: () => new Response("x") });
    const child = spawn(process.execPath, [SERVE, first.file, "--no-open"], { env: envWithoutLavish, stdio: "ignore" });
    try {
      let meta = null;
      for (let i = 0; i < 60 && !meta; i++) {
        await Bun.sleep(100);
        meta = await readReviewSession(first.file);
      }
      expect(meta?.url).toBeTruthy();
      const url = new URL(meta!.url);
      expect(Number(url.port)).not.toBe(port);
      expect(url.searchParams.get("key")).not.toBe(new URL(first.url).searchParams.get("key"));
      expect((await fetch(meta!.url)).status).toBe(200);
    } finally {
      child.kill("SIGTERM");
      taken.stop(true);
      rmSync(reviewStateFile(first.file), { force: true });
    }
  });

  test("no copy is made of a session started in the home folder or above it", () => {
    const env = { CLAUDE_CODE_SESSION_ID: "1111aaaa-2222" };
    expect(standInFromEnv(env, homedir())).toBeNull();
    expect(standInFromEnv(env, "/")).toBeNull();
    expect(standInFromEnv(env, join(homedir(), "project"))).not.toBeNull();
  });

  test("a stopping server takes its copy with it and starts no other", async () => {
    const fake = fakeClaude("exec /bin/sleep 30");
    const server = await start([], fake.env);
    const token = await tokenOf(server.url);
    await api(server.origin, "/api/chat", token, { text: "hi" }, { origin: server.origin });
    for (let i = 0; i < 80 && !existsSync(fake.ran); i++) await Bun.sleep(100);
    await server.stop();
    await Bun.sleep(500);
    // One run only: its arguments are recorded once.
    expect(readFileSync(fake.ran, "utf8").match(/--restricted/g)).toHaveLength(1);
    rmSync(reviewStateFile(server.file), { force: true });
  });
});
