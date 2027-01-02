// The "How to review" list on a reviewer page. Every line comes from the manifest, so it is about this change:
// what to try or read, the result to expect, and the place on the page that says more. The renderer adds no
// general advice.

import { escAttr, escHtml } from "../../core/html.ts";
import type { Lang } from "../../core/template.ts";
import { sectionCard } from "../../core/ui.ts";
import type { Copy } from "./l10n.ts";
import { resolveEvidenceSupport, type EndToEndFlow, type EvidenceHunkRef } from "./index.ts";

/** Places that `at` can name besides the targets that evidence can name, with the id each one has on the page. */
const PLACES: Record<string, string> = {
  evidence: "sec-evidence", review: "sec-review", testResults: "sec-testResults", edits: "sec-edits",
  graph: "sec-graph", flows: "sec-flows", featureTree: "sec-featureTree", watch: "sec-watch", quiz: "sec-quiz",
};

const flat = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim();

export function renderHowToReview(raw: unknown, opts: {
  t: Copy;
  lang: Lang;
  warnings: string[];
  flows: EndToEndFlow[];
  hunkRefs: EvidenceHunkRef[];
  hasProblem: boolean;
  hasFix: boolean;
  /** HTML of the other sections: a place must exist in it. */
  sections: string;
}): string {
  const { t, warnings } = opts;
  if (raw == null) return "";
  if (!Array.isArray(raw) || !raw.length) {
    warnings.push("howToReview: needs a list of {check, expect, at} about this change");
    return "";
  }
  const seen = new Set<string>();
  const items = raw.map((item, i) => {
    const where = `howToReview[${i}]`;
    const rec = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const check = flat(rec.check);
    const expect = flat(rec.expect);
    const at = flat(rec.at);
    if (!check) warnings.push(`${where}: missing check — name the action to try or the thing to read in this change`);
    if (!expect) warnings.push(`${where}: missing expect — say the result that means this change is right`);
    if (check && seen.has(check.toLowerCase())) warnings.push(`${where}: the same check is listed twice`);
    seen.add(check.toLowerCase());
    let href = "";
    if (Object.hasOwn(PLACES, at)) {
      if (opts.sections.includes(`id="${PLACES[at]}"`)) href = `#${PLACES[at]}`;
    } else {
      const found = resolveEvidenceSupport(at, t, opts);
      if (found.ok && found.href) href = found.href;
    }
    if (!href) warnings.push(`${where}: at "${at}" names no place on this page — use problem, fix, endToEndFlows[i].steps[j], hunk:path:line, or ${Object.keys(PLACES).join(", ")}`);
    if (!check) return "";
    return `<li data-nsx-field="howToReview[${i}]"><p class="font-medium">${escHtml(check)}</p>` +
      (expect ? `<p><span class="text-muted">${escHtml(t.howTo.expect)}:</span> ${escHtml(expect)}</p>` : "") +
      (href ? `<p><a class="link underline underline-offset-2" href="${escAttr(href)}">${escHtml(t.howTo.open)}</a></p>` : "") +
      `</li>`;
  }).join("");
  return items
    ? sectionCard("howToReview", escHtml(t.howTo.title), `<ol class="list-decimal flex flex-col gap-3 ps-5 text-sm">${items}</ol>`, ' data-nsx-field="howToReview"')
    : "";
}
