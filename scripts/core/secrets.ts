// A last guard before file text goes into the page. It knows only a few clear shapes: a
// private key, an environment file, and the login files of common tools. The playbook rule
// covers everything else.

import { basename } from "node:path";
import { workingTree } from "./target.ts";
import type { CodeVersion } from "./target.ts";

const KEY_HEADER = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----/;
const ENV_NAME = /^\.env(\..+)?$|\.env$/i;
/** Files whose only job is to hold a login. */
const LOGIN_NAME = /^(?:[._]netrc|\.pypirc|\.dockercfg)$/i;
/** Many repositories keep an `.npmrc` without a login, or one that reads it from the environment. */
const NPM_LOGIN = /(?:_authToken|_auth|_password)\s*=\s*["']?(?!\$\{)[^\s"']/i;
const ENV_TEMPLATE = /\.(example|sample|template)$/i;

/** Why `text` from `path` must stay out of the page, or null. Never returns any of the text. */
export function secretReason(path: string, text: string): string | null {
  const name = basename(path.replace(/\\/g, "/"));
  if (ENV_NAME.test(name) && !ENV_TEMPLATE.test(name)) return "it is an environment file";
  if (LOGIN_NAME.test(name)) return "it is a login file";
  if (/^\.npmrc$/i.test(name) && NPM_LOGIN.test(text)) return "it holds a login";
  return KEY_HEADER.test(text) ? "it holds a private key" : null;
}

/**
 * The same check for a diff of `path`. A diff can show lines from the middle of a key
 * without its first line, so the whole file is checked too, before and after the change.
 */
export function secretDiffReason(path: string, diff: string, code: CodeVersion = workingTree): string | null {
  // A removed file can have only its diff.
  for (const text of [diff, code.read(path) ?? "", code.readBefore(path) ?? ""]) {
    const reason = secretReason(path, text);
    if (reason) return reason;
  }
  return null;
}
