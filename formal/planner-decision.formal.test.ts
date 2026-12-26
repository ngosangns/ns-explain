// Property tests for the weighted decision totals, sensitivity search, risk score and the
// normalization rules of the planner model. Run with `bun test formal`.
import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import {
  decisionSensitivity,
  normalizePlan,
  riskScore,
  weightedTotals,
} from "../scripts/templates/planner/model.ts";
import type { Criterion, Plan, PlanOption } from "../scripts/templates/planner/model.ts";

const EPS = 1e-9;

function mkPlan(
  options: PlanOption[],
  criteria: Criterion[],
  scores: Record<string, Record<string, number>>,
): Plan {
  return {
    title: "T",
    oneLiner: "One",
    status: "draft",
    request: { original: "", summary: "", constraints: [], clarifications: [] },
    starting: { summary: "", facts: [] },
    goals: [],
    nonGoals: [],
    sources: [],
    findings: [],
    options,
    criteria,
    scores,
    decision: null,
    phases: [],
    risks: [],
    rabbitHoles: [],
    questions: [],
    assumptions: [],
    charts: [],
    unit: "h",
  };
}

const optionsArb = fc
  .integer({ min: 1, max: 4 })
  .chain((n) =>
    fc.constant(Array.from({ length: n }, (_, i) => ({ id: `O${i}`, title: `Option ${i}`, summary: "", pros: [], cons: [] }))),
  );
const criteriaArb = fc
  .integer({ min: 0, max: 4 })
  .chain((n) =>
    fc.array(fc.constantFrom(0.5, 1, 1.5, 2, 2.5, 3, 4, 0.25, 0.1), { minLength: n, maxLength: n }),
  )
  .map((weights) => weights.map((w, i) => ({ id: `C${i}`, label: `Criterion ${i}`, weight: w })));
const decisionPlanArb = optionsArb.chain((options) =>
  criteriaArb.chain((criteria) =>
    fc
      .array(fc.option(fc.constantFrom(-1, 0, 1, 2, 3, 4, 5, 6), { nil: undefined }), {
        minLength: options.length * criteria.length,
        maxLength: options.length * criteria.length,
      })
      .map((cells) => {
        const scores: Record<string, Record<string, number>> = {};
        options.forEach((o, oi) => {
          scores[o.id] = {};
          criteria.forEach((c, ci) => {
            const v = cells[oi * criteria.length + ci];
            if (v !== undefined) scores[o.id]![c.id] = v;
          });
        });
        return mkPlan(options, criteria, scores);
      }),
  ),
);

const leaderRef = (plan: Plan, totals: Record<string, number>): string | null => {
  let best: string | null = null;
  for (const o of plan.options) if (best === null || totals[o.id]! > totals[best]! + EPS) best = o.id;
  return best;
};

describe("weightedTotals and decisionSensitivity properties", () => {
  test("weightedTotals is the sum of weight times score, missing scores as zero", () => {
    fc.assert(
      fc.property(decisionPlanArb, (plan) => {
        const totals = weightedTotals(plan);
        for (const o of plan.options) {
          let sum = 0;
          for (const c of plan.criteria) sum += c.weight * (plan.scores[o.id]?.[c.id] ?? 0);
          expect(totals[o.id]).toBeCloseTo(sum, 9);
        }
      }),
      { numRuns: 150 },
    );
  });

  test("sensitivity matches the documented exhaustive search over weights of 0.5 up to 3x the largest", () => {
    fc.assert(
      fc.property(decisionPlanArb, (plan) => {
        const expected = referenceSensitivity(plan);
        expect(decisionSensitivity(plan)).toEqual(expected);
      }),
      { numRuns: 250 },
    );
  });

  test("every reported flip really makes the reported option win at that weight and no closer weight flips", () => {
    fc.assert(
      fc.property(decisionPlanArb, (plan) => {
        if (plan.options.length < 2 || plan.criteria.length === 0) return;
        const totals = weightedTotals(plan);
        const winner = leaderRef(plan, totals);
        if (winner === null) return;
        const maxWeight = Math.max(...plan.criteria.map((c) => c.weight));
        const maxK = Math.floor((3 * maxWeight) / 0.5);
        for (const s of decisionSensitivity(plan)) {
          const c = plan.criteria.find((x) => x.id === s.criterion)!;
          expect(s.atWeight).toBeGreaterThanOrEqual(0);
          expect(Math.abs(s.atWeight / 0.5 - Math.round(s.atWeight / 0.5))).toBeLessThan(EPS);
          const totalAt = (w: number) => {
            const out: Record<string, number> = {};
            for (const o of plan.options) {
              let sum = 0;
              for (const crit of plan.criteria) sum += (crit.id === c.id ? w : crit.weight) * (plan.scores[o.id]?.[crit.id] ?? 0);
              out[o.id] = sum;
            }
            return out;
          };
          const at = totalAt(s.atWeight);
          expect(at[s.flipsTo]!).toBeGreaterThan(at[winner]! + EPS);
          const bestAtWeight = leaderRef(plan, at);
          expect(bestAtWeight).not.toBe(winner);
          // No closer grid weight flips the winner.
          for (let k = 0; k <= maxK; k++) {
            const w = k * 0.5;
            if (Math.abs(w - c.weight) < EPS) continue;
            if (Math.abs(w - c.weight) >= Math.abs(s.atWeight - c.weight) - EPS) continue;
            const t = totalAt(w);
            const top = leaderRef(plan, t)!;
            expect(top === winner || t[top]! <= t[winner]! + EPS).toBe(true);
          }
        }
      }),
      { numRuns: 200 },
    );
  });
});

