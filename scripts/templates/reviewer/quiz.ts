// The quiz: questions about the change with answers to pick. It has its own section, and reading never waits
// for it. The right answer and the reason are in the page; src/quiz.ts shows them after a choice.

import { inertTerms, wrapConcepts, type Concept } from "../../core/concepts.ts";
import { escAttr, escHtml } from "../../core/html.ts";
import { sectionCard } from "../../core/ui.ts";
import type { Copy } from "./l10n.ts";

interface Question {
  /** Position in the manifest list: the same in both languages. */
  index: number;
  ask: string;
  choices: string[];
  correct: number;
  why: string;
  /** Position of the top-level feature the question is about. */
  chapter?: number;
}

const flat = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");

function parse(raw: unknown, chapters: number, warnings: string[]): Question[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) {
    warnings.push("quiz: must be a list of {ask, choices, correct, why, chapter?}");
    return [];
  }
  return raw.flatMap((entry, index) => {
    const rec = (entry ?? {}) as Record<string, unknown>;
    const ask = flat(rec.ask);
    const why = flat(rec.why);
    const choices = Array.isArray(rec.choices) ? rec.choices.map(flat) : [];
    const correct = rec.correct;
    const right = typeof correct === "number" && Number.isInteger(correct) && correct >= 0 && correct < choices.length;
    if (!ask || !why || choices.length < 2 || choices.length > 4 || !choices.every(Boolean) || !right) {
      warnings.push(`quiz[${index}] needs ask, why, 2 to 4 choices, and correct (the position of the right one, from 0) — left out`);
      return [];
    }
    let chapter: number | undefined;
    if (rec.chapter != null) {
      if (typeof rec.chapter === "number" && Number.isInteger(rec.chapter) && rec.chapter >= 0 && rec.chapter < chapters)
        chapter = rec.chapter;
      else warnings.push(`quiz[${index}].chapter names no top-level feature (0 to ${chapters - 1})`);
    }
    return [{ index, ask, choices, correct: correct as number, why, ...(chapter == null ? {} : { chapter }) }];
  });
}

/** The order on screen. It depends only on the position, so both languages and every render agree. */
function order(question: number, count: number): number[] {
  const keys = Array.from({ length: count }, (_, i) => ({ i, key: ((question + 1) * 2654435761 + (i + 1) * 40503 * (question + 3)) % 1009 }));
  return keys.sort((a, b) => a.key - b.key || a.i - b.i).map((entry) => entry.i);
}

export function renderQuiz(raw: unknown, opts: {
  t: Copy;
  concepts: Concept[];
  warnings: string[];
  /** Labels of the top-level features, in order. */
  chapters: string[];
  /** True for a change so large that each top-level feature needs its own question. */
  large: boolean;
}): string {
  const { t, concepts, warnings, chapters } = opts;
  const questions = parse(raw, chapters.length, warnings);
  if (opts.large) {
    const bare = chapters.flatMap((label, i) => (questions.some((q) => q.chapter === i) ? [] : [`${i} "${label}"`]));
    if (bare.length) warnings.push(`quiz: a large change needs a question for each top-level feature — none has chapter ${bare.join(", ")}`);
  }
  if (!questions.length) return "";
  const text = (value: string) => wrapConcepts(escHtml(value), concepts);
  const items = questions.map((q) => {
    const id = `quiz-${q.index}`;
    const about = q.chapter == null ? "" : `<p class="text-xs text-muted">${escHtml(chapters[q.chapter] ?? "")}</p>`;
    const choices = order(q.index, q.choices.length).map((i) =>
      `<button type="button" class="nsx-choice" data-nsx-choice="${i}"${i === q.correct ? " data-nsx-right" : ""}><span>${inertTerms(text(q.choices[i]!))}</span></button>`).join("");
    return `<li class="nsx-question" data-nsx-q="${q.index}" data-nsx-field="quiz[${q.index}]">
      ${about}<p class="font-medium" id="${id}">${text(q.ask)}</p>
      <div class="nsx-choices" role="group" aria-labelledby="${id}">${choices}</div>
      <div role="status"><p class="nsx-why text-sm"><strong class="nsx-if-right">${escHtml(t.quiz.right)}</strong><strong class="nsx-if-wrong">${escHtml(t.quiz.wrong)}</strong> ${text(q.why)}</p></div>
    </li>`;
  }).join("");
  return sectionCard("quiz", escHtml(t.quiz.title), `<p class="text-sm text-muted">${escHtml(t.quiz.intro)}</p>
    <ol class="nsx-questions">${items}</ol>
    <div class="flex flex-wrap items-center gap-3">
      <p class="text-sm font-semibold" role="status" data-nsx-score="${escAttr(t.quiz.score)}" hidden></p>
      <button type="button" class="button button--sm button--secondary" data-nsx-quiz-reset hidden>${escHtml(t.quiz.reset)}</button>
    </div>`);
}
