// Tests for serve.ts path containment: the artifact's directory is the web root and no encoded
// traversal reaches a sibling file. Uses a real child process and real HTTP requests.
// Run with `bun test formal`.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SERVE = join(import.meta.dir, "..", "scripts", "serve.ts");

let work = "";
let child: ChildProcess | null = null;
let base = "";

beforeAll(async () => {
  work = mkdtempSync(join(tmpdir(), "nsx-serve-formal-"));
  const site = join(work, "site");
  mkdirSync(join(site, "sub"), { recursive: true });
  writeFileSync(join(site, "page.html"), "<!doctype html><p>ok</p>");
  writeFileSync(join(site, "sub", "data.json"), '{"ok":true}');
  writeFileSync(join(work, "secret.txt"), "TOP SECRET");

  child = spawn(process.execPath, [SERVE, join(site, "page.html"), "--port", "0", "--no-open"], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  base = await new Promise<string>((resolve, reject) => {
    let out = "";
    const timer = setTimeout(() => reject(new Error(`serve did not start: ${out}`)), 5000);
    child!.stdout!.on("data", (chunk: Buffer) => {
      out += chunk.toString();
      const m = /http:\/\/127\.0\.0\.1:\d+\/\S+/.exec(out);
      if (m) {
        clearTimeout(timer);
        const url = new URL(m[0]);
        resolve(url.origin);
      }
    });
    child!.on("error", reject);
    child!.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`serve exited early (${code}): ${out}`));
    });
  });
}, 10_000);

afterAll(() => {
  child?.kill("SIGTERM");
  if (work) rmSync(work, { recursive: true, force: true });
});

/** Sends a raw path without URL normalization so traversal attempts reach the server as written. */
async function get(rawPath: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const url = new URL(base);
    import("node:http").then(({ request }) => {
      const req = request(
        { hostname: url.hostname, port: url.port, path: rawPath, method: "GET" },
        (res) => {
          let body = "";
          res.on("data", (c) => (body += c));
          res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
        },
      );
      req.on("error", reject);
      req.end();
    });
  });
}

describe("serve path containment", () => {
  test("serves the artifact, the root path and sibling files inside its directory", async () => {
    expect(await get("/")).toMatchObject({ status: 200 });
    expect((await get("/page.html")).body).toContain("ok");
    const sub = await get("/sub/data.json");
    expect(sub.status).toBe(200);
    expect(JSON.parse(sub.body)).toEqual({ ok: true });
    expect((await get("/missing.html")).status).toBe(404);
  });

  test("never serves a file outside the artifact directory", async () => {
    const attempts = [
      "/../secret.txt",
      "/%2e%2e/secret.txt",
      "/..%2fsecret.txt",
      "/%2e%2e%2fsecret.txt",
      "/sub/../../secret.txt",
      "/sub/%2e%2e/%2e%2e/secret.txt",
      "/..%5csecret.txt",
      "/%252e%252e/secret.txt",
    ];
    for (const p of attempts) {
      const res = await get(p);
      expect(res.status).not.toBe(200);
      expect(res.body).not.toContain("TOP SECRET");
    }
  });

  test("a malformed percent escape fails the request with 400, not the server", async () => {
    expect((await get("/%zz")).status).toBe(400);
    expect((await get("/page.html")).status).toBe(200);
  });
});
