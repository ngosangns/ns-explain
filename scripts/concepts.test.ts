// Tests for concept normalization and HTML wrapping. Run with `bun test`.
import { describe, expect, test } from "bun:test";
import { conceptIsPresent, normalizeConcepts, wrapConcepts } from "./core/concepts.ts";
import type { Concept } from "./core/concepts.ts";

const wrap = (html: string, terms: string[], explain = "An explanation.") =>
  wrapConcepts(html, terms.map((term) => ({ term, explain })));

const termSpans = (html: string) => [...html.matchAll(/<span class="term"[^>]*data-term="([^"]*)"[^>]*>([\s\S]*?)<\/span>/g)];

describe("normalizeConcepts", () => {
  test("normalizes NFC and NFD to one entry and collapses whitespace", () => {
    const warnings: string[] = [];
    const out = normalizeConcepts(
      [
        { term: "café", explain: "  A   drink. " },
        { term: "cafe\u0301", explain: "A second drink." },
        { term: "page \t size", explain: "Lines per page." },
      ],
      warnings,
    );
    expect(out.map((c) => c.term)).toEqual(["café", "page size"]);
    expect(out[0].explain).toBe("A drink.");
    expect(warnings.some((w) => w.includes("listed twice"))).toBe(true);
  });

  test("rejects a one-character term with a warning", () => {
    const warnings: string[] = [];
    const out = normalizeConcepts([{ term: "a", explain: "letter" }], warnings);
    expect(out).toEqual([]);
    expect(warnings.join("\n")).toContain("too short");
  });

  test("warns on a missing term or explanation and on a non-list", () => {
    const warnings: string[] = [];
    expect(normalizeConcepts({ term: "x" }, warnings)).toEqual([]);
    expect(normalizeConcepts([{ term: "cache", explain: " " }], warnings)).toEqual([]);
    expect(warnings.join("\n")).toContain("needs both term");
    expect(normalizeConcepts(null, warnings)).toEqual([]);
  });
});

describe("wrapConcepts", () => {
  test("matches NFC text with an NFD term and keeps the original text", () => {
    const html = wrap("<p>Một café ngon.</p>", ["cafe\u0301"]);
    const spans = termSpans(html);
    expect(spans).toHaveLength(1);
    expect(spans[0][1]).toBe("café");
    expect(spans[0][2]).toBe("café");
  });

  test("does not wrap inside a combining mark (NFD word boundary)", () => {
    const html = wrap("<p>tu\u0301 and tu</p>", ["tu"]);
    const spans = termSpans(html);
    expect(spans).toHaveLength(1);
    expect(spans[0][2]).toBe("tu");
    expect(html.startsWith("<p>tu\u0301 and ")).toBe(true);
  });

  test("matches text with collapsed or line-broken spaces", () => {
    const html = wrap("<p>page   size here and page\n size too</p>", ["page size"]);
    expect(termSpans(html)).toHaveLength(2);
    expect(html).toContain(">page   size</span>");
    expect(html).toContain(">page\n size</span>");
  });

  test("never wraps inside an HTML entity and matches the decoded word", () => {
    const amp = wrap("<p>R&amp;D and amp lt</p>", ["amp", "lt", "R&D"]);
    expect(amp).not.toContain("&<span");
    expect(amp).not.toContain("&amp;<");
    expect(amp).toContain('data-term="R&amp;D">R&amp;D</span>');
    expect(amp).toContain('data-term="amp">amp</span>');
    expect(amp).not.toContain('data-term="amp">&amp;');
    expect(amp).not.toContain('data-term="lt">&lt;');
  });

  test("does not split a named entity that looks like a term", () => {
    const html = wrap("<p>AB &copy; CD</p>", ["copy", "AB"]);
    expect(html).not.toContain("&<span");
    const spans = termSpans(html);
    expect(spans.map((s) => s[2])).toEqual(["AB"]);
  });

  test("skips interactive and code elements", () => {
    const html = wrap(
      "<p>cache <a href='/x'>cache</a> <button>cache</button> <label>cache</label> " +
        "<summary>cache</summary> <select><option>cache</option></select> " +
        "<textarea>cache</textarea> <span role='button'>cache</span> <code>cache</code> " +
        "<pre>cache</pre> cache</p>",
      ["cache"],
    );
    expect(termSpans(html)).toHaveLength(2);
    expect(html).toContain("<a href='/x'>cache</a>");
    expect(html).toContain("<button>cache</button>");
    expect(html).toContain("<summary>cache</summary>");
    expect(html).toContain("<code>cache</code>");
    expect(html).toContain("<textarea>cache</textarea>");
  });

  test("skips existing .term, .ref, and <input> does not leak skip state", () => {
    const html = wrap(
      "<p><span class='ref x'>cache</span> <span class='term'>cache</span> <input value='cache'> cache</p>",
      ["cache"],
    );
    expect(termSpans(html)).toHaveLength(1);
    expect(html).toContain('<input value=\'cache\'> <span class="term"');
  });

  test("a one-character term is never wrapped", () => {
    const html = wrap("<p>a cat a</p>", ["a"]);
    expect(html).toBe("<p>a cat a</p>");
  });

  test("longer terms win and boundaries exclude identifiers", () => {
    const html = wrap("<p>page size vs page, pageSize, setTimeout, timeout, Timeout</p>", [
      "page",
      "page size",
      "timeout",
    ]);
    const spans = termSpans(html);
    expect(spans.map((s) => s[2])).toEqual(["page size", "page", "timeout", "Timeout"]);
    expect(html).toContain("pageSize");
  });
});

describe("conceptIsPresent", () => {
  test("finds a wrapped term by its data-term attribute, including entities", () => {
    const wrapped = wrapConcepts("<p>R&amp;D</p>", [{ term: "R&D", explain: "Research." }]);
    expect(conceptIsPresent("R&D", [wrapped], [])).toBe(true);
    expect(conceptIsPresent("R&amp;D", [wrapped], [])).toBe(false);
  });

  test("matches labels in NFC or NFD and decodes entities in labels", () => {
    expect(conceptIsPresent("café", [], ["cafe\u0301"])).toBe(true);
    expect(conceptIsPresent("cafe\u0301", [], ["café"])).toBe(true);
    expect(conceptIsPresent("R&D", [], ["R&amp;D"])).toBe(true);
    expect(conceptIsPresent("timeout", [], ["setTimeout"])).toBe(false);
  });

  test("accepts a pre-normalized Concept list with extra properties", () => {
    const concepts: Concept[] = [{ term: "cache" }];
    expect(wrapConcepts("<p>cache</p>", concepts)).toContain('data-term="cache"');
  });
});
