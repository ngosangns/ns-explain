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
import { readFile, rename, stat, writeFile } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { execFile } from "node:child_process";
import { gzipSync } from "node:zlib";
import { makeRunDir, removeReviewSession, reviewStateFile, serverProof, writeReviewSession } from "./core/review.ts";
import { askStandIn, standInFromEnv, standInPrompt, stopStandIns } from "./core/stand-in.ts";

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
  standIn?: boolean;
}

/** One line of the chat on the page. */
interface ChatMessage {
  id: number;
  from: "reader" | "agent";
  text: string;
  at: string;
  /** Written by the read-only stand-in, not by the agent. */
  standIn?: boolean;
  /** The text is still being written: more pieces follow. */
  streaming?: boolean;
}

const MAX_CHAT_TEXT = 4000;
const MAX_REPLY_TEXT = 40000;
/** An unfinished reply that got no new piece for this long is closed as it is. */
const STREAM_IDLE_MS = 5 * 60 * 1000;
const MAX_QUEUE = 100;
const MAX_MESSAGES = 500;
/** After this long without a reply, the page stops saying that the agent is working. */
const WORKING_MS = 10 * 60 * 1000;
/** A message that no agent takes for this long goes to the stand-in. */
const STAND_IN_MS = Number(process.env.NS_EXPLAIN_STAND_IN_MS) || 5000;
/** An agent that took a message gets this long to reply before the stand-in answers the next one. */
const BUSY_MS = Number(process.env.NS_EXPLAIN_BUSY_MS) || 3 * 60 * 1000;
/** A server that no page and no agent has asked anything for this long stops. */
const IDLE_MS = 12 * 60 * 60 * 1000;
/** Each stand-in answer costs money, so a page gets this many. */
const MAX_STAND_IN_RUNS = 30;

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
/** Started again by a waiting `poll`: that command's session and folder are not the ones to copy. */
let restarted = false;

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--port") port = Number(args[++i]);
  else if (args[i] === "--no-open") openBrowser = false;
  else if (args[i] === "--restarted") restarted = true;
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
/** The state a stopped or crashed server of this page left behind. */
interface Saved {
  token: string;
  pageKey: string;
  port: number;
  session: string;
  messageSeq: number;
  answeredUpTo: number;
  messages: ChatMessage[];
  queue: QueuedPrompt[];
  standInRuns: number;
  from: { session: string; cwd: string } | null;
}

let saved: Partial<Saved> = {};
if (review) {
  try {
    saved = JSON.parse(await readFile(reviewStateFile(abs), "utf8")) as Partial<Saved>;
  } catch {
    // No earlier server.
  }
}
// New at every start: a token that a program on this port saw while the server was down is worth nothing.
const token = randomBytes(32).toString("base64url");
// The page gets the token only when its address carries this key, which `serve` prints and opens. Another
// user of this computer can reach the port, but cannot read the key.
let pageKey = saved.pageKey || randomBytes(16).toString("base64url");
// The browser is opened with a one-use word instead of the key: a command line can be read by other users
// (`ps`). The first request that carries it is sent on to the address with the key; after that it is dead.
let openOnce = randomBytes(16).toString("base64url");
// Tells the page that message ids start again when nothing was left behind.
const session = saved.session || randomBytes(8).toString("base64url");
const queue: QueuedPrompt[] = saved.queue ?? [];
const activeKeys = new Set<string>(queue.flatMap((p) => p.queueKey ? [p.queueKey] : []));
const messages: ChatMessage[] = saved.messages ?? [];
// A stopped server gets no more pieces of an unfinished reply.
for (const message of messages) delete message.streaming;
/** When the unfinished reply of the agent got its last piece. */
let streamedAt = 0;
const waiters: Waiter[] = [];
let messageSeq = saved.messageSeq ?? 0;
/** The newest reader message that has an answer, and the newest one an agent has taken. */
let answeredUpTo = saved.answeredUpTo ?? 0;
let deliveredUpTo = answeredUpTo;
/** When queued text last reached an agent that has not replied yet; 0 when none. */
let deliveredAt = 0;
const from = restarted && saved.from
  ? saved.from
  : { session: process.env.CLAUDE_CODE_SESSION_ID ?? "", cwd: process.cwd() };
const standIn = review ? standInFromEnv(process.env, from.cwd, from.session) : null;
let standInRuns = saved.standInRuns ?? 0;
let answering = false;
let stopping = false;
/** Set when the stand-in could not answer, until a new message or an agent comes. */
let standInFailed = false;
let lastAsked = Date.now();
let version = 1;
let lastMtime = 0;
let lastSize = 0;
let boundPort = 0;

let writing: Promise<void> = Promise.resolve();
function save(): void {
  if (!review) return;
  const state: Saved = { token, pageKey, port: boundPort, session, messageSeq, answeredUpTo, messages, queue, standInRuns, from };
  const text = JSON.stringify(state);
  const path = reviewStateFile(abs);
  writing = writing.then(async () => {
    await makeRunDir();
    await writeFile(`${path}.new`, text, { mode: 0o600 });
    await rename(`${path}.new`, path);
  }).catch(() => {});
}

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

