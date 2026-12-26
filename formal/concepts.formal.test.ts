// Property tests for concept wrapping: output text is the same as input text, wrapping is
// idempotent, skipped elements are never wrapped, and entity/tag splitting round-trips.
// Run with `bun test formal`.
import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import {
  conceptIsPresent,
  normalizeConcepts,
  splitTags,
  wrapConcepts,
} from "../scripts/core/concepts.ts";
import type { Concept } from "../scripts/core/concepts.ts";

const plain = (html: string) => html.replace(/<[^>]+>/g, "");

const words = ["page", "size", "page size", "button", "Giá", "giá", "café", "a", "x"];
const termArb = fc.constantFrom("page", "size", "page size", "button", "Giá", "café", "Page", "table");
const conceptArb: fc.Arbitrary<Concept> = fc.record({
  term: termArb,
  explain: fc.constantFrom("a plain explanation", " Giải thích  ", "x"),
});
const conceptsArb = fc.uniqueArray(conceptArb, {
  maxLength: 4,
  selector: (c) => c.term.normalize("NFC").toLowerCase(),
});

const textArb = fc
  .array(
    fc.oneof(
      fc.constantFrom(...words, "Page", "PAGE", "page-size", "pages", "&amp;", "&nbsp;", "&lt;b&gt;", "&eacute;"),
      fc.constant(" "),
      fc.constant("\n"),
    ),
    { maxLength: 12 },
  )
  .map((parts) => parts.join(" "));

const fragmentArb = fc.oneof(
  textArb,
  textArb.map((t) => `<code>${t}</code>`),
  textArb.map((t) => `<button>${t}</button>`),
  textArb.map((t) => `<span class="ref">${t}</span>`),
  textArb.map((t) => `<span class="term">${t}</span>`),
  textArb.map((t) => `<p>${t}</p>`),
  textArb.map((t) => `<a href="x">${t}</a>`),
);
const htmlArb = fc.array(fragmentArb, { maxLength: 5 }).map((parts) => parts.join(" "));

describe("wrapConcepts properties", () => {
  test("never loses or changes visible text", () => {
    fc.assert(
      fc.property(htmlArb, conceptsArb, (html, concepts) => {
        const out = wrapConcepts(html, concepts);
        expect(plain(out)).toBe(plain(html));
      }),
      { numRuns: 300 },
    );
  });

  test("is idempotent: wrapping an already wrapped page changes nothing", () => {
    fc.assert(
      fc.property(htmlArb, conceptsArb, (html, concepts) => {
        const once = wrapConcepts(html, concepts);
        expect(wrapConcepts(once, concepts)).toBe(once);
      }),
      { numRuns: 300 },
    );
  });

  test("never wraps inside code, pre, interactive controls, existing .ref or .term", () => {
    const skip = [
      (t: string) => `<code>${t}</code>`,
      (t: string) => `<pre>${t}</pre>`,
      (t: string) => `<button>${t}</button>`,
      (t: string) => `<a href="#">${t}</a>`,
      (t: string) => `<label>${t}</label>`,
      (t: string) => `<select>${t}</select>`,
      (t: string) => `<textarea>${t}</textarea>`,
      (t: string) => `<script>${t}</script>`,
      (t: string) => `<style>${t}</style>`,
      (t: string) => `<span class="ref" data-path="x">${t}</span>`,
      (t: string) => `<span class="term">${t}</span>`,
      (t: string) => `<div role="button">${t}</div>`,
    ];
    fc.assert(
      fc.property(fc.constantFrom(...skip), fc.constantFrom("page", "button", "Giá"), (wrap, term) => {
        const html = wrap(term);
        const out = wrapConcepts(html, [{ term, explain: "e" }]);
        expect(out).toBe(html);
        expect(out.match(/class="term"/g)?.length ?? 0).toBe(html.match(/class="term"/g)?.length ?? 0);
      }),
      { numRuns: 100 },
    );
  });

  test("wraps whole words outside skip elements and marks them present", () => {
    fc.assert(
      fc.property(conceptsArb, (concepts) => {
        const c = concepts[0];
        if (!c?.term) return;
        const term = c.term.normalize("NFC").replace(/\s+/g, " ").trim();
        if ([...term].length < 2) return;
        const html = `<p>a ${term} b</p>`;
        const out = wrapConcepts(html, concepts);
        expect(out).toContain('class="term"');
        expect(conceptIsPresent(term, [out], [])).toBe(true);
        expect(plain(out)).toBe(plain(html));
      }),
      { numRuns: 100 },
    );
  });

  test("a word broken by an entity or whitespace still wraps as one unit and keeps the raw text", () => {
    const out = wrapConcepts("<p>page&nbsp;size here</p>", [{ term: "page size", explain: "e" }]);
    expect(out).toContain('class="term"');
    expect(out).toContain("page&nbsp;size");
    expect(plain(out)).toBe("page&nbsp;size here");
  });
});

describe("splitTags properties", () => {
  test("joining the parts always gives the input back", () => {
    const piece = fc.oneof(
      fc.constant("<p>"),
      fc.constant("</p>"),
      fc.constant('<span data-desc="a>b">'),
      fc.constant("<span data-x='c>d'>"),
      fc.constant("<!-- c > d -->"),
      fc.constant("<"),
      fc.constant(">"),
      fc.constant("text"),
      fc.string({ maxLength: 8 }),
    );
    fc.assert(
      fc.property(fc.array(piece, { maxLength: 12 }), (parts) => {
        const html = parts.join("");
        expect(splitTags(html).join("")).toBe(html);
      }),
      { numRuns: 300 },
    );
  });

  test("a comment stays one part and a tag with > inside quotes is not split", () => {
    expect(splitTags("a<!-- x > y -->b")).toEqual(["a", "<!-- x > y -->", "b"]);
    expect(splitTags('<span data-desc="a>b">x</span>')).toEqual(['<span data-desc="a>b">', "x", "</span>"]);
  });
});

describe("normalizeConcepts properties", () => {
  test("keeps valid unique terms, drops short/duplicate/empty entries with a warning", () => {
    const rawArb = fc.array(
      fc.record({
        term: fc.oneof(fc.constant("page"), fc.constant("PAGE"), fc.constant("a"), fc.constant("  "), termArb),
        explain: fc.oneof(fc.constant(""), fc.constant("  "), fc.constant("because"), fc.string({ maxLength: 10 })),
      }),
      { maxLength: 8 },
    );
    fc.assert(
      fc.property(rawArb, (raw) => {
        const warnings: string[] = [];
        const out = normalizeConcepts(raw, warnings);
        const keys = out.map((c) => c.term!.toLowerCase());
        expect(new Set(keys).size).toBe(keys.length);
        for (const c of out) {
          expect([...c.term!].length).toBeGreaterThanOrEqual(2);
          expect(c.explain!.length).toBeGreaterThan(0);
          expect(c.explain).toBe(c.explain!.replace(/\s+/g, " ").trim());
        }
        const invalid = raw.filter((r) => !r.term.trim() || !r.explain.trim() || [...r.term.trim()].length < 2).length;
        expect(warnings.length).toBeGreaterThanOrEqual(invalid);
      }),
      { numRuns: 150 },
    );
  });

  test("non-list input warns and gives an empty list", () => {
    const warnings: string[] = [];
    expect(normalizeConcepts({ term: "x" }, warnings)).toEqual([]);
    expect(warnings).toHaveLength(1);
    expect(normalizeConcepts(null, warnings)).toEqual([]);
  });
});
