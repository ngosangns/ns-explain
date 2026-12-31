// Planner template: turns a plan manifest into a page. Request, starting point, goals, sourced research,
// options and decision, steps with a dependency graph and schedule, risks, charts, open questions, verdict.

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { REF_RE, checkBareCode, checkRefs, refsIn } from "../../core/refs.ts";
import { escHtml } from "../../core/html.ts";
import { wrapConcepts } from "../../core/concepts.ts";
import { diffManifests } from "../../core/revision.ts";
import type { RevisionChange } from "../../core/revision.ts";
import { checkPlace, holdsQuote } from "../../core/locate.ts";
import { pageTabs } from "../../core/ui.ts";
import type { CodeVersion } from "../../core/target.ts";
import type { RenderContext, Template, TemplateResult } from "../../core/template.ts";
import { CHART_CSS } from "../../core/charts.ts";
import { L10N } from "./l10n.ts";
import { allSteps, normalizePlan } from "./model.ts";
import { chartsSection, questionsSection, verdictSection } from "./sections-end.ts";
import { optionsSection } from "./sections-options.ts";
import { planSection, risksSection } from "./sections-plan.ts";
import { goalsSection, requestSection, researchSection, revisionSection, startingSection, statusStrip } from "./sections-intro.ts";
import { checkSources } from "./sources.ts";
import type { Env, Sec } from "./ui.ts";

const CHECK_TIMEOUT_MS = 8000;
const TAB_TITLES = {
  vi: { request: "Yêu cầu", research: "Research và phương án", work: "Kế hoạch", decide: "Quyết định" },
  en: { request: "Request", research: "Research and options", work: "Plan", decide: "Decide" },
};
const REF_ID_RE = /\[([SF]\d+)\]/g;
const DATA_PATH_RE = /data-path=["']([^"']+)["']/g;

/** `[S9]` or `[F9]` written in an HTML fragment must name a source or finding that exists. */
function checkIdTypos(fragments: [string, string][], env: Env): void {
  const known = new Set([...env.plan.sources.map((s) => s.id), ...env.plan.findings.map((f) => f.id)]);
  for (const [where, html] of fragments) {
    for (const m of html.matchAll(REF_ID_RE)) {
      if (!known.has(m[1])) env.warnings.push(`${where}: "[${m[1]}]" is not a source or finding id`);
    }
  }
}

/**
 * The code must still say what the plan quotes. A `.ref` in a plan can name something that does
 * not exist yet, so only its line number is checked.
 */
function checkCode(authored: [string, string][], env: Env, code: CodeVersion): void {
  for (const [where, html] of authored)
    for (const ref of refsIn(html)) checkPlace(code, `${where}: ref "${ref.label}"`, ref.path, ref.line, undefined, env.warnings);
  for (const s of env.plan.sources) {
    if ((s.kind !== "code" && s.kind !== "doc") || !s.path) continue;
    const where = `sources[${s.id}]`;
    checkPlace(code, where, s.path, s.line, undefined, env.warnings);
    const text = s.quote ? code.read(s.path) : null;
    if (text != null && s.quote && !holdsQuote(text, s.quote))
      env.warnings.push(`${where}: the quote is not in ${s.path} — copy it from the file`);
  }
}

