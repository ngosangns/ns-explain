// A last guard before file text goes into the page. It knows only two clear shapes,
// a private key and an environment file. The playbook rule covers everything else.

import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";

const KEY_HEADER = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----/;
const ENV_NAME = /^\.env(\..+)?$|\.env$/i;
const ENV_TEMPLATE = /\.(example|sample|template)$/i;

/** Why `text` from `path` must stay out of the page, or null. Never returns any of the text. */
export function secretReason(path: string, text: string): string | null {
  const name = basename(path.replace(/\\/g, "/"));
  if (ENV_NAME.test(name) && !ENV_TEMPLATE.test(name)) return "it is an environment file";
  return KEY_HEADER.test(text) ? "it holds a private key" : null;
}

/**
 * The same check for a diff of `path`. A diff can show lines from the middle of a key
 * without its first line, so the file on disk is checked too.
 */
export function secretDiffReason(path: string, diff: string): string | null {
  let body = "";
  try {
    body = readFileSync(resolve(path), "utf8");
  } catch {
    // A removed file has only its diff.
  }
  return secretReason(path, diff) ?? secretReason(path, body);
}
