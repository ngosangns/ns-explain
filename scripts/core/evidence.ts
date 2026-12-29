// Evidence helpers: clean text that may hold secrets or personal data, and prepare local artifacts
// beside the HTML page. Nothing is uploaded or fetched here.

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

export type EvidenceKind = "screenshot" | "video" | "log" | "console" | "file";

export const EVIDENCE_MAX_FILE_BYTES = 5 * 1024 * 1024;
export const EVIDENCE_MAX_TOTAL_BYTES = 20 * 1024 * 1024;
export const EVIDENCE_MAX_TEXT_CHARS = 20_000;

const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp"]);
const VIDEO_EXT = new Set(["mp4", "webm", "mov", "m4v", "ogv"]);
const ENV_OR_LOGIN = /^(?:\.env(?:\..+)?|\.npmrc|\.netrc|\.pypirc|\.dockercfg)$/i;
const PRIVATE_KEY = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----/g;
const PRIVATE_KEY_OPEN = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*$/g;

const RULES: [RegExp, string][] = [
  [PRIVATE_KEY, "[redacted private key]"],
  [PRIVATE_KEY_OPEN, "[redacted private key]"],
  [/([a-z][a-z0-9+.-]*:\/\/)([^\s/@"'<>]+)@/gi, "$1[redacted]@"],
  [/^(\s*(?:proxy-)?authorization\s*:\s*).*$/gim, "$1[redacted]"],
  [/^(\s*set-cookie\s*:\s*).*$/gim, "$1[redacted]"],
  [/^(\s*cookie\s*:\s*).*$/gim, "$1[redacted]"],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi, "$1 [redacted]"],
  [/\b(?:gh[pousr]_[A-Za-z0-9_]{16,}|github_pat_[A-Za-z0-9_]{16,})\b/g, "[redacted token]"],
  [/\bsk-[A-Za-z0-9_-]{16,}\b/g, "[redacted token]"],
  [/\bAKIA[0-9A-Z]{16}\b/g, "[redacted token]"],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g, "[redacted token]"],
  [/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[redacted token]"],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, "[redacted token]"],
  [/([?&](?:token|access_token|id_token|api[_-]?key|apikey|secret|password|passwd|auth|session|sig|signature)=)[^&\s"'<>]+/gi, "$1[redacted]"],
  [/(["']?[A-Za-z0-9_.-]*(?:token|secret|password|passwd|pwd|api[_-]?key|apikey|auth|session|cookie)[A-Za-z0-9_.-]*["']?)\s*([:=])\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, "$1$2[redacted]"],
  [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[redacted email]"],
  [/(\/(?:Users|home)\/)[^/\s]+/g, "$1[redacted]"],
  [/([A-Za-z]:\\Users\\)[^\\\s]+/g, "$1[redacted]"],
  [/\b(?:\+?\d{1,3}[-.\s]?)?(?:\(\d{2,4}\)[-.\s]?)?\d{3}[-.\s]?\d{3,4}[-.\s]?\d{3,4}\b/g, "[redacted phone]"],
];

/** Replace common secrets, cookies, tokens, credential URLs, and emails with plain markers. */
export function sanitizeEvidenceText(raw: string): { text: string; redacted: boolean } {
  let text = String(raw);
  let redacted = false;
  for (const [pattern, replacement] of RULES) {
    const next = text.replace(pattern, replacement);
    if (next !== text) {
      redacted = true;
      text = next;
    }
  }
  return { text, redacted };
}

/** Cap inline text to the evidence preview limit. */
export function capEvidenceText(raw: string, max = EVIDENCE_MAX_TEXT_CHARS): { text: string; truncated: boolean } {
  const text = String(raw);
  if (text.length <= max) return { text, truncated: false };
  return { text: `${text.slice(0, max)}\n… [truncated]`, truncated: true };
}

export function isEvidenceMediaKind(kind: EvidenceKind, path: string): boolean {
  const ext = basename(path).toLowerCase().split(".").pop() ?? "";
  if (kind === "screenshot") return IMAGE_EXT.has(ext);
  if (kind === "video") return VIDEO_EXT.has(ext);
  return false;
}

/** Check a public remote link. Credential info or token query parameters make it unusable. */
export function checkEvidenceUrl(raw: string): { ok: true; url: string } | { ok: false; reason: string } {
  const value = String(raw).trim();
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, reason: "not a valid URL" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:")
    return { ok: false, reason: "remote evidence must use a public http or https link" };
  if (url.username || url.password)
    return { ok: false, reason: "URL contains credentials; use a public link without them" };
  for (const key of url.searchParams.keys()) {
    const lower = key.toLowerCase();
    if (/(?:^|[_-])(?:token|secret|password|passwd|auth|session|sig|signature|credential|key)(?:$|[_-])/.test(lower) || lower.startsWith("x-amz-"))
      return { ok: false, reason: "URL contains a token or signed parameter; use a public link without it" };
  }
  return { ok: true, url: url.toString() };
}

/** A safe file name under the artifacts folder. */
export function safeArtifactName(path: string): string {
  const base = basename(path.replace(/\\/g, "/"))
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^\.+/, "")
    .replace(/^-+|-+$/g, "");
  return base || "evidence";
}

export interface LocalArtifact {
  ok: boolean;
  fileName?: string;
  size?: number;
  /** Sanitized text preview for logs, console output, and text files. */
  text?: string;
  fileText?: boolean;
  redacted?: boolean;
  truncated?: boolean;
  reason?: string;
}

/**
 * Copy one local file into the artifacts folder. Images and videos are copied byte-for-byte;
 * text files are scrubbed before they are saved; other binary files are left out with a reason.
 */
export async function prepareLocalArtifact(
  sourcePath: string,
  destDir: string,
  fileName: string,
  kind: EvidenceKind,
): Promise<LocalArtifact> {
  const base = basename(sourcePath.replace(/\\/g, "/"));
  if (ENV_OR_LOGIN.test(base))
    return { ok: false, reason: "environment or login files are never copied as evidence" };
  let data: Uint8Array;
  try {
    data = new Uint8Array(await readFile(sourcePath));
  } catch {
    return { ok: false, reason: `file could not be read: ${sourcePath}` };
  }
  if (data.byteLength > EVIDENCE_MAX_FILE_BYTES)
    return { ok: false, reason: `file is larger than the ${Math.round(EVIDENCE_MAX_FILE_BYTES / (1024 * 1024))} MB cap` };

  const ext = base.toLowerCase().split(".").pop() ?? "";
  const media = (kind === "screenshot" && IMAGE_EXT.has(ext)) || (kind === "video" && VIDEO_EXT.has(ext));
  if (media) {
    await mkdir(destDir, { recursive: true });
    await writeFile(join(destDir, fileName), data);
    return { ok: true, fileName, size: data.byteLength };
  }
  if ((kind === "screenshot" || kind === "video") && (IMAGE_EXT.has(ext) || VIDEO_EXT.has(ext)))
    return { ok: false, reason: `file type does not match evidence kind ${kind}` };

  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    return { ok: false, reason: "binary file cannot be checked for secrets and was left out" };
  }
  if (data.includes(0) || text.includes("\u0000"))
    return { ok: false, reason: "binary file cannot be checked for secrets and was left out" };
  const cleaned = sanitizeEvidenceText(text);
  const capped = capEvidenceText(cleaned.text);
  await mkdir(destDir, { recursive: true });
  await writeFile(join(destDir, fileName), capped.text);
  return {
    ok: true,
    fileName,
    size: new TextEncoder().encode(capped.text).byteLength,
    text: capped.text,
    fileText: true,
    redacted: cleaned.redacted,
    truncated: capped.truncated,
  };
}

/** Remove old artifacts for this report so only files from the current render remain. */
export async function resetArtifactDir(dir: string): Promise<void> {
  await rm(dir, { recursive: true, force: true });
}
