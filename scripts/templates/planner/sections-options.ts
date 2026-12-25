// Planner page section 6: options, decision matrix, why, sensitivity.

import { escAttr, escHtml } from "../../core/html.ts";
import { decisionSensitivity, weightedTotals } from "./model.ts";
import type { PlanOption } from "./model.ts";
import { chip, field, linkChip, list, num, section, table, wrapHtml, wrapText } from "./ui.ts";
import type { Env, Sec, Tone } from "./ui.ts";

const EPS = 1e-9;

function optionCard(env: Env, o: PlanOption, chosen: boolean, hasDecision: boolean): string {
  const { t } = env;
  const rejected = hasDecision && !chosen && o.rejectedBecause
    ? `<p class="nsx-rejected text-sm"><strong>${escHtml(t.rejected)}:</strong> ${wrapText(env, o.rejectedBecause)}</p>`
    : "";
  const pros = o.pros.length ? `<div><h3 class="nsx-sub mt-2 text-base font-semibold">${escHtml(t.pros)}</h3>${list(o.pros.map((p) => wrapText(env, p)), "nsx-pros list-disc marker:text-success")}</div>` : "";
  const cons = o.cons.length ? `<div><h3 class="nsx-sub mt-2 text-base font-semibold">${escHtml(t.cons)}</h3>${list(o.cons.map((c) => wrapText(env, c)), "nsx-cons list-disc marker:text-danger")}</div>` : "";
  return `<article class="nsx-card nsx-option card card--secondary min-w-0${chosen ? " nsx-chosen border-2 border-success" : ""}" id="${escAttr(o.id)}"${field(`options[${o.id}]`)}>
      <div class="nsx-meta flex flex-wrap items-center gap-2">${chip(o.id, "info")}<strong>${escHtml(o.title)}</strong>${chosen ? chip(t.chosen, "ok") : ""}</div>
      ${o.summary ? `<p>${wrapText(env, o.summary)}</p>` : ""}
      ${pros || cons ? `<div class="nsx-cols grid gap-3 sm:grid-cols-2">${pros}${cons}</div>` : ""}
      ${rejected}
    </article>`;
}

/** The first option with the highest total (option order breaks ties, as in the model). */
function leaderOf(env: Env, totals: Record<string, number>): string | null {
  let best: string | null = null;
  for (const o of env.plan.options) if (best === null || totals[o.id] > totals[best] + EPS) best = o.id;
  return best;
}

function matrix(env: Env, totals: Record<string, number>): string {
  const { plan, t, lang } = env;
  const winner = leaderOf(env, totals);
  const chosen = plan.decision?.chosen;
  const maxScore = 5 * plan.criteria.reduce((sum, c) => sum + c.weight, 0) || 1;
  const win = (id: string) => (id === winner ? " nsx-win" : "");
  const head = [
    escHtml(t.criterion),
    ...plan.options.map(
      (o) => `${escHtml(o.id)} ${escHtml(o.title)}${o.id === chosen ? ` ${chip(t.chosen, "ok")}` : ""}`,
    ),
  ];
  const rows = plan.criteria.map(
    (c) =>
      `<tr class="table__row"><th scope="row" class="table__cell">${escHtml(c.label)} <span class="nsx-muted text-sm text-muted">(${escHtml(t.weight)} ${num(c.weight, lang)})</span></th>${plan.options
        .map((o) => `<td class="nsx-num${win(o.id)} table__cell">${plan.scores[o.id]?.[c.id] ?? "–"}</td>`)
        .join("")}</tr>`,
  );
  rows.push(
    `<tr class="nsx-total table__row"><th scope="row" class="table__cell">${escHtml(t.total)}</th>${plan.options
      .map((o) => {
        const pct = Math.round((totals[o.id] / maxScore) * 100);
        return `<td class="nsx-num${win(o.id)} table__cell"${o.id === winner ? ' data-winner="true"' : ""}><strong>${num(totals[o.id], lang)}</strong><span class="nsx-score-bar progress-bar progress-bar--sm" role="progressbar" aria-valuenow="${pct}" aria-hidden="true"><span class="progress-bar__track"><span class="progress-bar__fill" style="width:${pct}%"></span></span></span></td>`;
      })
      .join("")}</tr>`,
  );
  return `<h3 class="nsx-sub mt-2 text-base font-semibold">${escHtml(t.matrixTitle)}</h3>${table(head, rows, "nsx-matrix")}`;
}

function why(env: Env): string {
  const { plan, t } = env;
  const d = plan.decision;
  if (!d) return "";
  const chosen = plan.options.find((o) => o.id === d.chosen);
  const drivers = d.drivers.length
    ? `<div class="nsx-chips flex flex-wrap items-center gap-1"><span class="nsx-muted text-sm text-muted">${escHtml(t.drivers)}:</span>${d.drivers.map((id) => linkChip(id)).join("")}</div>`
    : "";
  const tone: Record<string, Tone> = { good: "ok", bad: "bad", neutral: "" };
  const consequences = d.consequences.length
    ? `<h3 class="nsx-sub mt-2 text-base font-semibold">${escHtml(t.consequences)}</h3>${list(
        d.consequences.map((c) => `${chip(t.tone[c.tone], tone[c.tone])} ${wrapText(env, c.text)}`),
        "nsx-conseq",
      )}`
    : "";
  return `<div${field("decision")}><h3 class="nsx-sub mt-2 text-base font-semibold">${escHtml(t.whyTitle)}</h3>
      <p class="nsx-lead">${chosen ? `<strong>${escHtml(chosen.id)} ${escHtml(chosen.title)}.</strong> ` : ""}${wrapHtml(env, escHtml(d.because))}</p>
      ${drivers}${consequences}</div>`;
}

function sensitivity(env: Env): string {
  const { plan, t, lang } = env;
  if (plan.options.length < 2 || plan.criteria.length === 0) return "";
  const flips = decisionSensitivity(plan);
  const sentences = flips.map((f) => {
    const crit = plan.criteria.find((c) => c.id === f.criterion);
    const opt = plan.options.find((o) => o.id === f.flipsTo);
    const from = num(crit?.weight ?? 0, lang);
    const to = num(f.atWeight, lang);
    const label = crit?.label ?? f.criterion;
    const name = opt ? opt.title : f.flipsTo;
    const down = f.atWeight < (crit?.weight ?? 0);
    return escHtml((down ? t.sensDown : t.sensUp)(label, from, to, name));
  });
  const body = sentences.length ? list(sentences, "nsx-sens") : `<p>${escHtml(t.sensNone)}</p>`;
  return `<div${field("criteria")}><h3 class="nsx-sub mt-2 text-base font-semibold">${escHtml(t.sensitivityTitle)}</h3>${body}</div>`;
}

export function optionsSection(env: Env): Sec | null {
  const { plan, t } = env;
  if (plan.options.length === 0) return null;
  const totals = weightedTotals(plan);
  const chosen = plan.decision?.chosen;
  let inner = `<div class="nsx-stack flex flex-col gap-3">${plan.options.map((o) => optionCard(env, o, o.id === chosen, !!plan.decision)).join("")}</div>`;
  if (plan.criteria.length) inner += matrix(env, totals);
  inner += why(env);
  inner += sensitivity(env);
  return section("decision-matrix", t.optionsTitle, inner);
}
