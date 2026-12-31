// HeroUI class names used by more than one template.

import { escAttr, escHtml } from "./html.ts";
import { ICONS } from "./icons.ts";

export type Color = "success" | "warning" | "danger" | "accent" | "default";

export function chipClass(color: Color): string {
  return `chip chip--sm chip--soft chip--${color}`;
}

export function chipSpan(cls: string, text: string): string {
  return `<span class="${cls}"><span class="chip__label">${escHtml(text)}</span></span>`;
}

/**
 * Sections with a toggle. All of them start shut. A section that is not listed always shows: the plain
 * summary (background, problem, fix, plain terms) and the places where the reader has to act.
 */
const FOLDS = new Set([
  "terms", "howToReview", "endToEndFlows", "coverage", "lenses", "graph", "flows",
  "testResults", "evidence", "plan",
  // Planner.
  "revision", "goals", "decision-matrix", "starting", "research", "risks", "charts",
]);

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
 * toggle is a native `<details>` in HeroUI's disclosure styles, shut until the reader or a link opens it.
 * `fold: false` drops the toggle.
 */
export function sectionCard(id: string, title: string, inner: string, extra = "", cls = "", fold = FOLDS.has(id)): string {
  const heading = `<h2 class="card__title text-lg">${title}</h2>`;
  const body = !fold
    ? `${heading}
    ${inner}`
    : `<details class="disclosure nsx-fold">
    <summary class="disclosure__trigger nsx-fold-sum">${heading}${CHEVRON}</summary>
    <div class="disclosure__body nsx-fold-body">${inner}</div>
    </details>`;
  const classes = ["card card--default scroll-mt-20", cls].filter(Boolean).join(" ");
  return `<section id="sec-${id}" class="${classes}"${extra}>
    ${body}
  </section>`;
}

/** One tab of the page: a set of sections a reader opens together. */
export interface PageTab { id: string; title: string; html: string }

/**
 * The page's tabs. The shell draws the tab list from `nav`. Without script, and on paper, every page shows,
 * one under the other. An empty tab is left out.
 */
export function pageTabs(tabs: PageTab[]): { sections: string; nav: { id: string; title: string }[] } {
  const kept = tabs.filter((tab) => tab.html);
  return {
    sections: kept.map((tab) =>
      `<div class="nsx-page flex flex-col gap-4 md:gap-6" id="page-${tab.id}">\n  ${tab.html}\n  </div>`).join("\n  "),
    nav: kept.map((tab) => ({ id: tab.id, title: tab.title })),
  };
}

export interface View { key: "user" | "technical"; label: string; html: string; attrs?: string }

/**
 * The user view and the technical view of one thing, as HeroUI tabs. Without script, and on paper, the tab
 * list stays away and every view shows under its own heading. One view alone needs no tabs.
 */
export function viewTabs(id: string, views: View[]): string {
  const tabbed = views.length > 1;
  const list = tabbed
    ? `<div class="tabs__list-container nsx-tablist" hidden><div class="tabs__list" role="tablist" data-orientation="horizontal" aria-label="${escAttr(views.map((v) => v.label).join(" / "))}">${views.map((v, i) =>
      `<button type="button" class="tabs__tab" role="tab" id="${id}-${v.key}-tab" aria-controls="${id}-${v.key}" aria-selected="${!i}" data-selected="${!i}" tabindex="${i ? -1 : 0}">${escHtml(v.label)}</button>`).join("")}</div></div>`
    : "";
  const panels = views.map((v) =>
    `<div class="nsx-view nsx-view--${v.key}" id="${id}-${v.key}"${tabbed ? ` role="tabpanel" tabindex="0" aria-labelledby="${id}-${v.key}-tab"` : ""}${v.attrs ?? ""}><h4 class="nsx-view-head">${escHtml(v.label)}</h4>${v.html}</div>`).join("");
  return `<div class="tabs nsx-views">${list}${panels}</div>`;
}
