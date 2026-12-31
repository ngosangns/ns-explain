// What a page carries inside itself, so it reads offline and asks no server for anything. The files under
// scripts/vendor are built by build-assets.ts.
import { readFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const VENDOR = join(dirname(fileURLToPath(import.meta.url)), "..", "vendor");

interface Font { family: string; file: string; subset: string; weight: string; range: string }

/** `U+0100-02BA,U+1E00` -> true when `text` has a character in one of the spans. */
function covers(range: string, points: Set<number>): boolean {
  const spans = range.split(",").map((part) => part.slice(2).split("-").map((hex) => parseInt(hex, 16)));
  for (const p of points) if (spans.some(([from, to = from]) => p >= from && p <= to)) return true;
  return false;
}

// Latin and Vietnamese always go in: the reader types comments. latin-ext only when the page shows such a letter.
async function fontFaces(text: string): Promise<string> {
  const fonts = JSON.parse(await readFile(join(VENDOR, "fonts.json"), "utf8")) as Font[];
  const points = new Set<number>();
  for (const ch of text) {
    const p = ch.codePointAt(0)!;
    // Skip what latin already holds, and punctuation and symbols.
    if (p > 0xff && p < 0x1e00) points.add(p);
  }
  const faces: string[] = [];
  for (const f of fonts) {
    if (f.subset === "latin-ext" && !covers(f.range, points)) continue;
    const data = (await readFile(join(VENDOR, "fonts", f.file))).toString("base64");
    faces.push(
      `@font-face{font-family:'${f.family}';font-style:normal;font-display:swap;font-weight:${f.weight};` +
      `src:url(data:font/woff2;base64,${data}) format('woff2-variations');unicode-range:${f.range}}`,
    );
  }
  return faces.join("\n");
}

export async function pageStyles(text: string): Promise<string> {
  return `${await fontFaces(text)}\n${await readFile(join(VENDOR, "page.css"), "utf8")}`;
}

/** Safe to drop inside <script>: a `</script>` or a `<script` in the code must not move the HTML parser. */
export function inlineSafe(js: string): string {
  return js
    .replace(/<\/(script)/gi, "<\\/$1")
    .replace(/<(s)(cript)/gi, (_m, s: string, rest: string) => `<\\x${s.charCodeAt(0).toString(16)}${rest}`);
}

export async function library(name: string): Promise<string> {
  return `<script>\n${inlineSafe(await readFile(join(VENDOR, name), "utf8"))}\n</script>`;
}

/** The text of a vendored library as the browser gets it after unpacking. */
export async function librarySource(name: string): Promise<string> {
  return (await readFile(join(VENDOR, name), "utf8")).replace(/^\uFEFF/, "");
}

/** A gzipped, base64 library kept as text until the page needs it: smaller on disk and not parsed at boot. */
export async function packedLibrary(name: string): Promise<string> {
  const source = await readFile(join(VENDOR, name));
  const packed = gzipSync(source, { level: 9 }).toString("base64");
  return `<script type="application/octet-stream" data-nsx-lib="${name}" data-encoding="gzip">${packed}</script>`;
}
