// Tests for the `.ref` contract checks. Run with `bun test`.
import { describe, expect, test } from "bun:test";
import { REF_RE, checkBareCode, checkRefs } from "./core/refs.ts";

describe("REF_RE", () => {
  test("accepts single quotes, extra class tokens, and `>` inside quoted attributes", () => {
    const html =
      `<span class='ref extra' data-path="a.ts" data-desc='Promise<bool>'>A</span>` +
      `<span data-path="b.ts" class="x ref">B</span>`;
    const matches = [...html.matchAll(REF_RE)];
    expect(matches).toHaveLength(2);
    expect(matches[0][2]).toBe("A");
    expect(matches[1][2]).toBe("B");
  });

  test("does not treat a span with a class that merely contains ref as a ref", () => {
    expect([...`<span class="reference">No</span>`.matchAll(REF_RE)]).toHaveLength(0);
    expect([...`<span class="xref">No</span>`.matchAll(REF_RE)]).toHaveLength(0);
  });
});

describe("checkRefs", () => {
  test("a complete ref gives no warnings", () => {
    const warnings: string[] = [];
    checkRefs(
      [`<p><span class="ref" data-path="src/a.ts" data-line="7" data-desc="Does a thing.">doThing</span></p>`],
      warnings,
    );
    expect(warnings).toEqual([]);
  });

  test("missing data-path, data-desc, bad data-line, and a path-like label warn", () => {
    const warnings: string[] = [];
    checkRefs(
      [
        `<span class="ref" data-line="abc">src/a.ts:7</span>`,
        `<span class="ref" data-path="src/a.ts" data-line="-1">neg</span>`,
      ],
      warnings,
    );
    const text = warnings.join("\n");
    expect(text).toContain("missing data-path");
    expect(text).toContain("missing data-desc");
    expect(text).toContain('data-line "abc" is not a line number');
    expect(text).toContain("label looks like a path");
    expect(text).toContain('data-line "-1" is not a line number');
  });

  test("accepts a single-quoted ref and one with extra class tokens", () => {
    const warnings: string[] = [];
    checkRefs(
      [`<span class='badge ref' data-path='a.ts' data-line='3' data-desc='Thing.'>thing</span>`],
      warnings,
    );
    expect(warnings).toEqual([]);
  });

  test("ignores non-string fragments and plain spans", () => {
    const warnings: string[] = [];
    checkRefs([undefined, null, 7, `<span class="x">plain</span>`], warnings);
    expect(warnings).toEqual([]);
  });
});

describe("checkBareCode", () => {
  test("warns on a bare identifier and skips literals and plain code within a .ref", () => {
    const warnings: string[] = [];
    checkBareCode(
      [
        ["lenses.structural", "<p>Call <code>doThing()</code> now.</p>"],
        ["lenses.structural", "<p><code>null</code> and <code>a + b</code>.</p>"],
        [
          "oneLiner",
          `<span class="ref" data-path="a.ts" data-desc="d"><code>insideRef</code></span>`,
        ],
      ],
      warnings,
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("lenses.structural");
    expect(warnings[0]).toContain("doThing()");
  });

  test("multiple refs before a bare code still exclude only their ranges", () => {
    const warnings: string[] = [];
    checkBareCode(
      [
        [
          "x",
          `<span class="ref" data-path="a.ts" data-desc="d"><code>a</code></span>` +
            `<code>realName</code>` +
            `<span class="ref" data-path="b.ts" data-desc="d"><code>b</code></span>`,
        ],
      ],
      warnings,
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("realName");
  });
});
