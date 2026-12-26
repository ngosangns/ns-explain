// Property tests for the PERT schedule: a DAG gives the earliest-start schedule, the total is the
// longest path, critical steps are exactly the zero-slack ones, declaration order does not change
// the result, and cycles never hang. Run with `bun test formal`.
import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { pertMean, scheduleSteps, taskLines } from "../scripts/templates/planner/model.ts";
import type { Estimate, Phase, Plan, Step, StepState } from "../scripts/templates/planner/model.ts";

const EPS = 1e-9;

function mkStep(over: Partial<Step> & { id: string }): Step {
  return {
    title: over.id,
    detail: "",
    files: [],
    dependsOn: [],
    estimate: null,
    unit: "h",
    verify: `check ${over.id}`,
    owner: "agent",
    state: "todo",
    goals: [],
    ...over,
  };
}

function mkPlan(phases: Phase[], status: Plan["status"] = "draft"): Plan {
  return {
    title: "T",
    oneLiner: "One",
    status,
    request: { original: "", summary: "", constraints: [], clarifications: [] },
    starting: { summary: "", facts: [] },
    goals: [],
    nonGoals: [],
    sources: [],
    findings: [],
    options: [],
    criteria: [],
    scores: {},
    decision: null,
    phases,
    risks: [],
    rabbitHoles: [],
    questions: [],
    assumptions: [],
    charts: [],
    unit: "h",
  };
}

const estimateArb: fc.Arbitrary<Estimate | null> = fc.oneof(
  fc.constant(null),
  fc
    .tuple(fc.integer({ min: 1, max: 20 }), fc.integer({ min: 0, max: 20 }), fc.integer({ min: 0, max: 20 }))
    .map(([o, a, b]) => ({ o, m: o + a, p: o + a + b })),
);

/** A random DAG: step i may only depend on lower-numbered steps. */
const dagArb = fc
  .integer({ min: 1, max: 8 })
  .chain((n) =>
    fc
      .array(
        fc.record({
          depsMask: fc.integer({ min: 0, max: 1 << n }),
          estimate: estimateArb,
          state: fc.constantFrom("todo", "doing", "done", "blocked" as StepState),
        }),
        { minLength: n, maxLength: n },
      )
      .chain((rows) =>
        fc
          .tuple(
            fc.shuffledSubarray([...Array(n).keys()], { minLength: n, maxLength: n }),
            fc.integer({ min: 0, max: 2 }),
          )
          .map(([declOrder, phaseCount]) => {
            const steps: Step[] = rows.map((r, i) => {
              const deps: string[] = [];
              for (let j = 0; j < i; j++) if ((r.depsMask >> j) & 1) deps.push(`s${j}`);
              return mkStep({ id: `s${i}`, dependsOn: deps, estimate: r.estimate, state: r.state });
            });
            const ordered = declOrder.map((i) => steps[i]!);
            const phases: Phase[] = [];
            const per = phaseCount === 0 ? ordered.length : Math.ceil(ordered.length / phaseCount);
            for (let p = 0, id = 0; p < ordered.length; p += per, id++) {
              phases.push({ id: `P${id}`, title: `Phase ${id}`, goal: "", steps: ordered.slice(p, p + per) });
            }
            return { n, steps, phases };
          }),
      ),
  );

function duration(step: Step): number {
  return step.estimate ? pertMean(step.estimate) : 0;
}

/** Independent earliest-start and critical-path reference for a DAG whose deps have lower ids. */
function reference(steps: Step[]) {
  const byId = new Map(steps.map((s) => [s.id, s]));
  const start: Record<string, number> = {};
  const end: Record<string, number> = {};
  for (const s of steps) {
    let st = 0;
    for (const d of s.dependsOn) st = Math.max(st, end[d]!);
    start[s.id] = st;
    end[s.id] = st + duration(s);
  }
  const total = Math.max(0, ...steps.map((s) => end[s.id]!));
  // Longest remaining path from each step, by memo over the DAG.
  const memo = new Map<string, number>();
  const remaining = (id: string): number => {
    const hit = memo.get(id);
    if (hit !== undefined) return hit;
    const s = byId.get(id)!;
    let down = 0;
    for (const other of steps) if (other.dependsOn.includes(id)) down = Math.max(down, remaining(other.id));
    const value = duration(s) + down;
    memo.set(id, value);
    return value;
  };
  const critical = new Set<string>();
  if (total > EPS) {
    for (const s of steps) {
      const latest = total - remaining(s.id);
      if (Math.abs(latest - start[s.id]!) < EPS) critical.add(s.id);
    }
  }
  return { start, end, total, critical };
}