function referenceSensitivity(plan: Plan) {
  if (plan.options.length < 2 || plan.criteria.length === 0) return [];
  const totals = weightedTotals(plan);
  const winner = leaderRef(plan, totals);
  if (winner === null) return [];
  const maxWeight = Math.max(...plan.criteria.map((c) => c.weight));
  const steps = Math.floor((3 * maxWeight) / 0.5);
  const out: { criterion: string; flipsTo: string; atWeight: number }[] = [];
  for (const c of plan.criteria) {
    let best: { flipsTo: string; atWeight: number } | null = null;
    for (let k = 0; k <= steps; k++) {
      const w = k * 0.5;
      if (Math.abs(w - c.weight) < EPS) continue;
      const t: Record<string, number> = {};
      for (const o of plan.options) {
        let sum = 0;
        for (const crit of plan.criteria) {
          sum += (crit.id === c.id ? w : crit.weight) * (plan.scores[o.id]?.[crit.id] ?? 0);
        }
        t[o.id] = sum;
      }
      const top = leaderRef(plan, t);
      if (top === null || top === winner || t[top]! <= t[winner]! + EPS) continue;
      if (best === null || Math.abs(w - c.weight) < Math.abs(best.atWeight - c.weight) - EPS) {
        best = { flipsTo: top, atWeight: w };
      }
    }
    if (best) out.push({ criterion: c.id, ...best });
  }
  return out;
}

describe("riskScore and normalization properties", () => {
  test("riskScore multiplies likelihood and impact", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 5 }), fc.integer({ min: 1, max: 5 }), (likelihood, impact) => {
        expect(riskScore({ id: "R", text: "t", likelihood, impact, mitigation: "", steps: [] })).toBe(likelihood * impact);
      }),
    );
  });

  test("normalizePlan clamps scores into 1..5, replaces non-positive weights and drops unknown ids", () => {
    fc.assert(
      fc.property(
        fc.double({ min: -10, max: 10, noNaN: true }),
        fc.double({ min: -5, max: 5, noNaN: true }),
        fc.boolean(),
        (score, weight, useUnknown) => {
          const warnings: string[] = [];
          const errors: string[] = [];
          const raw = {
            title: "T",
            request: { original: "r", summary: "s" },
            options: [{ id: "O1", title: "One" }, { id: "O2", title: "Two", rejectedBecause: "no" }],
            criteria: [{ id: "C1", label: "Cost", weight }],
            scores: { O1: { C1: score }, O2: { C1: 3, CX: 5 } },
            decision: { chosen: "O1", because: "b", drivers: [] },
            phases: [
              {
                id: "P1",
                title: "Work",
                steps: [
                  {
                    id: "T1",
                    title: "Do it",
                    verify: "check",
                    dependsOn: useUnknown ? ["NOPE"] : [],
                    estimate: { o: 1, m: 2, p: 3 },
                  },
                ],
              },
            ],
          };
          const plan = normalizePlan(raw, warnings, errors);
          if (useUnknown) {
            expect(errors.join()).toContain('unknown step "NOPE"');
          } else {
            expect(errors).toEqual([]);
          }
          const c = plan.criteria[0]!;
          expect(c.weight).toBeGreaterThan(0);
          if (weight <= 0) expect(c.weight).toBe(1);
          else expect(c.weight).toBe(weight);
          if (!useUnknown) {
            // A bad score is clamped; a good one is kept.
            const got = plan.scores.O1?.C1;
            if (score < 1) expect(got).toBeLessThanOrEqual(1);
            if (score > 5) expect(got).toBeLessThanOrEqual(5);
          }
          expect(plan.scores.O2?.CX).toBeUndefined();
          expect(warnings.join()).toContain("unknown criterion id");
        },
      ),
      { numRuns: 150 },
    );
  });

  test("duplicate ids and dependency cycles are hard errors", () => {
    const parse = (steps: unknown[]) => {
      const warnings: string[] = [];
      const errors: string[] = [];
      normalizePlan(
        {
          request: { original: "r" },
          phases: [{ id: "P1", title: "W", steps }],
        },
        warnings,
        errors,
      );
      return errors;
    };
    expect(parse([{ id: "T1", title: "a", verify: "v" }, { id: "T1", title: "b", verify: "v" }]).join()).toContain(
      "duplicate id",
    );
    expect(
      parse([
        { id: "A", title: "a", verify: "v", dependsOn: ["B"] },
        { id: "B", title: "b", verify: "v", dependsOn: ["A"] },
      ]).join(),
    ).toContain("dependency cycle");
    expect(parse([{ id: "A", title: "a", verify: "v", dependsOn: ["A"] }]).join()).toContain("dependency cycle");
  });
});
