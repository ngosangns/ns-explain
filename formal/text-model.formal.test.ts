// Property tests for the remaining pure pieces: glossary merging/casing checks, the copied
// review report, case resolution and check-sources retry rules. Run with `bun test formal`.
import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { checkGlossary } from "../scripts/glossary.ts";
import type { Glossary } from "../scripts/glossary.ts";
import { buildReportText, countLine, nonEmptyAnswers } from "../scripts/src/comments-report.ts";
import type { ReportAnswer, ReportComment } from "../scripts/src/comments-report.ts";
import { CASES, CASE_IDS, resolveCase } from "../scripts/templates/reviewer/cases.ts";
import { checkSources } from "../scripts/templates/planner/sources.ts";

const chars = (set: string, minLength: number, maxLength: number) =>
  fc.array(fc.constantFrom(...set.split("")), { minLength, maxLength }).map((a) => a.join(""));
const glossary = (terms: string[]): Glossary => ({ terms, sources: [], warnings: [], paths: { user: "u", repo: "r" } });

describe("checkGlossary properties", () => {
  test("a pinned term written in its canonical case never warns", () => {
    const termArb = chars("abcXYZ 019-+_.()[]", 2, 12).filter((s) => s.trim() === s && s.trim().length >= 2);
    fc.assert(
      fc.property(termArb, fc.string({ maxLength: 15 }), (term, around) => {
        const warnings: string[] = [];
        checkGlossary({ title: `${around} ${term} ${around}` }, glossary([term]), warnings);
        expect(warnings).toEqual([]);
      }),
      { numRuns: 250 },
    );
  });

  test("a pinned term written in another letter case warns exactly once per spelling pair", () => {
    const variants = ["toolbar", "Toolbar", "TOOLBAR", "toolBar"];
    for (const written of variants) {
      const warnings: string[] = [];
      checkGlossary({ a: written, b: written, nested: { c: [written] } }, glossary(["toolbar"]), warnings);
      if (written === "toolbar") expect(warnings).toEqual([]);
      else {
        expect(warnings).toHaveLength(1);
        expect(warnings[0]).toContain(`"${written}" should be written "toolbar"`);
      }
    }
  });

  test("a pinned term inside a larger word is not a match", () => {
    for (const text of ["toolbars", "mytoolbar", "toolbar_x", "x-toolbar"]) {
      // The canonical spelling matches, and inside a larger word nothing matches.
      const warnings: string[] = [];
      checkGlossary({ text }, glossary(["toolbar"]), warnings);
      expect(warnings).toEqual([]);
    }
    const hyphen: string[] = [];
    checkGlossary({ text: "x-Toolbar" }, glossary(["toolbar"]), hyphen);
    expect(hyphen).toHaveLength(1);
  });

  test("regex characters and Unicode in terms are matched literally and safely", () => {
    const warnings: string[] = [];
    checkGlossary({ text: "use c++ and C# and .NET and Giá" }, glossary(["C++", "C#", ".NET", "giá"]), warnings);
    expect(warnings.some((w) => w.includes('"c++" should be written "C++"'))).toBe(true);
    expect(warnings.some((w) => w.includes('"C#"'))).toBe(false);
    expect(warnings.some((w) => w.includes('".NET"'))).toBe(false);
    expect(warnings.some((w) => w.includes('"Giá" should be written "giá"'))).toBe(true);
    // A dot is literal, not a wildcard: "axb" is not ".NET".
    const literal: string[] = [];
    checkGlossary({ text: "a.b axb" }, glossary(["a.b"]), literal);
    expect(literal).toEqual([]);
    const variant: string[] = [];
    checkGlossary({ text: "A.B" }, glossary(["a.b"]), variant);
    expect(variant).toHaveLength(1);
  });

  test("the longest term wins at the same position", () => {
    const warnings: string[] = [];
    checkGlossary({ text: "Page Size" }, glossary(["page", "page size"]), warnings);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('"Page Size"');
    expect(warnings[0]).toContain('"page size"');
  });
});