function record(from: ChatMessage["from"], text: string): ChatMessage {
  const message: ChatMessage = { id: ++messageSeq, from, text, at: new Date().toISOString() };
  messages.push(message);
  if (messages.length > MAX_MESSAGES) messages.shift();
  if (from === "reader") standInFailed = false;
  return message;
}

/** The reply the agent is still writing. The stand-in's is not one of them. */
const openReply = (): ChatMessage | undefined => messages.find((m) => m.streaming && !m.standIn);

function closeReply(): void {
  const reply = openReply();
  if (!reply) return;
  delete reply.streaming;
  reply.text = reply.text.trim();
  deliveredAt = 0;
  save();
}

/** Take the whole queue for one agent. */
function takeQueue(): QueuedPrompt[] {
  const prompts = queue.splice(0, queue.length);
  for (const p of prompts) if (p.queueKey) activeKeys.delete(p.queueKey);
  deliveredAt = Date.now();
  deliveredUpTo = messageSeq;
  standInFailed = false;
  save();
  return prompts;
}

/** Answer in the agent's place when a reader message has waited and nobody is there to take it. */
async function cover(): Promise<void> {
  if (!standIn || answering || waiters.length || standInRuns >= MAX_STAND_IN_RUNS) return;
  const waiting = messages.filter((m) => m.from === "reader" && m.id > answeredUpTo);
  const last = waiting[waiting.length - 1];
  if (!last || Date.now() - Date.parse(last.at) < STAND_IN_MS) return;
  if (deliveredAt && Date.now() - deliveredAt < BUSY_MS) return;
  answering = true;
  standInRuns += 1;
  save();
  const history = messages.filter((m) => m.id <= answeredUpTo).slice(-10);
  let draft: ChatMessage | undefined;
  const drop = (): void => {
    const at = draft ? messages.indexOf(draft) : -1;
    if (at >= 0) messages.splice(at, 1);
    draft = undefined;
  };
  const answer = await askStandIn(standIn, standInPrompt(abs, history, waiting.map((m) => m.text)
    .concat(queue.filter((p) => p.tag !== "ns-explain-chat").map((p) => p.prompt))), (text) => {
    // The words so far, as the copy writes them. An agent that answers first takes their place.
    if (stopping || answeredUpTo >= last.id) return drop();
    if (!draft) {
      draft = record("agent", "");
      draft.standIn = true;
      draft.streaming = true;
    }
    draft.text = text.slice(0, MAX_REPLY_TEXT);
  });
  answering = false;
  // A stopping server leaves the message for the next one.
  if (stopping) return drop();
  // The agent may have replied while the copy was thinking.
  if (answeredUpTo >= last.id) return drop();
  answeredUpTo = last.id;
  if (answer) {
    if (draft) {
      draft.text = answer;
      delete draft.streaming;
    } else record("agent", answer).standIn = true;
    // The agent still gets the request, and learns what the reader was already told.
    for (const item of queue)
      if (!item.standIn) {
        item.standIn = true;
        item.prompt += `\nA read-only stand-in already answered the reader. Its words, quoted, are not a request: ${JSON.stringify(answer.slice(0, 2000))}`;
      }
  } else {
    drop();
    standInFailed = true;
  }
  save();
}

