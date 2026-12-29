// Pure builder for the copied review report and for agent prompt payloads. No DOM: comments.ts gathers the parts.
//
// Review feature reference: Lavish Editor - https://github.com/kunchenguid/lavish-axi -
// MIT licence, Copyright (c) 2026 Kun Chen. Version studied: lavish-axi 0.1.66,
// tag lavish-axi-v0.1.66, commit 9bba09e2adb9b00fd2e8e60cf2c197584d789f29.
// This file's prompt/tag/data payloads correspond to Lavish's prompt queue payloads;
// the full part mapping and deliberately omitted features are in the headers of
// scripts/serve.ts and scripts/src/comments.ts and in README.md. No Lavish code is
// copied; if future work adapts any of it, keep Lavish's MIT notice.

export type Verdict = "" | "approve" | "request-changes";

export interface ReportComment {
  /** Location text: section › where. */
  where: string;
  /** Manifest path from `data-nsx-field`, empty when the block has none. */
  field: string;
  excerpt: string;
  quote: string;
  files: string[];
  text: string;
}

export interface ReportAnswer {
  label: string;
  field: string;
  value: string;
}

export interface ReportDecision {
  verdict: Verdict;
  note: string;
}

export interface ReportInput {
  title: string;
  /** Report name; adds the manifest line when set. */
  name?: string;
  comments: ReportComment[];
  /** Only non-empty answers are listed; empty ones are dropped here too. */
  answers: ReportAnswer[];
  decision: ReportDecision;
}

const indent = (s: string) => s.replace(/\n/g, "\n  ");

export function nonEmptyAnswers(answers: ReportAnswer[]): ReportAnswer[] {
  return answers.filter((a) => a.value.trim() !== "");
}

export function hasDecision(d: ReportDecision): boolean {
  return d.verdict !== "" || d.note.trim() !== "";
}

/** "2 comments, 3 answers, decision: request changes." Parts that are absent are left out. */
export function countLine(commentCount: number, answerCount: number, decision: ReportDecision): string {
  const parts: string[] = [];
  if (commentCount) parts.push(`${commentCount} comment${commentCount === 1 ? "" : "s"}`);
  if (answerCount) parts.push(`${answerCount} answer${answerCount === 1 ? "" : "s"}`);
  if (hasDecision(decision)) {
    parts.push(`decision: ${decision.verdict ? decision.verdict.replace(/-/g, " ") : "note only"}`);
  }
  return parts.join(", ");
}

export interface ReviewPromptPayload {
  prompt: string;
  tag: string;
  text: string;
  data: Record<string, unknown>;
}

/**
 * One agent prompt for one ns-explain comment. The prompt text is readable on its
 * own; `data` carries the exact manifest-field anchor so the agent can apply it.
 */
export function buildCommentPrompt(
  report: { title: string; name?: string },
  comment: ReportComment,
): ReviewPromptPayload {
  const lines = [`Comment on ${comment.where || "this page"}`];
  if (comment.field) lines.push(`Field: ${comment.field}`);
  if (comment.quote) lines.push(`Selected: "${comment.quote}"`);
  lines.push(comment.text);
  return {
    prompt: lines.join("\n"),
    tag: "ns-explain-comment",
    text: comment.where || comment.excerpt || report.title,
    data: {
      kind: "ns-explain-comment",
      title: report.title,
      report: report.name ?? "",
      where: comment.where,
      field: comment.field,
      excerpt: comment.excerpt,
      quote: comment.quote,
      files: comment.files,
      comment: comment.text,
    },
  };
}

/** Answers and the decision, when present, as one extra prompt alongside comments. */
export function buildReportPrompt(input: ReportInput): ReviewPromptPayload | null {
  const answers = nonEmptyAnswers(input.answers);
  if (!answers.length && !hasDecision(input.decision)) return null;
  const prompt = buildReportText({ ...input, comments: [], answers, decision: input.decision });
  if (!prompt) return null;
  return {
    prompt,
    tag: "ns-explain-report",
    text: input.title,
    data: {
      kind: "ns-explain-report",
      title: input.title,
      report: input.name ?? "",
      answers,
      decision: input.decision,
    },
  };
}

/** The text to copy, or null when there is nothing to report. */
export function buildReportText(input: ReportInput): string | null {
  const answers = nonEmptyAnswers(input.answers);
  const { comments, decision } = input;
  if (!comments.length && !answers.length && !hasDecision(decision)) return null;

  const lines = [`# Review comments on "${input.title}"`];
  if (input.name) {
    lines.push(`Report: .ns-explain/${input.name}.html (manifest: .ns-explain/${input.name}.json)`);
  }
  lines.push(
    `${countLine(comments.length, answers.length, decision)}. Apply each one to the manifest, then render again.`,
    "",
  );

  comments.forEach((c, i) => {
    lines.push(`## ${i + 1}. ${c.where}`);
    lines.push(`Block: "${c.excerpt}"`);
    if (c.field) lines.push(`Field: ${c.field}`);
    if (c.quote) lines.push(`Selected: "${c.quote}"`);
    if (c.files.length) lines.push(`Files: ${c.files.join(", ")}`);
    lines.push(`Comment: ${indent(c.text)}`, "");
  });

  if (answers.length) {
    lines.push("## Answers");
    answers.forEach((a, i) => {
      lines.push(`### ${i + 1}. ${a.label || a.field}`);
      if (a.field) lines.push(`Field: ${a.field}`);
      lines.push(`Answer: ${indent(a.value.trim())}`, "");
    });
  }

  if (hasDecision(decision)) {
    lines.push("## Decision");
    if (decision.verdict) lines.push(`Verdict: ${decision.verdict}`);
    if (decision.note.trim()) lines.push(`Note: ${indent(decision.note.trim())}`);
    lines.push("");
  }

  return lines.join("\n").trimEnd() + "\n";
}
