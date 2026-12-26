// Property tests for .ref spans and bare <code>: a span built by refSpan always satisfies the
// checks, escaped attributes survive parsing, and plain code identifiers are always named.
// Run with `bun test formal`.
import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { ATTR_RE, REF_RE, checkBareCode, checkRefs, refSpan } from "../scripts/core/refs.ts";

const chars = (set: string, minLength: number, maxLength: number) =>
  fc.array(fc.constantFrom(...set.split("")), { minLength, maxLength }).map((a) => a.join(""));
const textArb = chars(`abcXYZ 019_-.:&<>"'/`, 1, 20).filter((s) => s.trim() !== "");

describe("refSpan and checkRefs properties", () => {
  test("a span built by refSpan passes checkRefs with no warnings", () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 20 }).filter((s) => s.trim() !== ""),
        fc.option(fc.integer({ min: 1, max: 100000 }), { nil: undefined }),
        fc.string({ minLength: 1, maxLength: 40 }).filter((s) => s.trim() !== ""),
        chars("abcXYZ 019", 1, 12),
        (path, line, desc, label) => {
          const warnings: string[] = [];
          const span = refSpan(path, line, desc, label.trim());
          checkRefs([span], warnings);
          expect(warnings).toEqual([]);
          // Parsing reads the escaped attributes back.
          const m = [...span.matchAll(REF_RE)][0];
          expect(m).toBeDefined();
          const attrs = Object.fromEntries([...m![1].matchAll(ATTR_RE)].map((a) => [a[1], a[2]]));
          expect(attrs["data-path"]).toBeTruthy();
          expect(attrs["data-desc"]).toBeTruthy();
          if (line != null) expect(attrs["data-line"]).toBe(String(line));
        },
      ),
      { numRuns: 200 },
    );
  });

  test("missing path, missing desc, bad line and path-like labels each warn", () => {
    const warnings: string[] = [];
    checkRefs(['<span class="ref">foo</span>'], warnings);
    expect(warnings.some((w) => w.includes("missing data-path"))).toBe(true);
    expect(warnings.some((w) => w.includes("missing data-desc"))).toBe(true);
    warnings.length = 0;
    checkRefs(['<span class="ref" data-path="a.ts" data-desc="d" data-line="x">foo</span>'], warnings);
    expect(warnings.join()).toContain("is not a line number");
    warnings.length = 0;
    checkRefs(['<span class="ref" data-path="a.ts" data-desc="d">src/a.ts</span>'], warnings);
    expect(warnings.join()).toContain("label looks like a path");
    warnings.length = 0;
    checkRefs(['<span class="ref" data-path="a.ts" data-desc="d">foo:12</span>'], warnings);
    expect(warnings.join()).toContain("label looks like a path");
  });

  test("a class list holding ref with other tokens is still a ref span", () => {
    const matches = [...'<span class="foo ref bar" data-path="a" data-desc="b">x</span>'.matchAll(REF_RE)];
    expect(matches).toHaveLength(1);
    expect([...'<span class="refx" data-path="a" data-desc="b">x</span>'.matchAll(REF_RE)]).toHaveLength(0);
  });

  test("attributes with > inside a quoted value do not end the tag early", () => {
    fc.assert(
      fc.property(textArb, (desc) => {
        const warnings: string[] = [];
        checkRefs([refSpan("a.ts", 1, desc, "Comp")], warnings);
        expect(warnings).toEqual([]);
      }),
      { numRuns: 200 },
    );
  });
});

describe("checkBareCode properties", () => {
  const literal = new Set(["null", "true", "false", "undefined", "this", "self", "void"]);
  const identArb = chars("abcXYZ_$", 1, 8).map((s) => s.replace(/^/, "a"));

  test("a plain identifier code tag warns; literals and expressions do not", () => {
    fc.assert(
      fc.property(identArb, (id) => {
        const warnings: string[] = [];
        checkBareCode([["lens", `<code>${id}</code>`]], warnings);
        if (literal.has(id)) expect(warnings).toEqual([]);
        else expect(warnings).toHaveLength(1);
        expect(warnings.join()).toContain("is plain <code>");
      }),
      { numRuns: 100 },
    );
    for (const literalName of literal) {
      const warnings: string[] = [];
      checkBareCode([["lens", `<code>${literalName}</code>`]], warnings);
      expect(warnings).toEqual([]);
    }
    for (const expr of ["a+b", "return x", "1 + 2", ""]) {
      const warnings: string[] = [];
      checkBareCode([["lens", `<code>${expr}</code>`]], warnings);
      expect(warnings).toEqual([]);
    }
  });

  test("code inside a .ref label is already referenced and not warned, even when the span holds other code", () => {
    const warnings: string[] = [];
    checkBareCode(
      [["lens", '<span class="ref" data-path="a.ts" data-desc="d"><code>foo</code></span> <code>bar</code>']],
      warnings,
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("bar");
  });
});
