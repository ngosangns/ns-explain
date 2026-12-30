// HeroUI class names used by more than one template.

import { escHtml } from "./html.ts";
import { ICONS } from "./icons.ts";

export type Color = "success" | "warning" | "danger" | "accent" | "default";

export function chipClass(color: Color): string {
  return `chip chip--sm chip--soft chip--${color}`;
}

export function chipSpan(cls: string, text: string): string {
  return `<span class="${cls}"><span class="chip__label">${escHtml(text)}</span></span>`;
}

/**
 * Sections with a toggle, and whether they start open. A section that is not listed always shows: the plain
 * summary (background, problem, fix, plain terms) and the places where the reader has to act.
 */
const FOLD_OPEN: Record<string, boolean> = {
  // Plain material a non-code reader follows, and the point of a review or wording page.
  behavior: true, endToEndFlows: true, review: true, edits: true,
  // Long or code-reader material.
  howToReview: false, evidence: false, components: false, featureTree: false, coverage: false,
  "lenses-creational": false, "lenses-structural": false, "lenses-behavioral": false,
  graph: false, flows: false, skipped: false, plan: false, testResults: false,
  // Planner.
  revision: true, goals: true, "decision-matrix": true,
  starting: false, research: false, risks: false, charts: false,
};

/**
 * A path that shortens in the middle of a narrow box: the far folders give way first, then the parent folder,
 * and the file name (with its line) always shows. CSS does the cut, so the full text stays in the page.
 */
export function shortPath(path: string, line?: number): string {
  const parts = path.split("/");
  const file = parts.pop() ?? path;
  const parent = parts.pop();
  const head = parts.join("/");
  const span = (cls: string, text: string) => `<span class="${cls}">${escHtml(text)}</span>`;
  return `<span class="nsx-path">${head ? span("nsx-path-head", `${head}/`) : ""}${parent != null ? span("nsx-path-parent", `${parent}/`) : ""}` +
    `${span("nsx-path-file", line != null ? `${file}:${line}` : file)}</span>`;
}

const CHEVRON = ICONS["chevron-down"].replace('class="size-4"', 'class="size-4 disclosure__indicator"');

/**
 * One page section: a HeroUI card with its heading. `title` is HTML, escaped by the caller. A section with a
 * toggle is a native `<details>` in HeroUI's disclosure styles; `open` overrides its default state, and `null`
 * means no toggle.
 */
export function sectionCard(
  id: string, title: string, inner: string, extra = "", cls = "", open: boolean | null | undefined = FOLD_OPEN[id],
): string {
  const heading = `<h2 class="card__title text-lg">${title}</h2>`;
  const body = open == null
    ? `${heading}
    ${inner}`
    : `<details class="disclosure nsx-fold"${open ? " open" : ""}>
    <summary class="disclosure__trigger nsx-fold-sum">${heading}${CHEVRON}</summary>
    <div class="disclosure__body nsx-fold-body">${inner}</div>
    </details>`;
  // Joined, not interpolated: Tailwind does not see a class name that `${` follows.
  const classes = ["card card--default scroll-mt-20", cls].filter(Boolean).join(" ");
  return `<section id="sec-${id}" class="${classes}"${extra}>
    ${body}
  </section>`;
}
