#!/usr/bin/env node
// Serve an ns-explain HTML artifact over a loopback local HTTP server, open it
// in the browser, and run the review round trip: send comments to the agent,
// long-poll for them, show agent replies on the page, and live-reload when the
// artifact file changes. `--plain`/`--static` serves without the review API.
//
// Reference for this feature (written reference, not a runtime dependency):
// Lavish Editor - https://github.com/kunchenguid/lavish-axi - MIT licence,
// Copyright (c) 2026 Kun Chen. Version studied: lavish-axi 0.1.66, tag
// lavish-axi-v0.1.66, commit 9bba09e2adb9b00fd2e8e60cf2c197584d789f29.
// Mapping to Lavish: this file's loopback server, token/origin guard, `/api/send`,
// `/api/poll`, `/api/reply`, `/api/state`, session metadata, file-version live
// reload, and browser open replace Lavish's detached session server in
// `dist/cli.mjs` (HTTP `/api/send`, `/api/poll`, `/api/end`, event WebSocket, and
// `watchSession` chokidar watcher). `scripts/ns-explain.ts` `poll`/`--agent-reply`
// corresponds to `lavish-axi poll` in the same CLI. `scripts/src/comments.ts`
// replaces Lavish's injected `window.lavish` SDK and Conversation panel in
// `dist/chrome-client.js`. Our precise comment targeting stays ns-explain's own
// layer; Lavish's separate annotation layer is not used.
// Deliberately left out: sandboxed wrapper/chrome page, open-time layout gate,
// Mermaid/Excalidraw whiteboards, image attachments, multi-session background
// server with upgrade banners and idle timeout, end-session controls, hooks,
// plugins/skills, publish/sharing/export, TOON output, explore/annotate mode, and
// the unsent annotation card recovery UI. No Lavish code is copied; if future
// work adapts any of it, keep Lavish's MIT notice.
//
// Usage: node serve.ts <html-file> [--port <n>] [--no-open] [--plain|--static]

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { execFile } from "node:child_process";
import { gzipSync } from "node:zlib";
import { removeReviewSession, writeReviewSession } from "./core/review.ts";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
};

interface QueuedPrompt {
  queueKey?: string;
  tag?: string;
  text?: string;
  prompt: string;
  data?: unknown;
}

interface ReviewReply {
  id: number;
  text: string;
  at: string;
}

interface Waiter {
  res: ServerResponse;
  timer: ReturnType<typeof setTimeout> | null;
  done: boolean;
}

const args = process.argv.slice(2);
let file: string | null = null;
let port = 0; // 0 = pick a free port
let openBrowser = true;
let review = true;

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--port") port = Number(args[++i]);
  else if (args[i] === "--no-open") openBrowser = false;
  else if (args[i] === "--plain" || args[i] === "--static") review = false;
  else if (!args[i].startsWith("-")) file = args[i];
}

if (!file) {
  console.error("usage: node serve.ts <html-file> [--port <n>] [--no-open] [--plain]");
  process.exit(2);
}

const abs = resolve(file);
const root = resolve(abs, "..");
const baseName = abs.slice(root.length + 1);
const token = randomBytes(32).toString("base64url");
const queue: QueuedPrompt[] = [];
const activeKeys = new Set<string>();
const replies: ReviewReply[] = [];
const waiters: Waiter[] = [];
let replySeq = 0;
let version = 1;
let lastMtime = 0;
let lastSize = 0;
let boundPort = port;

async function readStat(): Promise<void> {
  try {
    const now = await stat(abs);
    if (now.mtimeMs !== lastMtime || now.size !== lastSize) {
      if (lastMtime || lastSize) version += 1;
      lastMtime = now.mtimeMs;
      lastSize = now.size;
    }
  } catch {
    // The file can be briefly absent while render replaces it; version stays.
  }
}
await readStat();

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  if (res.writableEnded) return;
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  });
  res.end(JSON.stringify(body));
}