async function render(ctx: RenderContext): Promise<TemplateResult> {
  const { lang, concepts, warnings } = ctx;
  const errors: string[] = [];
  const plan = normalizePlan(ctx.manifest, warnings, errors);
  if (errors.length > 0) {
    for (const e of errors) console.error(`manifest: ${e}`);
    process.exit(2);
  }

  const env: Env = {
    plan,
    t: L10N[lang],
    lang,
    concepts,
    warnings,
    prose: [],
    labels: [],
    fragments: [],
    embed: new Set(),
  };

  // Author-written HTML. Each one is checked for refs, bare code and id typos.
  const authored: [string, string][] = [["oneLiner", plan.oneLiner]];
  if (plan.starting.summary) authored.push(["starting.summary", plan.starting.summary]);
  plan.starting.facts.forEach((f, i) => authored.push([`starting.facts[${i}]`, f.text]));
  for (const f of plan.findings) authored.push([`findings[${f.id}]`, f.text]);
  for (const s of allSteps(plan)) if (s.detail) authored.push([`steps[${s.id}].detail`, s.detail]);
  env.fragments.push(...authored.map(([, html]) => html));
  checkIdTypos(authored, env);
  // The steps change the code, so the check stops when the plan leaves the draft state.
  if (plan.status === "draft") checkCode(authored, env, ctx.code);

  for (const [, html] of authored) for (const m of html.matchAll(DATA_PATH_RE)) env.embed.add(m[1]);
  for (const s of plan.sources) if ((s.kind === "code" || s.kind === "doc") && s.path) env.embed.add(s.path);
  if (authored.some(([, html]) => /class\s*=\s*["'][^"']*\bterm\b/.test(html)))
    warnings.push("hand-written .term span — list the word in concepts and let render wrap it");
  for (const [, html] of authored) {
    for (const m of html.matchAll(REF_RE))
      env.labels.push(m[2].replace(/<[^>]+>/g, "").trim());
  }

  const oneLiner = wrapConcepts(plan.oneLiner, concepts);
  env.prose.push(oneLiner);

  const previous = ctx.options.previous;
  const changes: RevisionChange[] =
    typeof previous === "object" && previous !== null ? diffManifests(previous, ctx.manifest) : [];

  const body: (Sec | null)[] = [
    revisionSection(env, changes),
    requestSection(env),
    startingSection(env),
    goalsSection(env),
    researchSection(env),
    optionsSection(env),
    planSection(env),
    risksSection(env),
    chartsSection(env),
    questionsSection(env),
    verdictSection(env),
  ];
  const shown = body.filter((s): s is Sec => s !== null);
  const pick = (...ids: string[]) => shown.filter((s) => ids.includes(s.id)).map((s) => s.html).join("\n  ");
  const titles = TAB_TITLES[lang];
  // The verdict ends the last tab, after the questions it depends on.
  const { sections, nav } = pageTabs([
    { id: "request", title: titles.request, html: [statusStrip(env), pick("revision", "request", "starting", "goals")].filter(Boolean).join("\n  ") },
    { id: "research", title: titles.research, html: pick("research", "options", "decision-matrix") },
    { id: "work", title: titles.work, html: pick("plan", "risks", "charts") },
    { id: "decide", title: titles.decide, html: pick("questions", "verdict") },
  ]);
  const left = shown.filter((s) => !sections.includes(`id="sec-${s.id}"`)).map((s) => s.id);
  if (left.length) throw new Error(`planner sections without a tab: ${left.join(", ")}`);

  const webSources = plan.sources.filter((s) => s.kind === "web");
  const afterWrite = async () => {
    checkBareCode(authored, warnings);
    if (ctx.options.checkSources !== true) return;
    const results = await checkSources(webSources, { timeoutMs: CHECK_TIMEOUT_MS });
    let failed = 0;
    for (const r of results) {
      if (r.status !== "error" && r.status < 400) continue;
      failed++;
      warnings.push(`source ${r.id} ${r.url} -> ${r.status === "error" ? `error${r.message ? ` (${r.message})` : ""}` : r.status}`);
    }
    console.error(`sources checked: ${results.length - failed} ok, ${failed} failed`);
  };

  return {
    oneLiner,
    sections,
    nav,
    embed: [...env.embed],
    ui: { plain: env.t.plain, comments: env.t.comments },
    css: CHART_CSS,
    prose: env.prose,
    labels: env.labels,
    refFragments: env.fragments,
    afterWrite,
  };
}

export const planner: Template = {
  id: "planner",
  required: ["title", "oneLiner", "request", "phases"],
  summary: {
    vi: "Lên kế hoạch: yêu cầu, điểm xuất phát, research có nguồn, phương án, các bước, rủi ro, câu hỏi mở.",
    en: "Plan work: request, starting point, sourced research, options, steps, risks, open questions.",
  },
  playbook: join(dirname(fileURLToPath(import.meta.url)), "playbook.md"),
  render,
};