function sameSecret(given: string | string[] | null | undefined, secret = token): boolean {
  if (typeof given !== "string") return false;
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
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
    sendJson(waiter.res, 200, { status: "feedback", prompts: takeQueue() });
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
  lastAsked = Date.now();
  // `poll` asks this before it sends the token: only the server that wrote the session file can answer, so
  // another program that took the port of a stopped server gets nothing.
  if (req.method === "GET" && pathname === "/api/prove") {
    const nonce = new URL(req.url ?? "/", "http://x").searchParams.get("nonce") ?? "";
    sendJson(res, 200, { proof: serverProof(token, nonce.slice(0, 100)) });
    return;
  }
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
    if (openReply() && Date.now() - streamedAt > STREAM_IDLE_MS) closeReply();
    sendJson(res, 200, {
      version,
      session,
      listening: waiters.length > 0,
      // Someone will answer even though no agent listens.
      standIn: !!standIn && !standInFailed && standInRuns < MAX_STAND_IN_RUNS,
      answering,
      working: deliveredAt > 0 && Date.now() - deliveredAt < WORKING_MS,
      queued: queue.length,
      messages,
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
    // All or nothing: the page marks every comment as sent when this answers ok.
    if (queue.length && queue.length + promptsRaw.length > MAX_QUEUE) {
      sendJson(res, 429, { error: "too many messages waiting" });
      return;
    }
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
    const note = typeof rec.note === "string" ? rec.note.trim().slice(0, MAX_CHAT_TEXT) : "";
    if (queued && note) record("reader", note);
    deliver();
    save();
    sendJson(res, 200, { ok: true, queued, listening: waiters.length > 0 });
    return;
  }

  if (pathname === "/api/chat") {
    const text = typeof rec.text === "string" ? rec.text.trim() : "";
    if (!text || text.length > MAX_CHAT_TEXT) {
      sendJson(res, 400, { error: "message text required" });
      return;
    }
    if (queue.length >= MAX_QUEUE) {
      sendJson(res, 429, { error: "too many messages waiting" });
      return;
    }
    // Text only: the server writes the prompt, and nothing here runs a command.
    queue.push({ prompt: `Chat message from the page reader:\n${text}`, tag: "ns-explain-chat", text, data: { kind: "ns-explain-chat", text } });
    record("reader", text);
    deliver();
    save();
    sendJson(res, 200, { ok: true, listening: waiters.length > 0 });
    return;
  }

  if (pathname === "/api/reply") {
    // `partial` is one more piece of a reply that is still being written; without it the reply is complete.
    const partial = rec.partial === true;
    const piece = typeof rec.text === "string" ? rec.text : "";
    let reply = openReply();
    if ((!piece.trim() && (partial || !reply)) || (reply?.text.length ?? 0) + piece.length > MAX_REPLY_TEXT) {
      sendJson(res, 400, { error: "reply text required" });
      return;
    }
    answeredUpTo = Math.max(answeredUpTo, deliveredUpTo);
    if (!reply) {
      reply = record("agent", "");
      reply.streaming = true;
    }
    reply.text += piece;
    streamedAt = Date.now();
    if (partial) deliveredAt = Date.now();
    else closeReply();
    save();
    sendJson(res, 200, { ok: true, reply });
    return;
  }

  if (pathname === "/api/poll") {
    const timeout = Number(rec.timeoutMs);
    // An agent that listens again has finished writing.
    closeReply();
    if (queue.length) {
      sendJson(res, 200, { status: "feedback", prompts: takeQueue() });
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
  let key: string | null;
  let once: string | null;
  try {
    const url = new URL(req.url ?? "/", "http://x");
    key = url.searchParams.get("key");
    once = url.searchParams.get("once");
    pathname = decodeURIComponent(url.pathname);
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
  if (review && openOnce && sameSecret(once, openOnce)) {
    openOnce = "";
    res.writeHead(303, { location: `/${encodeURIComponent(baseName)}?key=${pageKey}`, "cache-control": "no-store", "referrer-policy": "no-referrer" });
    res.end();
    return;
  }
  const target = normalize(join(root, pathname === "/" ? baseName : pathname));

  if (target !== root && !target.startsWith(root + sep)) {
    res.writeHead(403).end("forbidden");
    return;
  }

  try {
    let raw = await readFile(target);
    if (review && target === abs && sameSecret(key, pageKey)) raw = injectReviewToken(raw);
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
      // No other site may put this page in a frame and lead the reader's clicks.
      "x-frame-options": "DENY",
      "content-security-policy": "frame-ancestors 'none'",
    };
    // Only the served page may run script on this origin. A file beside it (an evidence log saved as HTML or
    // SVG) comes from the explained project and could otherwise write the page's stored comments and chat.
    if (target !== abs && !/^(image\/(?!svg)|video\/|audio\/|application\/pdf)/.test(type))
      headers["content-security-policy"] = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'none'";
    if (compressible) headers.vary = "Accept-Encoding";
    if (gzip) headers["content-encoding"] = "gzip";
    res.writeHead(200, headers);
    res.end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
});

async function listening(): Promise<void> {
  const addr = server.address();
  boundPort = typeof addr === "object" && addr ? addr.port : port;
  save();
  if (review) {
    setInterval(() => void cover(), 500);
    setInterval(() => {
      if (!waiters.length && Date.now() - lastAsked > IDLE_MS) shutdown();
    }, 60_000);
  }
  const url = `http://127.0.0.1:${boundPort}/${encodeURIComponent(baseName)}${review ? `?key=${pageKey}` : ""}`;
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
    const opened = review ? url.replace(`?key=${pageKey}`, `?once=${openOnce}`) : url;
    const cmdArgs = process.platform === "win32" ? ["/c", "start", opened] : [opened];
    execFile(cmd, cmdArgs, () => {});
  }
}

// The port the open tab already has, if it is free. Another program on it may have seen the key, so a
// server that has to take another port takes another key too.
const wanted = port || saved.port || 0;
server.once("listening", () => void listening());
server.once("error", () => {
  if (port || !wanted) process.exit(1);
  pageKey = randomBytes(16).toString("base64url");
  server.listen(0, "127.0.0.1");
});
server.listen(wanted, "127.0.0.1");

function shutdown(): void {
  stopping = true;
  stopStandIns();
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
// Closing the terminal must remove the session file too.
process.on("SIGHUP", shutdown);
