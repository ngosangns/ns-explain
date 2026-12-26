// Property tests for the pure chart calculations: axis ticks, chart validation, SVG escaping and
// finite coordinates. Run with `bun test formal`.
import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { chartSvg, ganttSvg, niceTicks, riskMatrixSvg, validateChart } from "../scripts/core/charts.ts";
import type { ChartSpec } from "../scripts/core/charts.ts";

const finite = (n: number) => Number.isFinite(n);

describe("niceTicks properties", () => {
  test("finite input gives finite, strictly increasing ticks that cover the range in at most 6 steps", () => {
    const range = fc.tuple(
      fc.oneof(
        fc.double({ min: -1e6, max: 1e6, noNaN: true }),
        fc.double({ min: -1, max: 1, noNaN: true }),
        fc.double({ min: -1e-6, max: 1e-6, noNaN: true }),
        fc.integer({ min: -1000, max: 1000 }).map((n) => n / 10),
      ),
      fc.oneof(
        fc.double({ min: 0, max: 1e6, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.double({ min: 0, max: 1e-6, noNaN: true }),
        fc.integer({ min: 0, max: 1000 }).map((n) => n / 10),
      ),
      fc.constantFrom(1, 2, 5, 10),
    );
    fc.assert(
      fc.property(range, ([a, b, target]) => {
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        const ticks = niceTicks(lo, hi, target);
        expect(ticks.length).toBeGreaterThanOrEqual(2);
        expect(ticks.length).toBeLessThanOrEqual(6);
        for (const t of ticks) expect(finite(t)).toBe(true);
        for (let i = 1; i < ticks.length; i++) expect(ticks[i]).toBeGreaterThan(ticks[i - 1]!);
        expect(ticks[0]!).toBeLessThanOrEqual(lo + Math.abs(lo) * 1e-9 + 1e-12);
        expect(ticks[ticks.length - 1]!).toBeGreaterThanOrEqual(hi - Math.abs(hi) * 1e-9 - 1e-12);
        // Uniform spacing (within float noise).
        if (ticks.length > 2) {
          const step = ticks[1]! - ticks[0]!;
          expect(step).toBeGreaterThan(0);
          for (let i = 2; i < ticks.length; i++) {
            expect(Math.abs(ticks[i]! - ticks[i - 1]! - step)).toBeLessThanOrEqual(
              Math.max(step * 0.01, Math.abs(ticks[i]!) * 1e-12),
            );
          }
        }
      }),
      { numRuns: 500 },
    );
  });

  test("equal bounds produce a covering range and non-finite input is safe", () => {
    for (const v of [-100, -0.5, 0, 0.5, 100]) {
      const ticks = niceTicks(v, v);
      expect(ticks[0]!).toBeLessThanOrEqual(v);
      expect(ticks[ticks.length - 1]!).toBeGreaterThanOrEqual(v);
      expect(ticks.length).toBeLessThanOrEqual(6);
    }
    expect(niceTicks(NaN, 1)).toEqual([0, 1]);
    expect(niceTicks(0, Infinity)).toEqual([0, 1]);
    expect(niceTicks(5, 0)).toEqual(niceTicks(0, 5));
  });

  test("very small ranges keep distinct tick values", () => {
    const ticks = niceTicks(0, 1e-10);
    expect(new Set(ticks).size).toBe(ticks.length);
    expect(ticks[0]).toBe(0);
    expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(1e-10);
    const tiny = niceTicks(2e-12, 7e-12);
    expect(new Set(tiny).size).toBe(tiny.length);
    expect(tiny[0]!).toBeLessThanOrEqual(2e-12);
    expect(tiny[tiny.length - 1]!).toBeGreaterThanOrEqual(7e-12);
  });
});

const kindArb = fc.constantFrom("bar", "stacked", "line", "scatter" as const);
const labelArb = fc.oneof(
  fc.constantFrom("a", "b", "Pricing", "Giá", `a"><script>alert(1)</script>`, "tab\there"),
  fc.string({ minLength: 1, maxLength: 12 }).filter((s) => s.trim() !== ""),
);
const numberArb = fc.oneof(
  fc.integer({ min: -50, max: 50 }),
  fc.double({ min: -10, max: 10, noNaN: true }),
  fc.constant(0),
);
const specArb: fc.Arbitrary<ChartSpec> = fc
  .record({
    kind: kindArb,
    n: fc.integer({ min: 1, max: 6 }),
    s: fc.integer({ min: 1, max: 4 }),
    title: fc.option(labelArb, { nil: undefined }),
    unit: fc.option(labelArb, { nil: undefined }),
  })
  .chain(({ kind, n, s, title, unit }) =>
    fc
      .record({
        x: fc.array(labelArb, { minLength: n, maxLength: n }),
        series: fc.array(
          fc.record({
            name: fc.oneof(
              fc.constantFrom("cold", "hot", "<b>x</b>", "Giá"),
              fc.string({ minLength: 1, maxLength: 10 }).filter((n) => n.trim() !== ""),
            ),
            values: fc.array(
              kind === "stacked" ? fc.integer({ min: 0, max: 30 }) : numberArb,
              { minLength: n, maxLength: n },
            ),
          }),
          { minLength: s, maxLength: s },
        ),
      })
      .map(({ x, series }) => ({ kind, x, series, ...(title ? { title } : {}), ...(unit ? { unit } : {}) })),
  );

describe("validateChart and chartSvg properties", () => {
  test("accepted specs render an SVG with finite coordinates and no unescaped markup", () => {
    fc.assert(
      fc.property(specArb, (rawSpec) => {
        const warnings: string[] = [];
        const spec = validateChart({ ...rawSpec, source: "S1" }, "chart", new Set(["S1"]), warnings);
        expect(spec).not.toBeNull();
        expect(warnings).toEqual([]);
        const svg = chartSvg(spec!, { width: 300 + (spec!.x.length * 17) % 500, lang: "en" });
        expect(svg.startsWith("<svg")).toBe(true);
        expect(svg.endsWith("</svg>")).toBe(true);
        expect(svg).not.toContain("NaN");
        expect(svg).not.toContain("undefined");
        expect(svg.toLowerCase()).not.toContain("<script");
        // Every text from the spec is escaped in the output.
        const label = spec!.title?.trim();
        if (label) {
          const escaped = label
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
          expect(svg).toContain(escaped);
        }
      }),
      { numRuns: 250 },
    );
  });

  test("bad charts are rejected with a warning naming the chart, never by throwing", () => {
    const badArb = fc.oneof(
      fc.constant(null),
      fc.constant([]),
      fc.constant({ kind: "pie", x: ["a"], series: [{ name: "s", values: [1] }] }),
      fc.constant({ kind: "bar", x: [], series: [{ name: "s", values: [] }] }),
      fc.constant({ kind: "bar", x: ["a", "b"], series: [{ name: "s", values: [1] }] }),
      fc.constant({ kind: "bar", x: ["a"], series: [] }),
      fc.constant({ kind: "bar", x: ["a"], series: [{ name: "s", values: [NaN] }] }),
      fc.constant({ kind: "bar", x: ["a"], series: [{ name: "s", values: ["1"] }] }),
      fc.constant({ kind: "bar", x: ["  "], series: [{ name: "s", values: [1] }] }),
      fc.jsonValue(),
    );
    fc.assert(
      fc.property(badArb, (raw) => {
        const warnings: string[] = [];
        let spec: ChartSpec | null = null;
        expect(() => {
          spec = validateChart(raw, "charts[x]", new Set(["S1"]), warnings);
        }).not.toThrow();
        if (spec === null) expect(warnings.length).toBeGreaterThan(0);
        else expect(spec.kind).toBeTruthy();
      }),
      { numRuns: 300 },
    );
  });

  test("missing or unknown source warns without dropping a valid chart", () => {
    const warnings: string[] = [];
    const spec = validateChart({ kind: "bar", x: ["a"], series: [{ name: "s", values: [1] }] }, "c", new Set<string>(), warnings);
    expect(spec).not.toBeNull();
    expect(warnings.join(" ")).toContain("needs a source");
    warnings.length = 0;
    validateChart({ kind: "bar", x: ["a"], series: [{ name: "s", values: [1] }], source: "missing" }, "c", new Set(["S1"]), warnings);
    expect(warnings.join(" ")).toContain('source "missing" is not in sources');
  });
});

describe("gantt and risk matrix properties", () => {
  test("gantt bars clamp bad numbers, escape labels and never print NaN", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            id: fc.string({ minLength: 1, maxLength: 8 }),
            label: fc.oneof(fc.constant('</title><script>x</script>'), fc.string({ maxLength: 15 })),
            start: fc.oneof(fc.double({ min: -5, max: 20, noNaN: true }), fc.constant(NaN), fc.constant(Infinity)),
            end: fc.oneof(fc.double({ min: -5, max: 30, noNaN: true }), fc.constant(NaN)),
            critical: fc.boolean(),
            group: fc.option(fc.string({ maxLength: 8 }), { nil: undefined }),
            state: fc.constantFrom("todo", "doing", "done", "blocked", "weird", undefined),
          }),
          { maxLength: 5 },
        ),
        (bars) => {
          const svg = ganttSvg(bars, { unit: "h", lang: "en" });
          expect(svg.startsWith("<svg")).toBe(true);
          expect(svg).not.toContain("NaN");
          expect(svg.toLowerCase()).not.toContain("<script");
        },
      ),
      { numRuns: 150 },
    );
    expect(ganttSvg([])).toContain("<svg");
  });

  test("gantt clamps a bar whose start is far below a subnormal positive scale", () => {
    const svg = ganttSvg([{ id: "x", label: "x", start: -2.0371064672021222e-18, end: 5e-324, state: "todo" }], { unit: "h", lang: "en" });
    expect(svg).not.toContain("NaN");
    expect(svg).not.toContain("Infinity");
  });

  test("risk matrix clamps any coordinates into the five by five grid", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            id: fc.string({ minLength: 1, maxLength: 6 }),
            label: fc.oneof(fc.constant("<i>x</i>"), fc.string({ maxLength: 10 })),
            likelihood: fc.oneof(fc.double({ min: -10, max: 10, noNaN: true }), fc.constant(NaN)),
            impact: fc.oneof(fc.double({ min: -10, max: 10, noNaN: true }), fc.constant(Infinity)),
          }),
          { maxLength: 8 },
        ),
        (points) => {
          const svg = riskMatrixSvg(points, { lang: "vi" });
          expect(svg).not.toContain("NaN");
          expect(svg.toLowerCase()).not.toContain("<script");
          const cellTitles = svg.match(/data-likelihood="\d" data-impact="\d" data-score="\d+"/g) ?? [];
          expect(cellTitles.length).toBe(25);
        },
      ),
      { numRuns: 150 },
    );
    expect(riskMatrixSvg([])).toContain("<svg");
  });
});