describe("scheduleSteps properties", () => {
  test("a DAG gives earliest starts, longest-path total and exactly the zero-slack critical set", () => {
    fc.assert(
      fc.property(dagArb, ({ steps, phases }) => {
        const plan = mkPlan(phases);
        const s = scheduleSteps(plan);
        const ref = reference(steps);
        expect(s.order.slice().sort()).toEqual(steps.map((x) => x.id).sort());
        expect(s.order).toHaveLength(steps.length);
        for (const step of steps) {
          expect(s.start[step.id]).toBeCloseTo(ref.start[step.id]!, 6);
          expect(s.end[step.id]).toBeCloseTo(ref.end[step.id]!, 6);
          if (step.estimate) expect(s.end[step.id]! - s.start[step.id]!).toBeCloseTo(duration(step), 6);
          else expect(s.end[step.id]!).toBeCloseTo(s.start[step.id]!, 6);
          for (const d of step.dependsOn) {
            expect(s.order.indexOf(d)).toBeLessThan(s.order.indexOf(step.id));
            expect(s.start[step.id]!).toBeGreaterThanOrEqual(s.end[d]! - 1e-9);
          }
        }
        expect(s.total).toBeCloseTo(ref.total, 6);
        expect([...s.critical].sort()).toEqual([...ref.critical].sort());
        expect(s.unestimated.sort()).toEqual(
          steps.filter((x) => !x.estimate).map((x) => x.id).sort(),
        );
      }),
      { numRuns: 300 },
    );
  });

  test("declaration order does not change starts, ends, total or the critical set", () => {
    fc.assert(
      fc.property(dagArb, fc.integer({ min: 0, max: 1000 }), ({ steps, phases }, seed) => {
        const s1 = scheduleSteps(mkPlan(phases));
        const shuffled = steps.slice();
        // Deterministic shuffle from the seed.
        let x = seed + 1;
        for (let i = shuffled.length - 1; i > 0; i--) {
          x = (x * 1103515245 + 12345) & 0x7fffffff;
          const j = x % (i + 1);
          [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
        }
        const s2 = scheduleSteps(mkPlan([{ id: "P", title: "P", goal: "", steps: shuffled }]));
        expect(s2.total).toBeCloseTo(s1.total, 6);
        expect(s2.start).toEqual(s1.start);
        expect(s2.end).toEqual(s1.end);
        expect([...s2.critical].sort()).toEqual([...s1.critical].sort());
      }),
      { numRuns: 200 },
    );
  });

  test("all-zero durations have no critical step", () => {
    const steps = [
      mkStep({ id: "a", estimate: { o: 0, m: 0, p: 0 } }),
      mkStep({ id: "b", dependsOn: ["a"], estimate: { o: 0, m: 0, p: 0 } }),
    ];
    const s = scheduleSteps(mkPlan([{ id: "P", title: "P", goal: "", steps }]));
    expect(s.total).toBe(0);
    expect(s.critical.size).toBe(0);
  });

  test("cycles and self-dependencies terminate with every step placed once", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 7 }),
        fc.array(fc.boolean(), { minLength: 7, maxLength: 7 }),
        fc.array(estimateArb, { minLength: 7, maxLength: 7 }),
        (n, flags, estimates) => {
          const steps: Step[] = [];
          for (let i = 0; i < n; i++) {
            // Every step depends on the next one (a cycle), plus an optional extra edge.
            const deps = [`s${(i + 1) % n}`];
            if (flags[i] && i > 0) deps.push(`s${i - 1}`);
            steps.push(
              mkStep({ id: `s${i}`, dependsOn: [...new Set(deps)], estimate: estimates[i]! }),
            );
          }
          const s = scheduleSteps(mkPlan([{ id: "P", title: "P", goal: "", steps }]));
          expect(s.order.slice().sort()).toEqual(steps.map((x) => x.id).sort());
          expect(s.order).toHaveLength(n);
          for (const id of s.order) {
            expect(Number.isFinite(s.start[id])).toBe(true);
            expect(Number.isFinite(s.end[id])).toBe(true);
            expect(s.end[id]!).toBeGreaterThanOrEqual(s.start[id]! - 1e-9);
          }
          expect(Number.isFinite(s.total)).toBe(true);
          expect(s.total).toBeGreaterThanOrEqual(0);
        },
      ),
      { numRuns: 150 },
    );
  });

  test("a self-dependency does not hang", () => {
    const s = scheduleSteps(
      mkPlan([{ id: "P", title: "P", goal: "", steps: [mkStep({ id: "a", dependsOn: ["a"], estimate: { o: 1, m: 1, p: 1 } })] }]),
    );
    expect(s.order).toEqual(["a"]);
    expect(s.start.a).toBe(0);
    expect(s.total).toBe(1);
    expect([...s.critical]).toEqual(["a"]);
  });
});

describe("taskLines properties", () => {
  test("one line per step in schedule order, checkbox reflects done state, dependencies and verify are shown", () => {
    fc.assert(
      fc.property(dagArb, fc.constantFrom("vi", "en" as const), ({ steps, phases }, lang) => {
        const plan = mkPlan(phases);
        const s = scheduleSteps(plan);
        const lines = taskLines(plan, lang);
        expect(lines).toHaveLength(steps.length);
        const byId = new Map(steps.map((x) => [x.id, x]));
        s.order.forEach((id, i) => {
          const step = byId.get(id)!;
          const line = lines[i]!;
          expect(line.startsWith(step.state === "done" ? "[x] " : "[ ] ")).toBe(true);
          expect(line).toContain(id);
          expect(line).toContain(step.verify);
          for (const d of step.dependsOn) expect(line).toContain(d);
        });
      }),
      { numRuns: 150 },
    );
  });
});