function sameSecret(given: string | string[] | undefined): boolean {
  if (typeof given !== "string") return false;
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

function originAllowed(req: IncomingMessage): boolean {
  const origin = (req.headers ?? {}).origin;
  if (origin == null) return true; // CLI poll/reply sends the token without a browser Origin.
  return origin === `http://127.0.0.1:${boundPort}` || origin === `http://localhost:${boundPort}`;
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolveBody, rejectBody) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let tooLarge = false;
    req.on("data", (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buf.length;
      if (size > 2 * 1024 * 1024) {
        tooLarge = true;
        return;
      }
      if (!tooLarge) chunks.push(buf);
    });
    req.on("end", () => {
      if (tooLarge) {
        rejectBody(new Error("body too large"));
        return;
      }
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolveBody(text.trim() ? JSON.parse(text) : {});
      } catch (error) {
        rejectBody(error);
      }
    });
    req.on("error", rejectBody);
  });
}

function deliver(): void {
  while (queue.length && waiters.length) {
    const waiter = waiters.shift()!;
    if (waiter.done) continue;
    waiter.done = true;
    if (waiter.timer) clearTimeout(waiter.timer);
    const prompts = queue.splice(0, queue.length);
    for (const p of prompts) if (p.queueKey) activeKeys.delete(p.queueKey);
    sendJson(waiter.res, 200, { status: "feedback", prompts });
  }
}

function removeWaiter(waiter: Waiter): void {
  waiter.done = true;
  if (waiter.timer) clearTimeout(waiter.timer);
  const at = waiters.indexOf(waiter);
  if (at >= 0) waiters.splice(at, 1);
}

