// One row is one reader question. `render` shows `sections` and nothing else.
// Omit `case` and the page stays `change`.

export const CASE_IDS = ["change", "review", "fault", "map", "wording"] as const;

export type CaseId = (typeof CASE_IDS)[number];

export interface CaseSpec {
  id: CaseId;
  /** Section ids, in page order. `flows` is the pseudocode section. */
  sections: readonly string[];
  /** Warn when this field is empty. The page still renders. */
  warnIfMissing: readonly string[];
}

export const CASES: Record<CaseId, CaseSpec> = {
  change: {
    id: "change",
    sections: [
      "background",
      "problem",
      "fix",
      "watch",
      "howToReview",
      "evidence",
      "featureTree",
      "endToEndFlows",
      "lenses.creational",
      "lenses.structural",
      "lenses.behavioral",
      "graph",
      "flows",
      "skipped",
      "plan",
      "testResults",
      "quiz",
    ],
    warnIfMissing: [],
  },
  review: {
    id: "review",
    sections: ["background", "problem", "fix", "howToReview", "evidence", "review", "testResults", "quiz"],
    warnIfMissing: ["review"],
  },
  fault: {
    id: "fault",
    sections: [
      "background",
      "problem",
      "fix",
      "howToReview",
      "evidence",
      "lenses.structural",
      "lenses.behavioral",
      "graph",
      "flows",
      "testResults",
      "quiz",
    ],
    warnIfMissing: ["lenses.behavioral"],
  },
  map: {
    id: "map",
    sections: ["background", "problem", "fix", "howToReview", "evidence", "lenses.structural", "graph", "flows", "quiz"],
    warnIfMissing: ["lenses.structural"],
  },
  wording: {
    id: "wording",
    sections: ["background", "problem", "fix", "howToReview", "evidence", "edits", "quiz"],
    warnIfMissing: ["edits"],
  },
};

export type ResolvedCase =
  | { spec: CaseSpec }
  | { error: string };

/** Missing `case` is `change`. Any other value is an error. Render exits 2 on that error. */
export function resolveCase(raw: unknown): ResolvedCase {
  if (raw == null || raw === "") return { spec: CASES.change };
  if (typeof raw === "string" && Object.hasOwn(CASES, raw)) return { spec: CASES[raw as CaseId] };
  return {
    error: `manifest: unknown case "${String(raw)}" (valid: ${CASE_IDS.join(", ")})`,
  };
}
