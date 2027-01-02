import { describe, expect, test } from "bun:test";
import { L10N } from "./templates/reviewer/l10n.ts";
import { renderLens } from "./templates/reviewer/lens.ts";
import { renderQuiz } from "./templates/reviewer/quiz.ts";

const t = L10N.en;
const question = { ask: "What does the page show?", choices: ["Ten rows.", "Fifty rows."], correct: 1, why: "The size is now fifty.", chapter: 0 };

const quiz = (raw: unknown, warnings: string[] = [], large = false) =>
  renderQuiz(raw, { t, concepts: [], warnings, chapters: ["Orders", "Search"], large });

describe("quiz", () => {
  test("each question has its choices, marks the right one, and holds the reason", () => {
    const html = quiz([question]);
    expect(html).toContain('id="sec-quiz"');
    expect(html.match(/data-nsx-choice="/g)).toHaveLength(2);
    expect(html).toContain('data-nsx-choice="1" data-nsx-right');
    expect(html).toContain("The size is now fifty.");
    expect(html).toContain('data-nsx-field="quiz[0]"');
    expect(quiz([question])).toBe(html);
  });

  test("the right answer is not always at the same place", () => {
    const html = quiz(Array.from({ length: 12 }, () => ({ ...question, choices: ["a1", "b2", "c3"], correct: 0 })));
    const first = [...html.matchAll(/role="group"[^>]*><button[^>]*data-nsx-choice="(\d)"/g)].map((m) => m[1]);
    expect(new Set(first).size).toBeGreaterThan(1);
  });

  test("a question that cannot be answered is left out with a warning", () => {
    const warnings: string[] = [];
    expect(quiz([{ ...question, correct: 2 }, { ...question, choices: ["one"] }, { ...question, why: "" }], warnings)).toBe("");
    expect(warnings).toHaveLength(3);
  });

  test("a large change needs a question for each top-level feature", () => {
    const warnings: string[] = [];
    quiz([question], warnings, true);
    expect(warnings).toEqual(['quiz: a large change needs a question for each top-level feature — none has chapter 1 "Search"']);
  });
});

const boxes = [{ id: "a", label: "Button", note: "Sends the order.", kind: "added", path: "a.ts", line: 3 }, { id: "b", label: "Store" }, { id: "c", label: "Mail" }];

describe("how the code works", () => {
  test("a part is drawn as boxes and arrows, with its code link and short text", () => {
    const out = renderLens("behavioral", {
      nodes: boxes, edges: [{ from: "a", to: "b", label: "saves" }, { from: "a", to: "c" }], text: "<p>One order, one mail.</p>",
    }, t, []);
    if ("error" in out) throw new Error(out.error);
    expect(out.paths).toEqual(["a.ts"]);
    expect(out.html).toContain('class="nsx-branches"');
    expect(out.html).toContain('data-path="a.ts"');
    expect(out.html).toContain("saves");
    expect(out.html).toContain("One order, one mail.");
  });

  test("a box that two arrows reach is drawn once, and a ring ends", () => {
    const out = renderLens("structural", { nodes: boxes, edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "c", to: "a" }] }, t, []);
    if ("error" in out) throw new Error(out.error);
    expect(out.html.match(/data-nsx-field=/g)).toHaveLength(3);
    expect(out.html).toContain("nsx-node--again");
  });

  test("a part without a diagram is refused", () => {
    for (const raw of [
      "<p>Words only.</p>",
      { text: "<p>Words only.</p>" },
      { nodes: boxes.slice(0, 2), edges: [] },
      { nodes: boxes, edges: [{ from: "a", to: "b" }] },
      { nodes: boxes.slice(0, 2), edges: [{ from: "a", to: "z" }] },
    ]) {
      const out = renderLens("creational", raw, t, []);
      expect("error" in out ? out.error : "").toStartWith("lenses.creational: no diagram");
    }
  });
});
