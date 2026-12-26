// Property tests for HTML/JSON escaping, script inlining and secret detection: untrusted text
// can never break out of its HTML context, and the secret check never leaks the text it guards.
// Run with `bun test formal`.
import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { escAttr, escHtml, escJson } from "../scripts/core/html.ts";
import { inlineSafe } from "../scripts/core/assets.ts";
import { secretDiffReason, secretReason } from "../scripts/core/secrets.ts";

const chars = (set: string, minLength: number, maxLength: number) =>
  fc.array(fc.constantFrom(...set.split("")), { minLength, maxLength }).map((a) => a.join(""));
const jsonArb = fc
  .jsonValue({ maxDepth: 4 })
  .map((v) => JSON.parse(JSON.stringify(v)) as unknown);

describe("escaping properties", () => {
  test("escHtml escapes markup and reverses back to the original text", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), (s) => {
        const out = escHtml(s);
        expect(out).not.toMatch(/[<>]/);
        expect(out).not.toContain("&" + "x;");
        const back = out.replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&amp;/g, "&");
        expect(back).toBe(s);
      }),
      { numRuns: 300 },
    );
  });

  test("escAttr escapes quotes as well and reverses back", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), (s) => {
        const out = escAttr(s);
        expect(out).not.toMatch(/["<>]/);
        const back = out
          .replace(/&quot;/g, '"')
          .replace(/&gt;/g, ">")
          .replace(/&lt;/g, "<")
          .replace(/&amp;/g, "&");
        expect(back).toBe(s);
      }),
      { numRuns: 300 },
    );
  });

  test("escJson round-trips and never contains < (so it cannot close a script tag)", () => {
    fc.assert(
      fc.property(jsonArb, (value) => {
        const out = escJson(value);
        expect(out).not.toContain("<");
        expect(JSON.parse(out)).toEqual(value);
      }),
      { numRuns: 300 },
    );
    for (const s of ["</script>", "<!--<script>", "</SCRIPT>", "<script src=x>", "a</script >b"]) {
      const out = escJson({ s });
      expect(out).not.toContain("<");
      expect(out.toLowerCase()).not.toContain("</script");
      expect(out.toLowerCase()).not.toContain("<script");
      expect(JSON.parse(out)).toEqual({ s });
    }
  });

  test("inlineSafe removes every script tag opener and closer while keeping the string value", () => {
    const pieces = ["</script>", "</SCRIPT>", "<script>", "<Script src=x>", "<!--", "-->", "x", "`", "$&", "</script >"];
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...pieces), { maxLength: 12 }), (parts) => {
        const js = JSON.stringify(parts.join(""));
        const safe = inlineSafe(js);
        const lower = safe.toLowerCase();
        expect(lower).not.toContain("</script");
        expect(lower).not.toContain("<script");
        // The escaped string is still a valid JS string literal with the same value.
        const value = Function(`"use strict"; return ${safe};`)() as string;
        expect(value).toBe(parts.join(""));
      }),
      { numRuns: 300 },
    );
  });
});

describe("secretReason properties", () => {
  test("a private key of any label is refused and its body is never shown", () => {
    const label = chars("ABCDEFGHIJKLMNOPQRSTUVWXYZ 0123456789", 0, 20);
    fc.assert(
      fc.property(label, fc.string({ maxLength: 30 }), (l, body) => {
        const text = `-----BEGIN ${l}PRIVATE KEY-----${body}-----END ${l}PRIVATE KEY-----`;
        const reason = secretReason("notes.txt", text);
        expect(reason).toBe("it holds a private key");
        if (body.length > 3) expect(reason).not.toContain(body);
      }),
      { numRuns: 200 },
    );
    expect(secretReason("a/b/PRIVATE.pem", "-----BEGIN PRIVATE KEY-----\nabc")).toBe("it holds a private key");
    expect(secretReason("a/b/PRIVATE.pem", "-----BEGIN RSA PRIVATE KEY BLOCK-----\nabc")).toBe("it holds a private key");
    expect(secretReason("a/b/cert.pem", "-----BEGIN PUBLIC KEY-----\nabc")).toBeNull();
    expect(secretReason("a/b/code.ts", "const privateKey = 1;")).toBeNull();
  });

  test("environment files are refused except templates", () => {
    fc.assert(
      fc.property(chars("abcXYZ09_-", 1, 10), (suffix) => {
        const base = `.env.${suffix}`;
        const reason = secretReason(`dir/${base}`, "X=1");
        if (/\.(example|sample|template)$/i.test(base)) expect(reason).toBeNull();
        else expect(reason).toBe("it is an environment file");
      }),
      { numRuns: 200 },
    );
    expect(secretReason("web/.ENV", "A=1")).toBe("it is an environment file");
    expect(secretReason("web/x.env", "A=1")).toBe("it is an environment file");
    expect(secretReason("web/.env.local", "A=1")).toBe("it is an environment file");
    expect(secretReason("web/.env.example", "A=1")).toBeNull();
    expect(secretReason("web/env.example", "A=1")).toBeNull();
  });

  test("secretDiffReason also reads the file on disk, and tolerates a removed file", () => {
    const dir = mkdtempSync(join(tmpdir(), "nsx-secret-"));
    try {
      writeFileSync(join(dir, "key.txt"), "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n");
      writeFileSync(join(dir, "plain.txt"), "hello\n");
      expect(secretDiffReason(join(dir, "key.txt"), "+const x = 1;")).toBe("it holds a private key");
      expect(secretDiffReason(join(dir, "plain.txt"), "+const x = 1;")).toBeNull();
      expect(secretDiffReason(join(dir, "gone.txt"), "+const x = 1;")).toBeNull();
      expect(secretDiffReason(join(dir, "gone.txt"), "+-----BEGIN EC PRIVATE KEY-----")).toBe("it holds a private key");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
