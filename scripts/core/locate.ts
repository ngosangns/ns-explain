// Checks that a place named in a manifest is the place in the code. They only warn: the
// writer of the manifest decides which side is wrong.

import type { CodeVersion } from "./target.ts";

/** How far a name may stand from its line. A comment or a decorator can sit between them. */
const NEAR = 3;
const MAX_SHOWN = 80;

const flat = (text: string) => text.replace(/\s+/g, " ").trim();
const clip = (text: string) => (text.length > MAX_SHOWN ? `${text.slice(0, MAX_SHOWN - 1)}…` : text);

/** Number of lines a reader can point at. A final line break does not start one more line. */
function linesOf(text: string): string[] {
  const lines = text.split(/\r\n|\r|\n/);
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/**
 * The words of a label to look for. One of them must stand near the line.
 * `Order.total()` gives `total`. `GET /orders` gives `GET` and `orders`. A file name gives nothing.
 */
export function namesIn(label: string, path: string): string[] {
  const text = label.trim();
  if (!text || path.replace(/\\/g, "/").endsWith(text)) return [];
  // Arguments and type parameters are not the name: `load(id)`, `Map<string, Order>`.
  const bare = text.replace(/\([^)]*\)|(?<=\w)<.*>/g, "").trim() || text;
  const words = bare.match(/[\p{L}_$@#][\p{L}\p{N}_$-]*/gu)?.map((w) => w.replace(/^[@#]|-+$/g, "")).filter(Boolean) ?? [];
  if (!words.length) return [];
  return /[\s/,|]/.test(bare) ? words : [words[words.length - 1]];
}

function hasWord(line: string, word: string): boolean {
  for (let at = line.indexOf(word); at >= 0; at = line.indexOf(word, at + 1)) {
    const before = line[at - 1] ?? " ";
    const after = line[at + word.length] ?? " ";
    if (!/[\p{L}\p{N}_$]/u.test(before) && !/[\p{L}\p{N}_$]/u.test(after)) return true;
  }
  return false;
}

/** The problem with `path:line`, or null. `label` is left out when the line is not a definition. */
export function placeProblem(text: string, path: string, line: number, label?: string): string | null {
  const lines = linesOf(text);
  if (line > lines.length) return `${path}:${line} is past the end of the file (${lines.length} lines)`;
  const words = label == null ? [] : namesIn(label, path);
  if (!words.length) return null;
  const found = (i: number) => words.some((word) => hasWord(lines[i], word));
  let nearest = -1;
  for (let i = 0; i < lines.length; i++)
    if (found(i) && (nearest < 0 || Math.abs(i + 1 - line) < Math.abs(nearest - line))) nearest = i + 1;
  if (nearest < 0) return `"${words.join(" ")}" is not in ${path}`;
  if (Math.abs(nearest - line) <= NEAR) return null;
  return `"${words.join(" ")}" is not at ${path}:${line} — the nearest one is at line ${nearest}`;
}

/** Warn when a place fits neither the version on the page nor the version before the change. */
export function checkPlace(
  code: CodeVersion, where: string, path: unknown, line: unknown, label: string | undefined, warnings: string[],
): void {
  const at = Number(line);
  if (typeof path !== "string" || !path || line == null || !Number.isInteger(at) || at < 1) return;
  const text = code.read(path);
  if (text == null) return; // `render` reports a missing file on its own.
  const problem = placeProblem(text, path, at, label);
  if (!problem) return;
  const before = code.readBefore(path);
  if (before != null && placeProblem(before, path, at, label) == null) return;
  warnings.push(`${where}: ${problem}`);
}

/** True when `line` is one of `real`. A line shortened with an ellipsis matches by its parts. */
function matches(line: string, real: Set<string>): boolean {
  if (real.has(line)) return true;
  const parts = line.split(/…|\.{3}/).map((part) => part.trim());
  if (parts.length < 2) return false;
  if (parts.every((part) => !/[\p{L}\p{N}]/u.test(part))) return true;
  for (const candidate of real) {
    let from = 0;
    const fits = parts.every((part) => {
      const at = candidate.indexOf(part, from);
      from = at + part.length;
      return at >= 0;
    });
    if (fits) return true;
  }
  return false;
}

/** Warn when a `+` or `-` line of a hunk is not in the change. */
export function checkHunk(code: CodeVersion, where: string, path: string, diff: string, warnings: string[]): void {
  const wrong: string[] = [];
  const signs: ["+" | "-", string[]][] = [];
  if (code.target) {
    const { added, removed } = code.target.lines(path);
    if (!added.length && !removed.length) {
      // A pure rename, an empty file, or a binary file has no line changes to quote.
      const changed = code.target.files.some((f) => f.path === path || f.from === path);
      if (!changed)
        warnings.push(`${where}: ${path} has no changed lines in the target — check the path, base, and head`);
      return;
    }
    signs.push(["+", added], ["-", removed]);
  } else {
    // The working tree holds the new side only.
    const text = code.read(path);
    if (text == null) return;
    signs.push(["+", linesOf(text)]);
  }
  for (const [sign, lines] of signs) {
    const real = new Set(lines.map(flat));
    for (const line of diff.split(/\r?\n/)) {
      if (!line.startsWith(sign) || line.startsWith(sign.repeat(3))) continue;
      const body = flat(line.slice(1));
      if (body && !matches(body, real)) wrong.push(`${sign} ${body}`);
    }
  }
  if (!wrong.length) return;
  const more = wrong.length > 1 ? ` (and ${wrong.length - 1} more)` : "";
  const place = code.target ? `the change of ${path}` : path;
  warnings.push(`${where}: this line is not in ${place}: "${clip(wrong[0])}"${more}`);
}

/** True when `quote` stands in `text`. Line breaks and spaces do not count. An ellipsis skips text. */
export function holdsQuote(text: string, quote: string): boolean {
  const body = flat(text);
  if (body.includes(flat(quote))) return true;
  return matches(flat(quote), new Set([body]));
}
