// Tests for the diff row splitter that feeds the page's line-numbered diff blocks.
import { describe, expect, test } from "bun:test";
import { diffRows } from "./core/diff.ts";

describe("diff rows", () => {
  test("numbers lines from the @@ header when the diff carries one", () => {
    const rows = diffRows("@@ -3,2 +3,3 @@\n const a\n-const b\n+const b2\n+const c");
    expect(rows.map((r) => [r.kind, r.old, r.neu])).toEqual([
      ["ctx", "", ""],
      ["ctx", "3", "3"],
      ["del", "4", ""],
      ["add", "", "4"],
      ["add", "", "5"],
    ]);
  });

  test("seeds both columns from the hunk start line when there is no header", () => {
    const rows = diffRows("-one\n+uno\n two", 7);
    expect(rows.map((r) => [r.kind, r.old, r.neu, r.text])).toEqual([
      ["del", "7", "", "-one"],
      ["add", "", "7", "+uno"],
      ["ctx", "8", "8", " two"],
    ]);
  });

  test("defaults to line 1 without a header or start", () => {
    const rows = diffRows("+only");
    expect(rows[0]).toMatchObject({ kind: "add", old: "", neu: "1" });
  });

  test("leaves file headers and empty text unnumbered", () => {
    const rows = diffRows("--- a/f.ts\n+++ b/f.ts\n+new", 2);
    expect(rows.map((r) => [r.kind, r.old, r.neu])).toEqual([
      ["ctx", "", ""],
      ["ctx", "", ""],
      ["add", "", "2"],
    ]);
  });

  test("an empty diff gives no rows", () => {
    expect(diffRows("")).toEqual([]);
  });
});