async function handleApi(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<void> {
  if (!review) {
    sendJson(res, 404, { error: "review disabled" });
    return;
  }
  const headers = req.headers ?? {};
  if (!sameSecret(headers["x-nsx-review-token"])) {
    sendJson(res, 403, { error: "forbidden" });
    return;
  }
  if (headers["sec-fetch-site"] === "cross-site") {
    sendJson(res, 403, { error: "forbidden" });
    return;
  }
  const method = req.method ?? "GET";
  if (method === "GET" && pathname === "/api/state") {
    await readStat();
    sendJson(res, 200, {
      version,
      listening: waiters.length > 0,
      queued: queue.length,
      replies,
    });
    return;
  }
  if (method !== "POST") {
    sendJson(res, 405, { error: "method not allowed" });
    return;
  }
  if (!originAllowed(req)) {
    sendJson(res, 403, { error: "forbidden origin" });
    return;
  }
  if (!/^application\/json\b/i.test(String(headers["content-type"] ?? ""))) {
    sendJson(res, 415, { error: "expected application/json" });
    return;
  }
  let body: unknown;
  try {
    body = await readBody(req);
  } catch (e) {
    sendJson(res, e instanceof Error && e.message === "body too large" ? 413 : 400, { error: "bad request body" });
    return;
  }
  const rec = isObject(body) ? body : {};

  if (pathname === "/api/send") {
    const promptsRaw = Array.isArray(rec.prompts) ? rec.prompts : [];
    let queued = 0;
    for (const raw of promptsRaw) {
      if (!isObject(raw)) continue;
      const prompt = typeof raw.prompt === "string" ? raw.prompt.trim() : "";
      if (!prompt || prompt.length > 40000) continue;
      const queueKey = typeof raw.queueKey === "string" && raw.queueKey ? raw.queueKey : undefined;
      if (queueKey && activeKeys.has(queueKey)) continue;
      const item: QueuedPrompt = {
        prompt,
        ...(queueKey ? { queueKey } : {}),
        ...(typeof raw.tag === "string" ? { tag: raw.tag } : {}),
        ...(typeof raw.text === "string" ? { text: raw.text } : {}),
        ...(raw.data !== undefined ? { data: raw.data } : {}),
      };
      queue.push(item);
      if (queueKey) activeKeys.add(queueKey);
      queued += 1;
    }
    deliver();
    sendJson(res, 200, { ok: true, queued, listening: waiters.length > 0 });
    return;
  }

  if (pathname === "/api/reply") {
    const text = typeof rec.text === "string" ? rec.text.trim() : "";
    if (!text || text.length > 40000) {
      sendJson(res, 400, { error: "reply text required" });
      return;
    }
    const reply: ReviewReply = { id: ++replySeq, text, at: new Date().toISOString() };
    replies.push(reply);
    sendJson(res, 200, { ok: true, reply });
    return;
  }

  if (pathname === "/api/poll") {
    const timeout = Number(rec.timeoutMs);
    if (queue.length) {
      const prompts = queue.splice(0, queue.length);
      for (const p of prompts) if (p.queueKey) activeKeys.delete(p.queueKey);
      sendJson(res, 200, { status: "feedback", prompts });
      return;
    }
    const waiter: Waiter = { res, timer: null, done: false };
    if (Number.isFinite(timeout) && timeout > 0) {
      waiter.timer = setTimeout(() => {
        if (waiter.done) return;
        removeWaiter(waiter);
        sendJson(res, 200, { status: "timeout", prompts: [] });
      }, Math.min(timeout, 24 * 60 * 60 * 1000));
    }
    waiters.push(waiter);
    res.on("close", () => {
      if (!waiter.done) removeWaiter(waiter);
    });
    return;
  }

  sendJson(res, 404, { error: "unknown endpoint" });
}

function injectReviewToken(body: Uint8Array & { toString(encoding?: string): string }): Buffer {
  const text = body.toString("utf8");
  const meta = `<meta name="nsx-review-token" content="${token}">`;
  const next = /<\/head>/i.test(text) ? text.replace(/<\/head>/i, `${meta}\n</head>`) : `${meta}\n${text}`;
  return Buffer.from(next, "utf8");
}

const server = createServer(async (req, res) => {
  const host = String((req.headers ?? {}).host ?? "").toLowerCase();
  if (!boundPort || (host !== `127.0.0.1:${boundPort}` && host !== `localhost:${boundPort}`)) {
    sendJson(res, 403, { error: "loopback host only" });
    return;
  }
  // A malformed %escape or odd URL must fail this request, not crash the server.
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
  } catch {
    res.writeHead(400).end("bad request");
    return;
  }
  if (pathname.startsWith("/api/")) {
    try {
      await handleApi(req, res, pathname);
    } catch {
      sendJson(res, 500, { error: "server error" });
    }
    return;
  }
  const target = normalize(join(root, pathname === "/" ? baseName : pathname));

  if (target !== root && !target.startsWith(root + sep)) {
    res.writeHead(403).end("forbidden");
    return;
  }

  try {
    let raw = await readFile(target);
    if (review && target === abs) raw = injectReviewToken(raw);
    const type = MIME[extname(target)] ?? "application/octet-stream";
    // A rendered page is ~1 MB of HTML; gzip it for browsers that accept it.
    const compressible = /^(text\/|application\/(json|javascript|xml)|image\/svg)/.test(type);
    const accepts = String(req.headers?.["accept-encoding"] ?? "");
    const gzip = compressible && /\bgzip\b/.test(accepts);
    const body = gzip ? gzipSync(raw) : raw;
    const headers: Record<string, string> = {
      "content-type": type,
      // Artifacts get edited and re-rendered; never let the browser show a stale copy.
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    };
    if (compressible) headers.vary = "Accept-Encoding";
    if (gzip) headers["content-encoding"] = "gzip";
    res.writeHead(200, headers);
    res.end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
});

server.listen(port, "127.0.0.1", async () => {
  const addr = server.address();
  boundPort = typeof addr === "object" && addr ? addr.port : port;
  const url = `http://127.0.0.1:${boundPort}/${encodeURIComponent(baseName)}`;
  if (review) {
    await writeReviewSession({
      file: abs,
      url,
      token,
      pid: process.pid,
      started: new Date().toISOString(),
    });
  }
  console.log(`serving ${root}`);
  console.log(url);
  if (openBrowser) {
    const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
    const cmdArgs = process.platform === "win32" ? ["/c", "start", url] : [url];
    execFile(cmd, cmdArgs, () => {});
  }
});

function shutdown(): void {
  try {
    server.closeAllConnections?.();
  } catch {}
  server.close(async () => {
    if (review) await removeReviewSession(abs);
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 500);
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
