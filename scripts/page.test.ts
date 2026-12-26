import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { highlightedLines } from "./src/page.ts";

const hljs = require(join(import.meta.dir, "vendor", "highlight.min.js"));

/** The spans of one row open and close inside that row. */
function balanced(line: string): boolean {
  let depth = 0;
  for (const tag of line.match(/<[^>]*>/g) ?? []) {
    depth += tag.startsWith("</") ? -1 : 1;
    if (depth < 0) return false;
  }
  return depth === 0;
}

const rows = (source: string): string[] =>
  highlightedLines(hljs.highlight(source, { language: "typescript" }).value, source.endsWith("\n"));

const text = (line: string) => line.replace(/<[^>]*>/g, "");

describe("rows of the file view", () => {
  test("a comment over several lines keeps its colour on each row and nests nothing", () => {
    const lines = rows("/* one\n\n   three */\nexport const after = 1;\n");
    expect(lines.length).toBe(4);
    expect(lines.filter((l) => !balanced(l))).toEqual([]);
    expect(lines.slice(0, 3).every((l) => l.startsWith('<span class="hljs-comment">'))).toBe(true);
    expect(lines[3]).not.toContain("hljs-comment");
  });

  test("a template string with an expression over two lines reopens every open span", () => {
    const lines = rows("const t = `a\nb ${1 +\n2} c\nd`;\n");
    expect(lines.length).toBe(4);
    expect(lines.filter((l) => !balanced(l))).toEqual([]);
    expect(lines[2]!.startsWith('<span class="hljs-string"><span class="hljs-subst">')).toBe(true);
    expect(text(lines[3]!)).toBe("d`;");
  });

  test("a trailing newline adds no row, even inside an unfinished comment", () => {
    expect(rows("/* open\n").length).toBe(1);
  });
});