describe("report and case properties", () => {
  const commentArb: fc.Arbitrary<ReportComment> = fc.record({
    where: fc.constantFrom("Summary", "Section › Paragraph 1"),
    field: fc.constantFrom("", "title", "phases[P1].goal"),
    excerpt: fc.string({ maxLength: 20 }),
    quote: fc.constantFrom("", "selected words"),
    files: fc.array(fc.constantFrom("a.ts", "b.ts"), { maxLength: 2 }),
    text: fc.string({ minLength: 1, maxLength: 30 }),
  });
  const answerArb: fc.Arbitrary<ReportAnswer> = fc.record({
    label: fc.constantFrom("", "Question"),
    field: fc.constantFrom("", "request.summary"),
    value: fc.string({ maxLength: 20 }),
  });
  const decisionArb = fc.record({
    verdict: fc.constantFrom("" as const, "approve" as const, "request-changes" as const),
    note: fc.string({ maxLength: 20 }),
  });

  test("empty input gives null; non-empty input includes every comment, non-empty answer and the decision", () => {
    fc.assert(
      fc.property(
        fc.array(commentArb, { maxLength: 3 }),
        fc.array(answerArb, { maxLength: 3 }),
        decisionArb,
        (comments, answers, decision) => {
          const text = buildReportText({ title: "T", comments, answers, decision });
          const nonEmpty = nonEmptyAnswers(answers);
          const has = comments.length > 0 || nonEmpty.length > 0 || decision.verdict !== "" || decision.note.trim() !== "";
          if (!has) {
            expect(text).toBeNull();
            return;
          }
          expect(text).not.toBeNull();
          expect(text!.startsWith('# Review comments on "T"')).toBe(true);
          for (const c of comments) expect(text!).toContain(c.text);
          comments.forEach((_, i) => expect(text!).toContain(`## ${i + 1}. `));
          if (nonEmpty.length) {
            expect(text!).toContain("## Answers");
            for (const a of nonEmpty) expect(text!).toContain(a.value.trim());
          }
          if (decision.verdict) expect(text!).toContain(`Verdict: ${decision.verdict}`);
          if (decision.note.trim()) expect(text!).toContain(`Note: ${decision.note.trim()}`);
        },
      ),
      { numRuns: 150 },
    );
  });

  test("an empty report gives null; a decision alone is enough to report", () => {
    expect(buildReportText({ title: "T", comments: [], answers: [], decision: { verdict: "", note: "" } })).toBeNull();
    expect(buildReportText({ title: "T", comments: [], answers: [{ label: "", field: "x", value: "   " }], decision: { verdict: "", note: "  " } })).toBeNull();
    expect(buildReportText({ title: "T", comments: [], answers: [], decision: { verdict: "", note: "why" } })).toContain("decision: note only");
  });

  test("countLine uses singular for one and omits absent parts", () => {
    expect(countLine(1, 1, { verdict: "", note: "" })).toBe("1 comment, 1 answer");
    expect(countLine(2, 0, { verdict: "", note: "" })).toBe("2 comments");
    expect(countLine(0, 0, { verdict: "", note: "" })).toBe("");
    expect(countLine(0, 0, { verdict: "approve", note: "" })).toBe("decision: approve");
    expect(countLine(0, 0, { verdict: "", note: "x" })).toBe("decision: note only");
    expect(countLine(0, 0, { verdict: "request-changes", note: "why" })).toBe(
      "decision: request changes",
    );
  });

  test("resolveCase accepts the documented cases and rejects anything else", () => {
    for (const id of CASE_IDS) {
      const r = resolveCase(id);
      expect("spec" in r && r.spec.id).toBe(id);
      expect("spec" in r && r.spec.sections).toEqual([...CASES[id].sections]);
    }
    expect(resolveCase(undefined)).toEqual({ spec: CASES.change });
    expect(resolveCase("")).toEqual({ spec: CASES.change });
    expect(resolveCase("unknown")).toHaveProperty("error");
    expect(resolveCase(5)).toHaveProperty("error");
    expect(resolveCase("toString")).toHaveProperty("error");
  });
});

describe("checkSources rules", () => {
  const web = (id: string, url: string) => ({ id, kind: "web" as const, url });
  const plain = (id: string) => ({ id, kind: "code" as const, path: "a.ts" });

  test("HEAD is retried with GET only on 403, 405 and 501; other kinds are skipped", async () => {
    for (const status of [403, 405, 501]) {
      const calls: string[] = [];
      const out = await checkSources([web("S", "https://a.test")], {
        timeoutMs: 500,
        fetch: (async (_u: string | URL | Request, init?: RequestInit) => {
          const method = init?.method ?? "GET";
          calls.push(method);
          return new Response(null, { status: method === "HEAD" ? status : 200 });
        }) as typeof fetch,
      });
      expect(calls).toEqual(["HEAD", "GET"]);
      expect(out[0]!.status).toBe(200);
    }
    const calls: string[] = [];
    for (const status of [200, 404, 500]) {
      calls.length = 0;
      await checkSources([web("S", "https://a.test")], {
        timeoutMs: 500,
        fetch: (async (_u: unknown, init?: RequestInit) => {
          calls.push(init?.method ?? "GET");
          return new Response(null, { status });
        }) as typeof fetch,
      });
      expect(calls).toEqual(["HEAD"]);
    }
    const skipped = await checkSources([plain("C1"), web("W", "https://a.test")], {
      timeoutMs: 500,
      fetch: (async () => new Response(null, { status: 200 })) as typeof fetch,
    });
    expect(skipped).toHaveLength(1);
    expect(skipped[0]!.id).toBe("W");
  });

  test("non-http URLs, thrown fetches and hangs become status error, never throw", async () => {
    const out = await checkSources(
      [
        web("ftp", "ftp://a.test/x"),
        web("throw", "https://throw.test"),
        web("hang", "https://hang.test"),
      ],
      {
        timeoutMs: 50,
        fetch: ((input: string | URL | Request) => {
          const url = String(input);
          if (url.startsWith("ftp:")) throw new Error("should not be called");
          if (url.includes("throw")) return Promise.reject(new TypeError("fetch failed"));
          return new Promise<Response>(() => {});
        }) as typeof fetch,
      },
    );
    expect(out.map((r) => r.status)).toEqual(["error", "error", "error"]);
    expect(out[0]!.message).toContain("only http and https");
    expect(out[1]!.message).toContain("fetch failed");
    expect(out[2]!.message).toContain("timeout");
  });
});
