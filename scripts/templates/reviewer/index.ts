// Reviewer template: explains a code change. Plain terms for readers, then the code-reader part:
// feature tree, three lenses, diagram, flows, tests.

import { readFile, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { GraphModel } from "../../src/types.ts";
import { escAttr, escHtml, escJson, stripTags } from "../../core/html.ts";
import { diffRows } from "../../core/diff.ts";
import { inertTerms, wrapConcepts } from "../../core/concepts.ts";
import type { Concept } from "../../core/concepts.ts";
import { REF_RE, checkBareCode, refSpan, refsIn } from "../../core/refs.ts";
import { validateGraph } from "../../core/graph.ts";
import { secretDiffReason } from "../../core/secrets.ts";
import { checkHunk, checkPlace, holdsQuote, placeProblem } from "../../core/locate.ts";
import { checkFeatureCoverage, explainProblem } from "../../core/coverage.ts";
import { FILLED, fillHunks, type Filled } from "../../core/hunks.ts";
import type { CoverageResult } from "../../core/coverage.ts";
import type { CodeVersion, Target, TargetRemote } from "../../core/target.ts";
import type { RenderContext, Template, TemplateResult } from "../../core/template.ts";
import { SHARED_COPY } from "../../core/l10n.ts";
import { L10N } from "./l10n.ts";
import { renderHowToReview } from "./how-to.ts";
import { END_TO_END_CSS } from "./flow-css.ts";
import { BEHAVIOR_CSS } from "./behavior-css.ts";
import { BACKGROUND_CSS } from "./background-css.ts";
import { PROBLEM_FIX_CSS } from "./problem-fix-css.ts";
import { VIEWS_CSS } from "./views-css.ts";
import { COVERAGE_CSS } from "./coverage-css.ts";
import { EVIDENCE_CSS } from "./evidence-css.ts";
import {
  EVIDENCE_MAX_TOTAL_BYTES,
  capEvidenceText,
  checkEvidenceUrl,
  prepareLocalArtifact,
  resetArtifactDir,
  safeArtifactName,
  sanitizeEvidenceText,
} from "../../core/evidence.ts";
import type { EvidenceKind } from "../../core/evidence.ts";
import { chipClass, chipSpan, pageTabs, sectionCard, shortPath, viewTabs } from "../../core/ui.ts";
import { ICONS } from "../../core/icons.ts";
import type { Color } from "../../core/ui.ts";
import type { Copy, PlanCopy, ReviewCopy, TestCopy } from "./l10n.ts";
import { resolveCase } from "./cases.ts";
import type { CaseSpec } from "./cases.ts";
import { normalizePlan } from "../planner/model.ts";
import type { Plan, Step } from "../planner/model.ts";

interface TestFailure { name?: string; message?: string }
interface TestRun {
  label?: string; cause?: string;
  passed?: number; total?: number; skipped?: number; failed?: TestFailure[];
}
interface TestCase { kind?: string; name?: string; line?: number; behavior?: string }
interface TestFile { path?: string; line?: number; desc?: string; tests?: TestCase[] }
interface TestResults extends TestRun {
  notRun?: string; command?: string; scope?: string; scopeNote?: string;
  environment?: string; earlier?: TestRun[]; files?: TestFile[]; gaps?: string[];
}
interface Located { path?: string; line?: number }
interface Claim extends Located { claim?: string; holds?: string; proof?: string }
interface Finding extends Located { title?: string; severity?: string; status?: string; scenario?: string; evidence?: string; fix?: string }
interface WatchPoint extends Located { title?: string; level?: string; status?: string; scenario?: string; checked?: string }
interface Review {
  read?: { full?: string[]; partly?: string[]; notRead?: string[] };
  claims?: Claim[]; findings?: Finding[]; beforeMerge?: string[];
}
type BehaviorState = "present" | "none" | "unknown";
interface BehaviorEvidence { stage: "before" | "after"; path?: string; line?: number; quote?: string; note?: string }
interface BehaviorCase {
  trigger: string;
  kind: string;
  beforeState: BehaviorState;
  afterState: BehaviorState;
  before: string;
  after: string;
  evidence: BehaviorEvidence[];
  untraced: string[];
}
interface BehaviorSet { cases: BehaviorCase[]; untraced: string[] }
interface BackgroundModel {
  product: string;
  terms: EndToEndTerm[];
}
interface ProblemModel {
  what: string;
  cause: string;
  causeState: "known" | "unknown";
  technical: string;
}
interface FixModel {
  what: string;
  why: string;
  /** What the fix costs or leaves undone; empty when the writer names nothing. */
  cost: string;
  technical: string;
}
export interface EvidenceHunkRef { path: string; line?: number }
interface EvidenceItem {
  index: number;
  kind: EvidenceKind;
  title: string;
  supportLabel: string;
  supportHref?: string;
  source: string;
  when: string;
  stage?: "before" | "after";
  url?: string;
  relPath?: string;
  text?: string;
  alt?: string;
  size?: number;
  redacted: boolean;
  truncated: boolean;
  isRemote: boolean;
  leftOut?: string;
}
interface DiffNote { line?: number; oldLine?: number; text: string }
interface FeatureHunk { path: string; line?: number; diff: string; explain: string; technical?: string; notes?: DiffNote[] }
interface SelfCheck { ask: string; answer: string }
interface FeatureChange {
  kind?: string; text?: string; old?: string; new?: string; hunks: FeatureHunk[];
  behavior: BehaviorSet; field: string;
}
interface FeatureNode { label: string; readFirst?: string; selfCheck?: SelfCheck[]; children: FeatureNode[]; changes: FeatureChange[] }
interface LegacyGroup { group?: string; items?: unknown[] }
interface EndToEndTerm { term: string; explain: string }
interface EndToEndStep {
  plain: string;
  detail?: string;
  terms: EndToEndTerm[];
  change: "same" | "added" | "modified" | "removed";
  trigger: string;
  beforeState: BehaviorState;
  afterState: BehaviorState;
  before: string;
  after: string;
  evidence: BehaviorEvidence[];
  behaviorUntraced: string[];
  branch: string;
}
export interface EndToEndFlow { title: string; steps: EndToEndStep[]; untraced: string[] }
const FT_CLASS: Record<string, string> = { added: "ft-added", modified: "ft-modified", removed: "ft-removed" };
const FT_KINDS = new Set(["added", "modified", "removed"]);
const END_CHANGES = new Set(["same", "added", "modified", "removed"]);
const BEHAVIOR_STATES = new Set<BehaviorState>(["present", "none", "unknown"]);
const BEHAVIOR_KINDS = new Set(["main", "error", "edge", "wait", "retry"]);

const flatText = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim();

function parseNotes(raw: unknown, where: string, warnings: string[]): string[] {
  const out: string[] = [];
  if (typeof raw === "string") {
    const note = flatText(raw);
    if (note) {
      out.push(note);
      checkFeaturesOnly(where, [note], warnings);
    }
  } else if (Array.isArray(raw)) {
    raw.forEach((item, i) => {
      const note = flatText(item);
      if (note) {
        out.push(note);
        checkFeaturesOnly(`${where}[${i}]`, [note], warnings);
      } else warnings.push(`${where}[${i}]: empty note — say what was not established`);
    });
  } else if (raw != null) {
    warnings.push(`${where}: expected a sentence or a list of sentences`);
  }
  return out;
}

function normalizeBackground(raw: unknown, warnings: string[]): BackgroundModel | null {
  if (raw == null) return null;
  if (!isObject(raw)) {
    warnings.push("background: expected an object with product and terms");
    return null;
  }
  const rec = raw as Record<string, unknown>;
  const product = flatText(rec.product);
  if (!product) warnings.push("background: missing product — say in everyday words what the product is and who uses it");
  else checkFeaturesOnly("background.product", [product], warnings);

  const terms: EndToEndTerm[] = [];
  if (rec.terms != null && !Array.isArray(rec.terms))
    warnings.push("background: terms must be a list of {term, explain}");
  if (Array.isArray(rec.terms)) {
    rec.terms.forEach((termRaw, i) => {
      const at = `background.terms[${i}]`;
      if (!isObject(termRaw)) {
        warnings.push(`${at}: term is not an object`);
        return;
      }
      const tr = termRaw as Record<string, unknown>;
      const term = flatText(tr.term);
      const explain = flatText(tr.explain);
      if (!term) warnings.push(`${at}: missing term`);
      if (!explain) warnings.push(`${at}: missing explain — say what the term means in everyday words`);
      else checkFeaturesOnly(`${at}.explain`, [explain], warnings);
      if (term && explain) terms.push({ term, explain });
    });
  }
  if (!terms.length) warnings.push("background: terms needs at least one {term, explain} in everyday words");
  return { product, terms };
}

/** The few words to know, in their own section so the background stays short. */
function renderTerms(bg: BackgroundModel, t: Copy, concepts: Concept[]): string {
  if (!bg.terms.length) return "";
  const terms = bg.terms.map((term, i) =>
    `<div class="nsx-bg-term" data-nsx-field="background.terms[${i}]"><dt>${escHtml(term.term)}</dt><dd>${wrapConcepts(escHtml(term.explain), concepts)}</dd></div>`,
  ).join("");
  return sectionCard("terms", escHtml(t.background.terms), `<dl class="nsx-bg-term-list">${terms}</dl>`, ' data-nsx-field="background.terms"');
}

function normalizeProblem(raw: unknown, warnings: string[]): ProblemModel | null {
  if (raw == null) return null;
  if (!isObject(raw)) {
    warnings.push("problem: expected an object with what, who, when, and cause");
    return null;
  }
  const rec = raw as Record<string, unknown>;
  const field = (key: "what", hint: string): string => {
    const value = flatText(rec[key]);
    if (!value) warnings.push(`problem: missing ${key} — ${hint}`);
    else checkFeaturesOnly(`problem.${key}`, [value], warnings);
    return value;
  };
  const what = field("what", "say in plain words what was wrong or missing, and who saw it when");
  const cause = flatText(rec.cause);
  let causeState: "known" | "unknown" = cause ? "known" : "unknown";
  if (rec.causeState != null && rec.causeState !== "") {
    const state = String(rec.causeState).trim().toLowerCase();
    if (state !== "known" && state !== "unknown")
      warnings.push('problem: causeState must be "known" or "unknown"');
    else causeState = state;
  }
  if (causeState === "known" && !cause)
    warnings.push("problem: missing cause — say what caused it, or set causeState unknown and say the cause cannot be established");
  if (cause) checkFeaturesOnly("problem.cause", [cause], warnings);
  return { what, cause, causeState, technical: technicalView(rec.technical, "problem", warnings) };
}

function normalizeFix(raw: unknown, warnings: string[]): FixModel | null {
  if (raw == null) return null;
  if (!isObject(raw)) {
    warnings.push("fix: expected an object with what and why");
    return null;
  }
  const rec = raw as Record<string, unknown>;
  const field = (key: "what" | "why", hint: string): string => {
    const value = flatText(rec[key]);
    if (!value) warnings.push(`fix: missing ${key} — ${hint}`);
    else checkFeaturesOnly(`fix.${key}`, [value], warnings);
    return value;
  };
  const what = field("what", "say in plain words what was done");
  const why = field("why", "say in plain words why this way was chosen");
  const cost = flatText(rec.cost);
  if (cost) checkFeaturesOnly("fix.cost", [cost], warnings);
  return { what, why, cost, technical: technicalView(rec.technical, "fix", warnings) };
}

/** The code reader's side of `problem` and `fix`: an HTML fragment, where code names belong. */
function technicalView(raw: unknown, where: "problem" | "fix", warnings: string[]): string {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value)
    warnings.push(`${where}: missing technical — explain the same ${where} for a code reader (HTML fragment; name the parts with .ref spans)`);
  return value;
}

function normPath(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
}

/** What was wrong and how it was fixed, in one card: the plain view and the technical view. */
function renderOverview(
  bg: BackgroundModel | null, problem: ProblemModel | null, fix: FixModel | null, t: Copy, concepts: Concept[],
  scale = "",
  first: { label: string; reason: string }[] = [],
): string {
  if (!bg && !problem && !fix) return "";
  const text = (value: string) => wrapConcepts(escHtml(value), concepts);
  const product = bg?.product ? `<p class="nsx-about" data-nsx-field="background.product">${text(bg.product)}</p>` : "";
  const row = (field: string, label: string, html: string, id = "") =>
    `<div class="nsx-pf-field"${id ? ` id="${id}"` : ""} data-nsx-field="${field}"><dt>${escHtml(label)}</dt><dd>${html}</dd></div>`;
  const rows: string[] = [];
  if (problem) {
    const cause = problem.cause
      ? text(problem.cause) + (problem.causeState === "unknown"
        ? ` <span class="nsx-pf-cause-unknown">(${escHtml(t.problem.causeUnknownTag)})</span>` : "")
      : `<span class="nsx-pf-cause-unknown">${escHtml(t.problem.causeUnknown)}</span>`;
    rows.push(row("problem.what", t.problem.what, text(problem.what), "sec-problem"), row("problem.cause", t.problem.cause, cause));
  }
  if (fix) rows.push(row("fix.what", t.fix.what, text(fix.what), "sec-fix"), row("fix.why", t.fix.why, text(fix.why)));
  if (fix?.cost) rows.push(row("fix.cost", t.fix.cost, text(fix.cost)));
  const user = rows.length ? `<dl class="nsx-pf-grid">${rows.join("")}</dl>` : "";
  const technical = ([["problem.technical", t.problem.title, problem?.technical], ["fix.technical", t.fix.title, fix?.technical]] as const)
    .filter(([, , html]) => Boolean(html))
    .map(([field, label, html]) =>
      `<div data-nsx-field="${field}"><h5 class="nsx-view-head">${escHtml(label)}</h5><div class="typography-prose nsx-prose">${wrapConcepts(html!, concepts)}</div></div>`)
    .join("");
  const views = technical
    ? viewTabs("nsx-views-overview", [
      { key: "user", label: t.views.user, html: user },
      { key: "technical", label: t.views.technical, html: technical },
    ])
    : user;
  return sectionCard("overview", escHtml(t.overview), `<div class="nsx-pf">${scale ? `<p class="nsx-scale text-sm text-muted">${escHtml(scale)}</p>` : ""}${first.map((item, i) =>
    `<p class="nsx-first text-sm" data-nsx-field="featureTree"><strong>${escHtml(t.readFirst)}:</strong> <a class="link" href="#sec-featureTree">${text(item.label)}</a> — ${text(item.reason)}</p>`).join("")}${product}${views}</div>`, ' data-nsx-field="problem"');
}

/** A note sits under its line: `line` counts in the new file, `oldLine` in the old one (a removed line). */
const noteOn = (note: DiffNote, row: { old: string; neu: string }) =>
  note.line != null ? row.neu === String(note.line) : row.old === String(note.oldLine);

/** A hunk with more changed lines than this needs notes on the lines, not one sentence for all of it. */
const NOTES_FROM_LINES = 60;

function diffHtml(diff: string, startLine?: number, notes: DiffNote[] = []): string {
  const rows = diffRows(diff, startLine);
  if (!rows.length) return "";
  return rows.map((row) => {
    const text = escHtml(row.text) || "&#8203;";
    const here = notes.filter((note) => noteOn(note, row));
    return `<span class="ft-diff-row ft-${row.kind}">` +
      `<span class="ft-ln" aria-hidden="true"><span class="ft-lno">${row.old}</span><span class="ft-lnn">${row.neu}</span></span>` +
      `<span class="ft-code">${text}</span></span>` +
      here.map((note) => `<span class="ft-note">${escHtml(note.text)}</span>`).join("");
  }).join("");
}

/**
 * A file path the page can copy: the full path in `data-nsx-path`, a shortened
 * rendering that keeps the file name visible, and a copy button added by the
 * runtime (`enhancePaths`).
 */
function filePath(path: string, line?: number): string {
  const full = line != null ? `${path}:${line}` : path;
  return `<code class="nsx-filepath font-mono wrap-anywhere" data-nsx-path="${escAttr(full)}">${shortPath(path, line)}</code>`;
}

/** A path inside a plain list entry; folder entries (ending in /) keep their raw text. */
function listPath(value: string): string {
  if (value.endsWith("/")) {
    return `<code class="nsx-filepath font-mono wrap-anywhere" data-nsx-path="${escAttr(value)}">${escHtml(value)}</code>`;
  }
  return filePath(value);
}

/** One diff, everywhere diffs show: what it does, then the code, in one column. */
function hunkItem(
  id: string,
  hunk: FeatureHunk,
  opts: { where?: string; heading?: string; cls?: string; attrs?: string; read?: boolean },
  t: Copy,
  concepts: Concept[],
): string {
  const textOf = (value: string) => wrapConcepts(escHtml(value), concepts);
  const para = (cls: string, value: string) => `<p class="${cls} text-sm wrap-break-word">${textOf(value)}</p>`;
  const explain = hunk.explain ? para("ft-explain", hunk.explain) : "";
  const about = hunk.technical
    ? viewTabs(id, [
      ...explain ? [{ key: "user" as const, label: t.views.user, html: explain }] : [],
      { key: "technical" as const, label: t.views.technical, html: para("ft-technical", hunk.technical) },
    ])
    : explain;
  const at = hunk.line != null ? `${hunk.path}:${hunk.line}` : hunk.path;
  return `<li class="${["ft-hunk flex min-w-0 flex-col gap-1", opts.cls].filter(Boolean).join(" ")}"${opts.attrs ?? ""}>` +
    (opts.where ? `<p class="ft-where text-xs text-muted">${textOf(opts.where)}</p>` : "") +
    (opts.heading ? `<p class="ft-heading text-xs font-medium text-muted">${escHtml(opts.heading)}</p>` : "") +
    about +
    `<p class="ft-path font-mono text-xs text-muted wrap-anywhere">${filePath(hunk.path, hunk.line)}</p>` +
    `<pre tabindex="0" class="ft-diff surface surface--secondary rounded-xl font-mono text-xs leading-5" data-nsx-at="${escAttr(at)}">${diffHtml(hunk.diff, hunk.line, hunk.notes)}</pre>` +
    (opts.read ? `<label class="nsx-read text-sm"><input type="checkbox" data-nsx-read="${escAttr(at)}"> ${escHtml(t.read.tick)}</label>` : "") +
    `<p class="ft-codehint text-xs text-muted">${escHtml(t.codeHint)}</p></li>`;
}

/**
 * The floating dialog of one tree item. It is a native popover, so it opens without script; the page script
 * turns it into a modal dialog. `trigger` opens it with `popovertarget="${id}"`.
 */
function diffDialog(id: string, title: string, body: string, close: string): string {
  return `<dialog popover id="${id}" class="ft-changes modal__dialog modal__dialog--lg" aria-labelledby="${id}-title">` +
    `<div class="nsx-dlg-head"><h3 class="nsx-dlg-title" id="${id}-title">${title}</h3>` +
    `<button type="button" class="nsx-dlg-close close-button close-button--default" popovertarget="${id}" popovertargetaction="hide" aria-label="${escAttr(close)}">${ICONS.x}</button></div>` +
    `<div class="nsx-dlg-body">${body}</div></dialog>`;
}

const hunkId = (path: string, line?: number) => `nsx-hunk-${normPath(path).replace(/[^\w]+/g, "-")}-${line ?? 0}`;

function featureHunks(raw: unknown): EvidenceHunkRef[] {
  const out: EvidenceHunkRef[] = [];
  const seen = new Set<string>();
  const add = (h: unknown) => {
    if (!isObject(h)) return;
    const hr = h as Record<string, unknown>;
    const path = flatText(hr.path);
    if (!path) return;
    const line = typeof hr.line === "number" && Number.isFinite(hr.line) ? hr.line : undefined;
    const key = `${normPath(path)}\0${line ?? ""}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ path: normPath(path), ...(line != null ? { line } : {}) });
  };
  const walk = (value: unknown) => {
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
      return;
    }
    if (!isObject(value)) return;
    const rec = value as Record<string, unknown>;
    if (Array.isArray(rec.hunks)) for (const h of rec.hunks) add(h);
    for (const child of Object.values(rec)) walk(child);
  };
  walk(raw);
  return out;
}

interface EvidenceSupport {
  ok: boolean;
  label: string;
  href?: string;
}

export function resolveEvidenceSupport(raw: unknown, t: Copy, opts: {
  hasProblem: boolean;
  hasFix: boolean;
  flows: EndToEndFlow[];
  hunkRefs: EvidenceHunkRef[];
}): EvidenceSupport {
  const value = flatText(raw);
  if (!value) return { ok: false, label: "" };
  if (value === "problem")
    return { ok: opts.hasProblem, label: t.evidence.supportProblem, href: opts.hasProblem ? "#sec-problem" : undefined };
  if (value === "fix")
    return { ok: opts.hasFix, label: t.evidence.supportFix, href: opts.hasFix ? "#sec-fix" : undefined };
  const step = value.match(/^endToEndFlows\[(\d+)\]\.steps\[(\d+)\]$/);
  if (step) {
    const fi = Number(step[1]);
    const si = Number(step[2]);
    const flow = opts.flows[fi];
    if (flow && flow.steps[si])
      return {
        ok: true,
        label: t.evidence.supportStep(fi, flow.title, si),
        href: `#nsx-flow-${fi}-step-${si}`,
      };
    return { ok: false, label: value };
  }
  if (value.startsWith("hunk:")) {
    let rest = value.slice(5);
    let line: number | undefined;
    const lm = rest.match(/^(.*):(\d+)$/);
    if (lm) {
      rest = lm[1];
      line = Number(lm[2]);
    }
    const path = normPath(rest);
    if (!path) return { ok: false, label: value };
    const matches = opts.hunkRefs.filter((h) =>
      normPath(h.path) === path && (line == null || h.line == null || h.line === line));
    const label = t.evidence.supportHunk(path, line);
    if (!matches.length) return { ok: false, label };
    return { ok: true, label, href: `#${hunkId(matches[0].path, matches[0].line)}` };
  }
  return { ok: false, label: value };
}

function uniqueArtifactName(file: string, used: Set<string>): string {
  const safe = safeArtifactName(file);
  const dot = safe.lastIndexOf(".");
  const stem = dot > 0 ? safe.slice(0, dot) : safe;
  const ext = dot > 0 ? safe.slice(dot) : "";
  let name = safe;
  let n = 2;
  while (used.has(name.toLowerCase())) name = `${stem}-${n++}${ext}`;
  used.add(name.toLowerCase());
  return name;
}

function looksLikeMediaUrl(url: string, kind: EvidenceKind): boolean {
  if (kind === "screenshot") return /\.(?:png|jpe?g|gif|webp)(?:[?#]|$)/i.test(url);
  if (kind === "video") return /\.(?:mp4|webm|mov|m4v|ogv)(?:[?#]|$)/i.test(url);
  return false;
}

async function normalizeEvidenceItems(raw: unknown, warnings: string[], t: Copy, opts: {
  flows: EndToEndFlow[];
  hunkRefs: EvidenceHunkRef[];
  hasProblem: boolean;
  hasFix: boolean;
  outDir: string;
  name: string;
}): Promise<EvidenceItem[]> {
  const artifactDir = join(opts.outDir, "artifacts", opts.name);
  await resetArtifactDir(artifactDir);
  if (raw == null) return [];
  if (!Array.isArray(raw)) {
    warnings.push("evidence: expected a list of evidence items");
    return [];
  }
  const itemsOut: EvidenceItem[] = [];
  const usedNames = new Set<string>();
  let totalBytes = 0;
  for (let i = 0; i < raw.length; i++) {
    const where = `evidence[${i}]`;
    if (!isObject(raw[i])) {
      warnings.push(`${where}: entry is not an object`);
      continue;
    }
    const rec = raw[i] as Record<string, unknown>;
    const rawKind = flatText(rec.kind).toLowerCase();
    const kindValue = rawKind === "image" ? "screenshot" : rawKind;
    const kinds = new Set<EvidenceKind>(["screenshot", "video", "log", "console", "file"]);
    if (!kinds.has(kindValue as EvidenceKind)) {
      warnings.push(`${where}: kind must be screenshot, video, log, console, or file (got "${rawKind || "empty"}")`);
      continue;
    }
    const kind = kindValue as EvidenceKind;
    const title = flatText(rec.title);
    const source = flatText(rec.source);
    const when = flatText(rec.when);
    if (!title) warnings.push(`${where}: missing title — label what this evidence shows`);
    if (!source) warnings.push(`${where}: missing source — say where it came from`);
    if (!when) warnings.push(`${where}: missing when — say when it was captured or produced`);
    let stage: "before" | "after" | undefined;
    if (rec.stage != null && rec.stage !== "") {
      const st = flatText(rec.stage).toLowerCase();
      if (st === "before" || st === "after") stage = st;
      else warnings.push(`${where}: stage must be before or after`);
    }
    const supportRaw = flatText(rec.supports);
    if (!supportRaw)
      warnings.push(`${where}: missing supports — tie it to problem, fix, endToEndFlows[i].steps[j], or hunk:path:line`);
    const support = resolveEvidenceSupport(supportRaw, t, {
      hasProblem: opts.hasProblem,
      hasFix: opts.hasFix,
      flows: opts.flows,
      hunkRefs: opts.hunkRefs,
    });
    if (supportRaw && !support.ok)
      warnings.push(`${where}.supports: "${supportRaw}" does not point to problem, fix, an end-to-end step, or a feature hunk`);

    const rawUrl = flatText(rec.url);
    const rawFile = flatText(rec.file);
    const rawText = typeof rec.text === "string" ? rec.text : "";
    const alt = flatText(rec.alt) || title;
    let url: string | undefined;
    let relPath: string | undefined;
    let text: string | undefined;
    let size: number | undefined;
    let redacted = false;
    let truncated = false;
    let isRemote = false;
    let leftOut: string | undefined;

    if (kind === "screenshot" || kind === "video") {
      if (rawUrl) {
        const checked = checkEvidenceUrl(rawUrl);
        if (checked.ok) {
          url = checked.url;
          isRemote = true;
        } else {
          leftOut = checked.reason;
          warnings.push(`${where}: left out — ${leftOut}`);
        }
      } else if (rawFile) {
        const sourcePath = resolve(rawFile);
        const info = await stat(sourcePath).catch(() => null);
        if (info && totalBytes + info.size > EVIDENCE_MAX_TOTAL_BYTES) {
          leftOut = "total evidence size would pass the 20 MB cap";
          warnings.push(`${where}: left out — ${leftOut}`);
        } else {
          const fileName = uniqueArtifactName(rawFile, usedNames);
          const prepared = await prepareLocalArtifact(sourcePath, artifactDir, fileName, kind);
          if (!prepared.ok) {
            leftOut = prepared.reason;
            warnings.push(`${where}: left out — ${leftOut}`);
          } else {
            relPath = `artifacts/${opts.name}/${fileName}`;
            size = prepared.size;
            totalBytes += prepared.size ?? 0;
          }
        }
      } else if (rawText) {
        leftOut = "screenshot or video needs a public URL or a local file, not text";
        warnings.push(`${where}: left out — ${leftOut}`);
      } else {
        leftOut = "missing url or file — attach a public link or a local file";
        warnings.push(`${where}: ${leftOut}`);
      }
    } else {
      if (rawUrl) {
        const checked = checkEvidenceUrl(rawUrl);
        if (checked.ok) {
          url = checked.url;
          isRemote = true;
        } else {
          leftOut = checked.reason;
          warnings.push(`${where}: left out — ${leftOut}`);
        }
      } else if (rawFile) {
        const sourcePath = resolve(rawFile);
        const info = await stat(sourcePath).catch(() => null);
        if (!info) {
          leftOut = `file could not be read: ${rawFile}`;
          warnings.push(`${where}: left out — ${leftOut}`);
        } else if (totalBytes + info.size > EVIDENCE_MAX_TOTAL_BYTES) {
          leftOut = "total evidence size would pass the 20 MB cap";
          warnings.push(`${where}: left out — ${leftOut}`);
        } else {
          const fileName = uniqueArtifactName(rawFile, usedNames);
          const prepared = await prepareLocalArtifact(sourcePath, artifactDir, fileName, kind);
          if (!prepared.ok) {
            leftOut = prepared.reason;
            warnings.push(`${where}: left out — ${leftOut}`);
          } else {
            relPath = `artifacts/${opts.name}/${fileName}`;
            size = prepared.size;
            totalBytes += prepared.size ?? 0;
            redacted = Boolean(prepared.redacted);
            truncated = Boolean(prepared.truncated);
            text = prepared.text;
          }
        }
      } else if (rawText) {
        const cleaned = sanitizeEvidenceText(rawText);
        const capped = capEvidenceText(cleaned.text);
        text = capped.text;
        redacted = cleaned.redacted;
        truncated = capped.truncated;
      } else {
        leftOut = "missing url, file, or text — attach a link, a local file, or text";
        warnings.push(`${where}: ${leftOut}`);
      }
    }

    itemsOut.push({
      index: i,
      kind,
      title,
      supportLabel: support.label,
      supportHref: support.href,
      source,
      when,
      ...(stage ? { stage } : {}),
      ...(url ? { url } : {}),
      ...(relPath ? { relPath } : {}),
      ...(text != null ? { text } : {}),
      ...(alt ? { alt } : {}),
      ...(size != null ? { size } : {}),
      redacted,
      truncated,
      isRemote,
      ...(leftOut ? { leftOut } : {}),
    });
  }
  return itemsOut;
}

function renderEvidenceSection(items: EvidenceItem[], t: Copy): string {
  if (!items.length) {
    return sectionCard(
      "evidence",
      escHtml(t.evidence.title),
      `<div class="nsx-ev"><p class="nsx-ev-none">${escHtml(t.evidence.none)}</p></div>`,
      ' data-nsx-field="evidence"',
    );
  }
  const cards = items.map((item) => {
    const chips = [
      chipSpan(`tr-chip ${chipClass("default")}`, t.evidence.kinds[item.kind]),
      item.stage
        ? `<span class="nsx-ev-chip-stage nsx-ev-chip-stage--${escAttr(item.stage)}">${escHtml(item.stage === "before" ? t.evidence.before : t.evidence.after)}</span>`
        : "",
    ].filter(Boolean).join("");
    const support = item.supportHref
      ? `<a class="nsx-comp-link" href="${escAttr(item.supportHref)}">${escHtml(item.supportLabel)}</a>`
      : escHtml(item.supportLabel || "—");
    const meta =
      `<dl class="nsx-ev-meta">` +
        `<div class="nsx-ev-field"><dt>${escHtml(t.evidence.supports)}</dt><dd>${support}</dd></div>` +
        `<div class="nsx-ev-field"><dt>${escHtml(t.evidence.source)}</dt><dd>${escHtml(item.source || "—")}</dd></div>` +
        `<div class="nsx-ev-field"><dt>${escHtml(t.evidence.when)}</dt><dd>${escHtml(item.when || "—")}</dd></div>` +
      `</dl>`;
    const body: string[] = [];
    if (item.leftOut) {
      body.push(`<p class="nsx-ev-note nsx-ev-note--leftout">${escHtml(t.evidence.leftOut)}: ${escHtml(item.leftOut)}</p>`);
    } else {
      const mediaSrc = item.relPath ?? (item.isRemote && item.url && looksLikeMediaUrl(item.url, item.kind) ? item.url : undefined);
      if ((item.kind === "screenshot" || item.kind === "video") && mediaSrc) {
        if (item.kind === "screenshot")
          body.push(
            `<a class="nsx-ev-media" href="${escAttr(mediaSrc)}" target="_blank" rel="noopener noreferrer">` +
              `<img src="${escAttr(mediaSrc)}" alt="${escAttr(item.alt || item.title)}" loading="lazy" referrerpolicy="no-referrer"></a>`,
          );
        else
          body.push(
            `<video class="nsx-ev-media" controls preload="metadata" src="${escAttr(mediaSrc)}"></video>`,
          );
      }
      if (item.text != null && item.kind !== "screenshot" && item.kind !== "video")
        body.push(`<pre tabindex="0" class="nsx-ev-pre">${escHtml(item.text)}</pre>`);
      if (item.url)
        body.push(
          `<p class="nsx-ev-note"><a class="nsx-ev-link" href="${escAttr(item.url)}" target="_blank" rel="noopener noreferrer">${escHtml(t.evidence.remote)}: ${escHtml(item.url)}</a></p>`,
        );
      if (item.relPath) {
        const size = item.size != null ? ` · ${t.evidence.size(item.size)}` : "";
        body.push(
          `<p class="nsx-ev-note"><a class="nsx-ev-link" href="${escAttr(item.relPath)}" target="_blank" rel="noopener" data-nsx-path="${escAttr(item.relPath)}">${escHtml(t.evidence.local)}: ${escHtml(item.relPath)}</a>${escHtml(size)}</p>`,
        );
      }
      if (item.redacted) body.push(`<p class="nsx-ev-note">${escHtml(t.evidence.redacted)}</p>`);
      if (item.truncated) body.push(`<p class="nsx-ev-note">${escHtml(t.evidence.truncated)}</p>`);
    }
    return (
      `<article class="nsx-ev-item" data-nsx-field="evidence[${item.index}]" data-kind="${escAttr(item.kind)}">` +
        `<div class="nsx-ev-head">${chips}<h3 class="nsx-ev-title">${escHtml(item.title || "—")}</h3></div>` +
        `${meta}${body.join("")}</article>`
    );
  }).join("");
  return sectionCard("evidence", escHtml(t.evidence.title), `<div class="nsx-ev">${cards}</div>`, ' data-nsx-field="evidence"');
}

function checkUnexplainedTerms(
  fields: { where: string; text: string }[],
  definitions: EndToEndTerm[],
  warnings: string[],
): void {
  const known = new Set<string>();
  for (const def of definitions) {
    const term = def.term.trim().toLowerCase();
    if (term) known.add(term);
    for (const token of def.term.match(/\b[A-Z][A-Z0-9]{1,}\b/g) ?? []) known.add(token.toLowerCase());
  }
  const seen = new Set<string>();
  for (const field of fields) {
    for (const token of field.text.match(/\b[A-Z][A-Z0-9]{1,}\b/g) ?? []) {
      const key = token.toLowerCase();
      if (known.has(key) || seen.has(key)) continue;
      warnings.push(
        `reader: "${token}" in ${field.where} is not explained — add it to background.terms or explain it in plain words at first use`,
      );
      seen.add(key);
    }
  }
}

function normalizeEvidence(raw: unknown, where: string, code: CodeVersion, warnings: string[]): BehaviorEvidence[] {
  if (raw == null) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  if (raw != null && !Array.isArray(raw) && !isObject(raw))
    warnings.push(`${where}: evidence must be a list of {stage, path?, line?, quote?, note?}`);
  const out: BehaviorEvidence[] = [];
  list.forEach((item, i) => {
    const at = `${where}[${i}]`;
    if (!isObject(item)) {
      warnings.push(`${at}: evidence item is not an object`);
      return;
    }
    const rec = item as Record<string, unknown>;
    const stageRaw = flatText(rec.stage).toLowerCase();
    if (stageRaw !== "before" && stageRaw !== "after") {
      warnings.push(`${at}: stage must be before or after`);
      return;
    }
    const stage = stageRaw as "before" | "after";
    const path = flatText(rec.path);
    let line: number | undefined;
    if (rec.line != null && rec.line !== "") {
      const n = Number(rec.line);
      if (!Number.isInteger(n) || n < 1) warnings.push(`${at}: line "${rec.line}" is not a line number`);
      else line = n;
    }
    const quote = String(rec.quote ?? "").replace(/\r\n/g, "\n").trim();
    const note = flatText(rec.note);
    if (path) {
      if (stage === "before") {
        if (!code.target) {
          warnings.push(`${at}: before evidence for ${path} needs a target so the base version can be read — set target or use a note without path`);
        } else {
          const source = code.readBefore(path);
          if (source == null) {
            warnings.push(`${at}: before evidence path "${path}" is not in the base version`);
          } else {
            if (quote && !holdsQuote(source, quote))
              warnings.push(`${at}: before quote is not in the base version of ${path}`);
            if (line != null) {
              const problem = placeProblem(source, path, line);
              if (problem) warnings.push(`${at}: ${problem} in the base version`);
            }
          }
        }
      } else {
        const source = code.read(path);
        if (source == null) {
          warnings.push(`${at}: after evidence path "${path}" cannot be read from the explained version`);
        } else {
          if (quote && !holdsQuote(source, quote))
            warnings.push(`${at}: after quote is not in ${path}`);
          if (line != null) {
            const problem = placeProblem(source, path, line);
            if (problem) warnings.push(`${at}: ${problem}`);
          }
        }
      }
    }
    out.push({
      stage,
      ...(path ? { path } : {}),
      ...(line != null ? { line } : {}),
      ...(quote ? { quote } : {}),
      ...(note ? { note } : {}),
    });
  });
  return out;
}

function normalizeBehaviorSet(
  raw: unknown,
  where: string,
  code: CodeVersion,
  warnings: string[],
  defaults: { beforeState?: BehaviorState; afterState?: BehaviorState } = {},
): BehaviorSet {
  const empty: BehaviorSet = { cases: [], untraced: [] };
  if (raw == null) return empty;
  let caseRaws: unknown[];
  let topUntraced: unknown;
  if (Array.isArray(raw)) caseRaws = raw;
  else if (isObject(raw)) {
    const rec = raw as Record<string, unknown>;
    if (Array.isArray(rec.cases)) {
      caseRaws = rec.cases;
      topUntraced = rec.untraced;
    } else if (["trigger", "before", "after", "beforeState", "afterState", "evidence"].some((key) => rec[key] != null)) {
      caseRaws = [rec];
    } else {
      warnings.push(`${where}: expected cases, a case object, or a list of cases`);
      return empty;
    }
  } else {
    warnings.push(`${where}: expected a behavior object or a list of cases`);
    return empty;
  }
  if (!caseRaws.length) warnings.push(`${where}: needs at least one behaviour case`);
  const cases: BehaviorCase[] = [];
  caseRaws.forEach((caseRaw, k) => {
    const at = `${where}.cases[${k}]`;
    if (!isObject(caseRaw)) {
      warnings.push(`${at}: behaviour case is not an object`);
      return;
    }
    const rec = caseRaw as Record<string, unknown>;
    const trigger = flatText(rec.trigger);
    if (!trigger) warnings.push(`${at}: missing trigger — say the same condition that leads to the behaviour before and after`);
    else checkFeaturesOnly(`${at}.trigger`, [trigger], warnings);
    let kind = flatText(rec.kind).toLowerCase() || "main";
    if (!BEHAVIOR_KINDS.has(kind)) {
      warnings.push(`${at}: kind must be main, error, edge, wait, or retry (got "${String(rec.kind)}")`);
      kind = "main";
    }
    const before = flatText(rec.before);
    const after = flatText(rec.after);
    const parseState = (value: unknown, key: string, hasText: boolean, fallback: BehaviorState): BehaviorState => {
      if (value == null || String(value).trim() === "") return hasText ? "present" : fallback;
      const state = String(value).trim().toLowerCase();
      if (BEHAVIOR_STATES.has(state as BehaviorState)) return state as BehaviorState;
      warnings.push(`${at}: ${key} must be present, none, or unknown`);
      return hasText ? "present" : fallback;
    };
    const beforeState = parseState(rec.beforeState, "beforeState", before !== "", defaults.beforeState ?? "present");
    const afterState = parseState(rec.afterState, "afterState", after !== "", defaults.afterState ?? "present");
    if (beforeState === "present" && !before)
      warnings.push(`${at}: missing before — say what happened before under this trigger, or set beforeState none/unknown`);
    else if (before) checkFeaturesOnly(`${at}.before`, [before], warnings);
    if (afterState === "present" && !after)
      warnings.push(`${at}: missing after — say what happens now under this trigger`);
    else if (after) checkFeaturesOnly(`${at}.after`, [after], warnings);
    const evidence = normalizeEvidence(rec.evidence, `${at}.evidence`, code, warnings);
    const untraced = parseNotes(rec.untraced, `${at}.untraced`, warnings);
    cases.push({ trigger, kind, beforeState, afterState, before, after, evidence, untraced });
  });
  const untraced = parseNotes(topUntraced, `${where}.untraced`, warnings);
  return { cases, untraced };
}

function evidencePathsIn(raw: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(raw)) {
    for (const item of raw) evidencePathsIn(item, out);
    return out;
  }
  if (!isObject(raw)) return out;
  for (const [key, value] of Object.entries(raw)) {
    if (key === "evidence") {
      const list = Array.isArray(value) ? value : [value];
      for (const item of list) {
        if (!isObject(item)) continue;
        const path = (item as Record<string, unknown>).path;
        if (typeof path === "string" && path.trim()) out.add(path.trim());
      }
    } else {
      evidencePathsIn(value, out);
    }
  }
  return out;
}

/** Paths that `before` evidence opens: they are read from the base version, where their lines are. */
function beforePathsIn(raw: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(raw)) for (const item of raw) beforePathsIn(item, out);
  else if (isObject(raw)) {
    const rec = raw as Record<string, unknown>;
    if (flatText(rec.stage).toLowerCase() === "before" && typeof rec.path === "string" && rec.path.trim() && !("kind" in rec))
      out.add(rec.path.trim());
    for (const value of Object.values(rec)) beforePathsIn(value, out);
  }
  return out;
}

function renderEvidenceItem(ev: BehaviorEvidence, baseKnown: boolean): string {
  const parts: string[] = [];
  // Evidence reads like a code diff line: red with `-` for before, green with `+` for after.
  const sign = ev.stage === "before" ? "-" : "+";
  parts.push(`<span class="nsx-ba-ev-sign" aria-hidden="true">${sign}</span>`);
  if (ev.path) {
    const full = ev.line != null ? `${ev.path}:${ev.line}` : ev.path;
    const base = ev.stage === "before" && baseKnown ? ' data-nsx-open-base="1"' : "";
    parts.push(
      `<button type="button" class="nsx-ba-file button button--ghost button--sm" data-nsx-open-path="${escAttr(ev.path)}" data-nsx-open-line="${ev.line ?? ""}"${base} data-nsx-path="${escAttr(full)}" title="${escAttr(full)}" aria-label="${escAttr(full)}">${shortPath(ev.path, ev.line)}</button>`,
    );
  }
  if (ev.quote) parts.push(`<code class="nsx-ba-quote">${escHtml(ev.quote)}</code>`);
  if (ev.note) parts.push(`<span class="nsx-ba-note">${escHtml(ev.note)}</span>`);
  return `<li class="nsx-ba-ev nsx-ba-ev--${ev.stage}">${parts.join("")}</li>`;
}

function renderBehaviorCases(
  cases: BehaviorCase[],
  untraced: string[],
  t: Copy,
  concepts: Concept[],
  fieldPrefix = "",
  mini = false,
  baseKnown = false,
): string {
  if (!cases.length && !untraced.length) return "";
  const text = (value: string) => wrapConcepts(escHtml(value), concepts);
  const side = (which: "before" | "after", state: BehaviorState, body: string, evidence: BehaviorEvidence[]) => {
    const fallback = state === "none"
      ? (which === "before" ? t.behavior.noBefore : t.behavior.noAfter)
      : state === "unknown"
        ? (which === "before" ? t.behavior.unknownBefore : t.behavior.unknownAfter)
        : "";
    const content = body || fallback;
    const fallbackClass = body ? "" : " nsx-ba-text--fallback";
    const stageEvidence = evidence.filter((e) => e.stage === which);
    const evHtml = stageEvidence.length
      ? `<p class="nsx-ba-evidence-head">${escHtml(t.behavior.evidence)}</p><ul class="nsx-ba-evidence">${stageEvidence.map((e) => renderEvidenceItem(e, baseKnown)).join("")}</ul>`
      : "";
    return (
      `<div class="nsx-ba-side nsx-ba-side--${which}${state === "none" || state === "unknown" ? ` nsx-ba-side--${state}` : ""}">` +
      `<div class="nsx-ba-side-h">${escHtml(which === "before" ? t.behavior.before : t.behavior.after)}</div>` +
      `<p class="nsx-ba-text${fallbackClass}">${content ? text(content) : "—"}</p>${evHtml}</div>`
    );
  };
  const cards = cases.map((c, i) => {
    const kindLabel = c.kind && c.kind !== "main" ? (t.behavior.kinds as Record<string, string>)[c.kind] ?? c.kind : "";
    const trigger = c.trigger
      ? `<span class="nsx-ba-trigger-k">${escHtml(t.behavior.trigger)}:</span> <span class="nsx-ba-trigger">${text(c.trigger)}</span>`
      : "";
    const tag = kindLabel ? `<span class="chip chip--sm chip--default">${escHtml(kindLabel)}</span>` : "";
    const untracedHtml = c.untraced.length
      ? `<p class="nsx-ba-untraced"><span class="nsx-ba-untraced-k">${escHtml(t.behavior.untraced)}:</span> ${c.untraced.map(text).join("; ")}</p>`
      : "";
    const field = fieldPrefix ? ` data-nsx-field="${escAttr(`${fieldPrefix}.cases[${i}]`)}"` : "";
    return (
      `<article class="nsx-ba-case"${field}>` +
      `<div class="nsx-ba-head">${trigger}${tag}</div>` +
      `<div class="nsx-ba-sides">${side("before", c.beforeState, c.before, c.evidence)}${side("after", c.afterState, c.after, c.evidence)}</div>` +
      `${untracedHtml}</article>`
    );
  }).join("");
  const topUntraced = untraced.length
    ? `<p class="nsx-ba-untraced"><span class="nsx-ba-untraced-k">${escHtml(t.behavior.untraced)}:</span> ${untraced.map(text).join("; ")}</p>`
    : "";
  return `<div class="nsx-ba-list${mini ? " nsx-ba--mini" : ""}">${cards}${topUntraced}</div>`;
}

function cleanHunk(raw: unknown, where: string, code: CodeVersion, warnings: string[]): FeatureHunk | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    warnings.push(`featureTree: ${where} hunk is not an object`);
    return null;
  }
  const rec = raw as { path?: unknown; line?: unknown; diff?: unknown; explain?: unknown; technical?: unknown };
  const path = String(rec.path ?? "").trim();
  const diff = rec.diff == null ? "" : String(rec.diff).replace(/\n$/, "");
  if (!path || !diff) {
    warnings.push(`featureTree: ${where} hunk needs a path and a diff`);
    return null;
  }
  let line: number | undefined;
  if (rec.line != null && rec.line !== "") {
    const n = Number(rec.line);
    if (!Number.isInteger(n) || n < 1)
      warnings.push(`featureTree: ${where} hunk line "${rec.line}" is not a line number`);
    else line = n;
  }
  const explain = String(rec.explain ?? "").replace(/\s+/g, " ").trim();
  const weak = explainProblem(explain);
  if (weak)
    warnings.push(
      `featureTree: ${where} hunk is not explained (${weak}) — say what this diff does in a sentence a reader understands`,
    );
  const secret = secretDiffReason(path, diff, code);
  if (secret) warnings.push(`featureTree: ${where} diff of ${path} left out — ${secret}`);
  // A diff that `render` took from git needs no check against git.
  else if (!(raw as Filled)[FILLED]) {
    checkHunk(code, `featureTree: ${where}`, path, diff, warnings);
    checkPlace(code, `featureTree: ${where}`, path, line, undefined, warnings);
  }
  const technical = flatText(rec.technical);
  const notes: DiffNote[] = [];
  const rows = diffRows(diff, line);
  const rawNotes = (raw as { notes?: unknown }).notes;
  for (const [i, entry] of (Array.isArray(rawNotes) ? rawNotes : []).entries()) {
    const note = (entry ?? {}) as { line?: unknown; oldLine?: unknown; text?: unknown };
    const text = flatText(note.text);
    const parsed: DiffNote = note.line != null ? { line: Number(note.line), text } : { oldLine: Number(note.oldLine), text };
    if (!text) warnings.push(`featureTree: ${where} notes[${i}] is missing text`);
    else if (!rows.some((row) => noteOn(parsed, row))) warnings.push(`featureTree: ${where} notes[${i}] names no line of this diff of ${path}`);
    else notes.push(parsed);
  }
  const changed = rows.filter((row) => row.kind !== "ctx").length;
  if (changed > NOTES_FROM_LINES && !notes.length)
    warnings.push(`featureTree: ${where} hunk of ${path} changes ${changed} lines — add notes on the lines that matter, or split it with "lines"`);
  return { path, line, diff: secret ? "…" : diff, explain, ...(technical ? { technical } : {}), ...(notes.length ? { notes } : {}) };
}

function cleanHunks(raw: unknown, where: string, code: CodeVersion, warnings: string[]): FeatureHunk[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    warnings.push(
      `featureTree: ${where} change has no source hunks — put the diff lines that implement it in hunks`,
    );
    return [];
  }
  const hunks = raw
    .map((hunk, i) => cleanHunk(hunk, `${where} hunks[${i}]`, code, warnings))
    .filter((hunk): hunk is FeatureHunk => hunk != null);
  if (!hunks.length)
    warnings.push(
      `featureTree: ${where} change has no source hunks — put the diff lines that implement it in hunks`,
    );
  return hunks;
}

function cleanChange(
  raw: unknown,
  where: string,
  field: string,
  code: CodeVersion,
  warnings: string[],
): FeatureChange | null {
  if (!raw || typeof raw !== "object") {
    warnings.push(`featureTree: ${where} change is not an object`);
    return null;
  }
  const rec = raw as {
    kind?: unknown; text?: unknown; old?: unknown; new?: unknown; hunks?: unknown; behavior?: unknown;
  };
  const text = rec.text != null ? String(rec.text) : undefined;
  const old = rec.old != null ? String(rec.old) : undefined;
  const neu = rec.new != null ? String(rec.new) : undefined;
  let kind = String(rec.kind ?? "").trim();
  if (!kind && (old != null || neu != null)) kind = "modified";
  if (!FT_KINDS.has(kind)) {
    warnings.push(`featureTree: ${where} change needs kind added, modified, or removed`);
    return null;
  }
  if (kind === "modified" && (old == null || neu == null)) {
    warnings.push(`featureTree: ${where} modified change needs old and new`);
    return null;
  }
  if (kind !== "modified" && text == null && old == null && neu == null) {
    warnings.push(`featureTree: ${where} change needs text`);
    return null;
  }
  const behavior = normalizeBehaviorSet(rec.behavior, `${where} behavior`, code, warnings, {
    beforeState: kind === "added" ? "none" : "present",
    afterState: kind === "removed" ? "none" : "present",
  });
  return {
    kind, text, old, new: neu,
    hunks: cleanHunks(rec.hunks, where, code, warnings),
    behavior,
    field,
  };
}

/** True when at least one change of the raw tree says what happens before and after. */
function hasBehavior(raw: unknown): boolean {
  if (Array.isArray(raw)) return raw.some(hasBehavior);
  if (!raw || typeof raw !== "object") return false;
  const node = raw as { changes?: unknown; children?: unknown; items?: unknown };
  return (Array.isArray(node.changes) && node.changes.some((c) => (c as { behavior?: unknown } | null)?.behavior != null))
    || hasBehavior(node.children) || hasBehavior(node.items);
}

function normalizeNode(raw: unknown, code: CodeVersion, warnings: string[], path: string): FeatureNode | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    warnings.push(`featureTree: ${path} is not a {label, children, changes} node`);
    return null;
  }
  const rec = raw as FeatureNode & LegacyGroup & { items?: unknown };
  const label = String(rec.label ?? "").trim();
  if (!label) {
    warnings.push(`featureTree: ${path} is missing a label`);
    return null;
  }
  const children = (Array.isArray(rec.children) ? rec.children : [])
    .map((child, i) => normalizeNode(child, code, warnings, `${path}.children[${i}]`))
    .filter((child): child is FeatureNode => child != null);
  const changes = (Array.isArray(rec.changes) ? rec.changes : [])
    .map((change, i) => cleanChange(change, `${path} "${label}"`, `${path}.changes[${i}]`, code, warnings))
    .filter((change): change is FeatureChange => change != null);
  const readFirst = typeof rec.readFirst === "string" ? rec.readFirst.trim() : "";
  const selfCheck = (Array.isArray(rec.selfCheck) ? rec.selfCheck : []).flatMap((entry, i) => {
    const ask = flatText((entry as SelfCheck | null)?.ask);
    const answer = flatText((entry as SelfCheck | null)?.answer);
    if (ask && answer) return [{ ask, answer }];
    warnings.push(`featureTree: ${path}.selfCheck[${i}] needs ask and answer`);
    return [];
  });
  return { label, ...(readFirst ? { readFirst } : {}), ...(selfCheck.length ? { selfCheck } : {}), children, changes };
}

function legacyNode(group: LegacyGroup, t: Copy, code: CodeVersion, warnings: string[]): FeatureNode | null {
  const kind = String(group.group ?? "").trim();
  const label = t.groups[kind] ?? kind;
  if (!label) return null;
  const children = (group.items ?? []).map((item, i): FeatureNode | null => {
    const path = `featureTree ${label}[${i}]`;
    if (typeof item === "string") {
      const change = cleanChange({ kind, text: item }, path, `featureTree.${label}[${i}]`, code, warnings);
      return { label: item, children: [], changes: change ? [change] : [] };
    }
    if (item && typeof item === "object") {
      const rec = item as FeatureChange;
      if (rec.old != null || rec.new != null) {
        const change = cleanChange({ kind: "modified", old: rec.old, new: rec.new }, path, `featureTree.${label}[${i}]`, code, warnings);
        const face = String(rec.new ?? rec.old ?? "").trim();
        return { label: face || label, children: [], changes: change ? [change] : [] };
      }
    }
    warnings.push(`featureTree: ${path} is not a feature string or {old, new}`);
    return null;
  }).filter((node): node is FeatureNode => node != null && node.label.trim() !== "");
  return { label, children, changes: [] };
}

function isLegacyTree(raw: unknown[]): boolean {
  return raw.length > 0 && raw.every((node) => {
    if (!node || typeof node !== "object" || Array.isArray(node)) return false;
    const rec = node as LegacyGroup & { label?: unknown; children?: unknown };
    return "group" in rec && "items" in rec && rec.label == null && rec.children == null;
  });
}

function normalizeTree(raw: unknown, t: Copy, code: CodeVersion, warnings: string[]): { nodes: FeatureNode[]; legacy: boolean } {
  if (raw == null) return { nodes: [], legacy: false };
  if (!Array.isArray(raw)) {
    warnings.push("featureTree: expected a list of nested features");
    return { nodes: [], legacy: false };
  }
  if (isLegacyTree(raw)) {
    const nodes = raw
      .map((group) => legacyNode(group as LegacyGroup, t, code, warnings))
      .filter((node): node is FeatureNode => node != null && node.children.length > 0);
    return { nodes, legacy: true };
  }
  const nodes = raw
    .map((node, i) => normalizeNode(node, code, warnings, `featureTree[${i}]`))
    .filter((node): node is FeatureNode => node != null);
  return { nodes, legacy: false };
}

interface ShownHunk extends FeatureHunk { where: string }

function sourceHunks(node: FeatureNode, prefix: string): ShownHunk[] {
  const own = node.changes.flatMap((change) =>
    change.hunks.map((hunk) => ({ ...hunk, where: prefix })));
  const nested = node.children.flatMap((child) =>
    sourceHunks(child, prefix ? `${prefix} / ${child.label}` : child.label));
  return [...own, ...nested];
}

/** Above this many diff lines under one item, its popover links to the diffs below instead of repeating them. */
const INLINE_NESTED_LINES = 200;
/** Above this many changed files, the coverage lists start folded under their counts. */
const LARGE_FILES = 30;

// The row already shows this node's own description. The popover lists the
// source hunks that implement it and the features under it.
function relativeHunks(node: FeatureNode): ShownHunk[] {
  const own = node.changes.flatMap((change) =>
    change.hunks.map((hunk) => ({ ...hunk, where: "" })));
  const nested = node.children.flatMap((child) => sourceHunks(child, child.label));
  return [...own, ...nested];
}

function nestedKinds(node: FeatureNode): string[] {
  return node.children.flatMap((child) => [
    ...child.changes.map((change) => change.kind ?? ""),
    ...nestedKinds(child),
  ]);
}

function renderTree(raw: unknown, t: Copy, concepts: Concept[], code: CodeVersion, warnings: string[], close: string): string {
  const { nodes, legacy } = normalizeTree(raw, t, code, warnings);
  if (!nodes.length) return "";
  if (legacy)
    warnings.push(
      "featureTree: grouped by added/modified/removed — nest by what the user sees, and split each feature down to the smallest behavior",
    );
  else if (nodes.length > 1 && nodes.every((node) => node.children.length === 0))
    warnings.push(
      "featureTree: flat list — nest features under what the user sees and split each one down to the smallest behavior",
    );
  const bare: string[] = [];
  const findBare = (list: FeatureNode[]) => {
    for (const node of list) {
      if (!node.children.length && !node.changes.length) bare.push(node.label);
      else findBare(node.children);
    }
  };
  findBare(nodes);
  for (const label of bare)
    warnings.push(
      `featureTree: "${label}" has no changes — put the added, modified, or removed behavior on the smallest node`,
    );

  const textOf = (value: string) => wrapConcepts(escHtml(value), concepts);
  let seq = 0;
  const ids = new Set<string>();
  // The first place a hunk shows as a node's own takes its id: evidence links there.
  const idOf = (hunk: ShownHunk): string => {
    const id = hunkId(hunk.path, hunk.line);
    if (hunk.where || ids.has(id)) return "";
    ids.add(id);
    return ` id="${id}"`;
  };
  const hunkBody = (change: FeatureChange) => {
    if (change.old != null || change.new != null) {
      const old = change.old != null ? `<del class="ft-old">${textOf(change.old)}</del>` : "";
      const sep = old && change.new != null ? `<span class="ft-sep"> → </span>` : "";
      const neu = change.new != null ? `<span class="ft-new">${textOf(change.new)}</span>` : "";
      return `${old}${sep}${neu}`;
    }
    const text = textOf(change.text ?? "");
    if (change.kind === "removed") return `<del>${text}</del>`;
    if (change.kind === "added") return `<span class="ft-new">${text}</span>`;
    return text;
  };
  const renderNode = (node: FeatureNode, top = false): string => {
    const first = top && node.readFirst ? `${chipSpan(`tr-chip nsx-read-first ${chipClass("accent")} me-1`, t.readFirst)}` : "";
    const hunks = relativeHunks(node);
    const quiz = (node.selfCheck ?? []).map((item) =>
      `<details class="nsx-selfcheck text-sm"><summary>${escHtml(t.read.ask)} ${textOf(item.ask)}</summary><p>${textOf(item.answer)}</p></details>`).join("");
    const kids = quiz + (node.children.length
      ? `<ul>${node.children.map((child) => renderNode(child)).join("")}</ul>`
      : "");
    const toneSource = node.changes.length
      ? node.changes.map((change) => change.kind ?? "")
      : nestedKinds(node);
    const kinds = new Set(toneSource.filter(Boolean));
    const tone = kinds.size === 1 ? (FT_CLASS[[...kinds][0] ?? ""] ?? "") : "";
    const desc = node.changes.map(hunkBody).join(" ");
    const gone = node.changes.length > 0 && node.changes.every((change) => change.kind === "removed");
    const label = gone ? `<del>${textOf(node.label)}</del>` : textOf(node.label);
    const face = first + (desc ? `${label} ${desc}` : label);
    if (!hunks.length)
      return `<li class="ft-item"><div class="ft-row"><span class="${["ft-label", tone].filter(Boolean).join(" ")}"><span>${inertTerms(face)}</span></span></div>${kids}</li>`;
    const n = ++seq;
    const nestedLines = hunks.filter((hunk) => hunk.where).reduce((sum, hunk) => sum + hunk.diff.split("\n").length, 0);
    const inline = nestedLines > INLINE_NESTED_LINES ? hunks.filter((hunk) => !hunk.where) : hunks;
    const linked = inline === hunks ? "" : hunks.filter((hunk) => hunk.where).map((hunk) =>
      `<li class="ft-hunk ft-nested flex min-w-0 flex-col gap-1"><a class="link" href="#${hunkId(hunk.path, hunk.line)}">${textOf(hunk.where)}</a>` +
      (hunk.explain ? `<p class="ft-explain text-sm wrap-break-word">${textOf(hunk.explain)}</p>` : "") + `</li>`).join("");
    const behaviorHtml = node.changes
      .map((change) => renderBehaviorCases(
        change.behavior.cases,
        change.behavior.untraced,
        t,
        concepts,
        `${change.field}.behavior`,
        true,
        Boolean(code.target),
      ))
      .filter(Boolean)
      .join("");
    const behaviorBlock = behaviorHtml ? `<div class="ft-behavior">${behaviorHtml}</div>` : "";
    const items = inline.map((hunk, i) => hunkItem(
      `ftc-${n}-views-${i}`, hunk, { where: hunk.where, cls: hunk.where ? "ft-nested" : "", attrs: idOf(hunk), read: Boolean(code.target) }, t, concepts,
    )).join("") + linked;
    const summary = desc ? `<p class="ft-change text-sm">${desc}</p>` : "";
    const needs = code.target
      ? `<span hidden data-nsx-needs="${escAttr(JSON.stringify(hunks.map((hunk) => hunk.line != null ? `${hunk.path}:${hunk.line}` : hunk.path)))}"></span>`
      : "";
    return `<li class="ft-item"><div class="ft-row">` +
      `<button type="button" class="${["ft-trigger nsx-dlg-trigger button button--ghost button--sm", tone].filter(Boolean).join(" ")}" id="ftb-${n}" popovertarget="ftc-${n}" aria-haspopup="dialog"><span>${inertTerms(face)}</span></button>` +
      diffDialog(`ftc-${n}`, textOf(node.label), `${summary}${needs}${behaviorBlock}<ul class="flex flex-col gap-4">${items}</ul>`, close) +
      `</div>${kids}</li>`;
  };
  const count = code.target && seq
    ? `<p class="nsx-read-count text-sm text-muted" hidden data-nsx-read-count="${escAttr(t.read.count)}"></p>`
    : "";
  return count + `<div class="ftree-scroll"><ul class="ftree">${nodes.map((node) => renderNode(node, true)).join("")}</ul></div>`;
}

// Tokens that mean "code", not "what the user sees" — features-only fields
// (featureTree, plainTerms) must describe behavior, never name identifiers,
// status codes, or internal measurements.
const IDENT_LIKE = [
  { re: /[\w-]+\.(ts|tsx|js|jsx|mjs|cjs|go|rs|py|java|kt|kts|swift|rb|php|cs|cpp|c|h|vue|svelte|proto|sql|css|scss|less|ya?ml|toml|sh|md)\b/, why: "file name" },
  { re: /\b[\w-]+\/[\w-]+\/[\w/-]+/, why: "path" },
  { re: /\b\w+\(\)/, why: "call" },
  { re: /\b[a-z]{2,}[A-Z][A-Za-z]*[a-z]\b/, why: "camelCase identifier" },
  { re: /\b[A-Z][a-z]+[A-Z][A-Za-z]*\b/, why: "PascalCase identifier" },
  { re: /\b[a-z]+_[a-z0-9_]+\b/, why: "snake_case identifier" },
  { re: /\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b/, why: "SCREAMING_SNAKE identifier" },
  { re: /\b[a-z]+(-[a-z0-9]+){2,}\b/, why: "kebab-case identifier" },
];

const HIDDEN_LIKE = [
  { re: /\b(?:HTTP|status|mã(?:\s+trạng\s+thái)?|mã\s+lỗi|code|lỗi|trả\s+về|báo|nhận)\s*[:=]?\s*[1-5]\d{2}\b/i, why: "status code" },
  { re: /\b[45]\d{2}\b(?!\s*[A-Za-zÀ-ỹ])/, why: "status code" },
  { re: /\b\d+(?:[.,]\d+)?\s*(?:ms|msec|milliseconds?|microseconds?|µs|ns|mili\s*giây)\b/i, why: "internal duration" },
  { re: /\b(?:retry|retries|attempts?|thử(?:\s+lại)?|lần\s+thử|bộ\s+đệm|buffer|timeout|cache)\b\s*(?:[:=]|tối\s+đa|max|up\s+to)?\s*\d+(?:[.,]\d+)?/i, why: "internal count or duration" },
  { re: /\b\d+(?:[.,]\d+)?\s*(?:lần\s+)?(?:retries?|attempts?|thử(?:\s+lại)?|bộ\s+đệm|buffer|timeout)\b/i, why: "internal count or duration" },
];

function checkFeaturesOnly(field: string, texts: unknown[], warnings: string[]) {
  for (const text of texts.filter(Boolean)) {
    for (const { re, why } of IDENT_LIKE) {
      const m = String(text).match(re);
      if (m)
        warnings.push(
          `${field}: "${m[0]}" looks like a ${why} — features-only prose names no identifiers/paths`,
        );
    }
    for (const { re, why } of HIDDEN_LIKE) {
      const m = String(text).match(re);
      if (m)
        warnings.push(
          `${field}: "${m[0]}" looks like ${/^[aeiou]/i.test(why) ? "an" : "a"} ${why} — feature prose keeps no internal values; write a number only when it is on screen or the user waits with a message, and move status codes, retry counts, and buffer times to the lenses and diagram`,
        );
    }
  }
}

function treeTexts(nodes: unknown): unknown[] {
  const out: unknown[] = [];
  const walk = (value: unknown) => {
    if (typeof value === "string") { out.push(value); return; }
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) { value.forEach(walk); return; }
    const rec = value as Record<string, unknown>;
    for (const key of ["label", "text", "old", "new", "explain", "trigger", "before", "after"]) if (key in rec) out.push(rec[key]);
    if (rec.behavior && typeof rec.behavior === "object") walk(rec.behavior);
    if (Array.isArray(rec.cases)) rec.cases.forEach(walk);
    if (Array.isArray(rec.items)) rec.items.forEach(walk);
    if (Array.isArray(rec.children)) rec.children.forEach(walk);
    if (Array.isArray(rec.changes)) rec.changes.forEach(walk);
    if (Array.isArray(rec.hunks)) rec.hunks.forEach(walk);
  };
  walk(nodes);
  return out;
}

const TR_SCOPES = new Set(["full", "package", "related"]);
const TR_KINDS = new Set(["added", "modified"]);
const isCount = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0;

function testFiles(tr: TestResults | undefined): TestFile[] {
  return Array.isArray(tr?.files) ? tr.files : [];
}

function checkTestRun(run: TestRun, where: string, warnings: string[]) {
  const failed = Array.isArray(run.failed) ? run.failed : [];
  if (!isCount(run.passed) || !isCount(run.total)) {
    warnings.push(`${where}: needs integer passed and total counts`);
    return;
  }
  if (run.skipped != null && !isCount(run.skipped))
    warnings.push(`${where}: skipped "${run.skipped}" is not a count`);
  if (run.passed > run.total)
    warnings.push(`${where}: passed (${run.passed}) is more than total (${run.total})`);
  if (failed.length && run.passed + (run.skipped ?? 0) >= run.total)
    warnings.push(`${where}: lists ${failed.length} failed test(s) but the counts say every test passed`);
  for (const f of failed)
    if (!String(f?.name ?? "").trim() || !String(f?.message ?? "").trim())
      warnings.push(`${where}: every failed test needs a name and its failure message`);
}

function checkTestResults(tr: TestResults | undefined, warnings: string[]) {
  if (tr == null) return;
  if (typeof tr !== "object" || Array.isArray(tr)) {
    warnings.push("testResults: expected an object");
    return;
  }
  if (tr.notRun != null) {
    if (!String(tr.notRun).trim()) warnings.push("testResults: notRun needs a reason");
  } else {
    if (!String(tr.command ?? "").trim())
      warnings.push("testResults: missing command — show the exact command that ran");
    if (!TR_SCOPES.has(String(tr.scope)))
      warnings.push(`testResults: scope must be full, package, or related (got "${tr.scope ?? ""}")`);
    if (!String(tr.scopeNote ?? "").trim())
      warnings.push("testResults: missing scopeNote — say in plain words what the run covered");
    checkTestRun(tr, "testResults", warnings);
    (Array.isArray(tr.earlier) ? tr.earlier : []).forEach((run, i) =>
      checkTestRun(run, `testResults.earlier[${i}]`, warnings));
  }
  if (tr.gaps != null && !(Array.isArray(tr.gaps) && tr.gaps.every(filled)))
    warnings.push("testResults: gaps is a list of sentences, each naming a behaviour that no test checks");
  for (const [i, file] of testFiles(tr).entries()) {
    const at = `testResults.files[${i}] "${file?.path ?? "?"}"`;
    if (!String(file?.path ?? "").trim()) warnings.push(`${at}: missing path`);
    if (file?.line != null && !(Number.isInteger(file.line) && file.line >= 1))
      warnings.push(`${at}: line "${file.line}" is not a line number`);
    if (!Array.isArray(file?.tests) || !file.tests.length)
      warnings.push(`${at}: lists no tests`);
    for (const test of file?.tests ?? []) {
      const name = String(test?.name ?? "").trim();
      if (!name) warnings.push(`${at}: a test has no name`);
      if (!TR_KINDS.has(String(test?.kind)))
        warnings.push(`${at}: test "${name}" needs kind added or modified`);
      if (!String(test?.behavior ?? "").trim())
        warnings.push(`${at}: test "${name}" has no behavior — say what it checks in a sentence, not a restatement of the name`);
      if (test?.line != null && !(Number.isInteger(test.line) && test.line >= 1))
        warnings.push(`${at}: test "${name}" line "${test.line}" is not a line number`);
    }
  }
}

const TONE: Record<string, Color> = { pass: "success", fail: "danger", warn: "warning", info: "default" };
const KIND_COLOR: Record<string, Color> = { added: "success", modified: "warning", removed: "danger" };

function renderTestResults(tr: TestResults | undefined, t: TestCopy): string {
  if (tr == null || typeof tr !== "object" || Array.isArray(tr)) return "";
  const chip = (tone: string, text: string) => chipSpan(`tr-chip tr-${tone} ${chipClass(TONE[tone])}`, text);
  const failList = (failed: TestFailure[] | undefined) => {
    const items = (Array.isArray(failed) ? failed : []).map((f) =>
      `<li><span class="tr-name font-mono">${escHtml(f?.name ?? "")}</span> <span class="tr-msg text-danger">${escHtml(f?.message ?? "")}</span></li>`);
    return items.length ? `<ul class="tr-list flex flex-col gap-2 text-sm">${items.join("")}</ul>` : "";
  };
  const counts = (run: TestRun) => {
    const passed = Number(run.passed), total = Number(run.total);
    const failed = Array.isArray(run.failed) ? run.failed.length : 0;
    const skipped = Number(run.skipped ?? 0);
    const bad = failed > 0 || passed + skipped < total;
    return chip(bad ? "fail" : "pass", `${passed}/${total} ${t.passed}`) +
      (skipped > 0 ? chip("warn", `${skipped} ${t.skipped}`) : "");
  };

  const parts: string[] = [];
  if (tr.notRun != null) {
    parts.push(`<p>${chip("info", t.notRun)} ${escHtml(tr.notRun)}</p>`);
  } else {
    const scope = String(tr.scope);
    parts.push(`<p>${counts(tr)}</p>`);
    parts.push(
      `<p><span class="tr-sub font-semibold">${t.scope}:</span> ${chip(scope === "full" ? "pass" : "info", t.scopes[scope] ?? scope)} ${escHtml(tr.scopeNote ?? "")}</p>`,
    );
    const env = tr.environment ? ` <span class="text-muted">(${escHtml(tr.environment)})</span>` : "";
    parts.push(`<p><span class="tr-sub font-semibold">${t.command}:</span> <code class="tr-cmd font-mono wrap-anywhere">${escHtml(tr.command ?? "")}</code>${env}</p>`);
    const failures = failList(tr.failed);
    parts.push(failures ? `<p class="tr-sub font-semibold">${t.failedHead}</p>${failures}` : `<p>${t.failedNone}</p>`);
    for (const run of Array.isArray(tr.earlier) ? tr.earlier : []) {
      parts.push(
        `<p><span class="tr-sub font-semibold">${t.earlier}:</span> ${counts(run)} ${escHtml(run.label ?? "")}</p>` +
        (run.cause ? `<p><span class="tr-sub font-semibold">${t.cause}:</span> ${escHtml(run.cause)}</p>` : "") +
        failList(run.failed),
      );
    }
  }

  const files = testFiles(tr).filter((f) => f?.path && Array.isArray(f.tests) && f.tests.length);
  if (files.length) {
    parts.push(`<p class="tr-sub font-semibold">${t.changesHead}</p>`);
    for (const file of files) {
      const path = String(file.path);
      parts.push(`<p class="tr-file mt-2 font-semibold">${refSpan(path, file.line, file.desc || t.specDesc, path)}</p>`);
      const items = (file.tests ?? []).map((test) => {
        const kind = TR_KINDS.has(String(test.kind)) ? String(test.kind) : "modified";
        const name = test.line != null
          ? refSpan(path, test.line, test.behavior ?? "", test.name ?? "")
          : escHtml(test.name ?? "");
        return `<li>${chipSpan(`ftree-badge ft-${kind} ${chipClass(KIND_COLOR[kind])}`, t.kinds[kind])} <span class="tr-name font-mono">${name}</span> ${escHtml(test.behavior ?? "")}</li>`;
      });
      parts.push(`<ul class="tr-list flex flex-col gap-2 text-sm">${items.join("")}</ul>`);
    }
  }
  const gaps = items(tr.gaps).filter(filled);
  if (gaps.length) {
    parts.push(`<p class="tr-sub font-semibold">${t.gapsHead}</p>`);
    parts.push(`<ul class="tr-list tr-gaps flex flex-col gap-2 text-sm">${gaps.map((gap) => `<li>${escHtml(gap)}</li>`).join("")}</ul>`);
  }
  // A failure must not sit behind a shut toggle.
  const failed = tr.notRun == null && Array.isArray(tr.failed) && tr.failed.length > 0;
  return sectionCard("testResults", t.title, parts.join(""), ' data-nsx-field="testResults"');
}

const items = <T>(list: T[] | undefined): T[] => (Array.isArray(list) ? list : []);
const filled = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const oneOf = (map: Record<string, string>, v: unknown): v is string => typeof v === "string" && Object.hasOwn(map, v);
const isObject = (v: unknown): v is object => !!v && typeof v === "object" && !Array.isArray(v);

/** Files the findings and claims point at. */
function reviewPaths(raw: unknown): string[] {
  if (!isObject(raw)) return [];
  const review = raw as Review;
  return [...items(review.findings), ...items(review.claims)].map((item) => item?.path).filter(filled);
}

/** A place in the code as a link to it. */
function placeRef(item: Located, desc: string): string {
  if (!filled(item.path)) return "";
  const line = Number.isInteger(item.line) && Number(item.line) >= 1 ? item.line : undefined;
  return refSpan(item.path, line, desc, item.path.split("/").pop() ?? item.path);
}

/** One card of a finding or of a point to watch: chips, title, place, then labeled paragraphs. */
const pointCard = (field: string, chips: string, title: string, ref: string, body: string) =>
  `<article class="surface surface--secondary flex flex-col gap-1 rounded-2xl p-3 text-sm" data-nsx-field="${field}"><p>${chips}<span class="tr-sub font-semibold">${title}</span> ${ref}</p>${body}</article>`;

const toneChip = (tone: string, label: string) => chipSpan(`tr-chip tr-${tone} ${chipClass(TONE[tone])} me-1`, label);

/** Places a reader should look at closely. The list may be empty; it is not a verdict. */
function renderWatch(raw: unknown, t: Copy, concepts: Concept[], warnings: string[]): string {
  if (raw == null) return "";
  if (!Array.isArray(raw)) {
    warnings.push("watch: expected a list — an empty list is a valid answer");
    return "";
  }
  const text = (value: unknown) => wrapConcepts(escHtml(value ?? ""), concepts);
  const cards = (raw as WatchPoint[]).map((point, i) => {
    const where = `watch[${i}]`;
    for (const field of ["title", "scenario", "path"] as const)
      if (!filled(point?.[field])) warnings.push(`${where}: missing ${field}`);
    const level = oneOf(t.watch.levels, point?.level) ? point.level as "watch" | "critical" : null;
    const status = oneOf(t.review.statuses, point?.status) ? point.status as string : null;
    const checked = oneOf(t.watch.checked, point?.checked) ? point.checked as "ran" | "read" : null;
    if (!level) warnings.push(`${where}: level must be watch or critical (got "${point?.level ?? ""}")`);
    if (!status) warnings.push(`${where}: status must be proven or suspected (got "${point?.status ?? ""}")`);
    if (!checked) warnings.push(`${where}: checked must be ran or read (got "${point?.checked ?? ""}")`);
    for (const field of ["title", "scenario"] as const)
      if (filled(point?.[field])) checkFeaturesOnly(`${where}.${field}`, [String(point[field])], warnings);
    const chips = (level ? toneChip(level === "critical" ? "fail" : "warn", t.watch.levels[level]) : "") +
      (status ? toneChip(status === "proven" ? "fail" : "info", t.review.statuses[status]) : "") +
      (checked ? toneChip("info", t.watch.checked[checked]) : "");
    return pointCard(where, chips, text(point?.title), placeRef(point ?? {}, t.watch.desc),
      filled(point?.scenario) ? `<p>${text(point.scenario)}</p>` : "");
  });
  const body = cards.length
    ? `<p class="text-sm text-muted">${escHtml(t.watch.hint)}</p>${cards.join("")}`
    : `<p class="text-sm">${escHtml(t.watch.none)}</p>`;
  return sectionCard("watch", escHtml(t.watch.title), `<div class="flex flex-col gap-2">${body}</div>`, ' data-nsx-field="watch"');
}

function renderReview(raw: unknown, t: ReviewCopy, concepts: Concept[], warnings: string[]): string {
  if (raw == null) return "";
  if (!isObject(raw)) {
    warnings.push("review: expected an object");
    return "";
  }
  const review = raw as Review;
  const text = (value: unknown) => wrapConcepts(escHtml(value ?? ""), concepts);
  const chip = toneChip;
  const at = placeRef;
  const part = (label: string, value: unknown) =>
    filled(value) ? `<p><span class="tr-sub font-semibold">${label}:</span> ${text(value)}</p>` : "";
  const head = (label: string) => `<h3 class="mt-3 text-base font-semibold">${label}</h3>`;
  const parts: string[] = [];

  if (!Array.isArray(review.findings))
    warnings.push("review: findings must be a list — an empty list is a valid answer");
  const severityTone: Record<string, string> = { high: "fail", medium: "warn", low: "info" };
  const findings = items(review.findings).map((f, i) => {
    const where = `review.findings[${i}]`;
    for (const field of ["title", "scenario", "path"] as const)
      if (!filled(f?.[field])) warnings.push(`${where}: missing ${field}`);
    if (!oneOf(t.statuses, f?.status))
      warnings.push(`${where}: status must be proven or suspected (got "${f?.status ?? ""}")`);
    if (!filled(f?.evidence))
      warnings.push(`${where}: missing evidence — say what you checked and what you saw, and for a suspected fault what is still not known`);
    const severity = oneOf(t.severities, f?.severity)
      ? chip(severityTone[f.severity], t.severities[f.severity])
      : "";
    const status = oneOf(t.statuses, f?.status)
      ? chip(f.status === "proven" ? "fail" : "warn", t.statuses[f.status])
      : "";
    return pointCard(where, severity + status, text(f?.title), at(f ?? {}, t.findingDesc),
      `${part(t.scenario, f?.scenario)}${part(t.evidence, f?.evidence)}${part(t.fix, f?.fix)}`);
  });
  parts.push(head(t.findings), findings.length ? findings.join("") : `<p>${t.noFindings}</p>`);

  const holdsTone: Record<string, string> = { yes: "pass", no: "fail", unproven: "warn" };
  const claims = items(review.claims).map((c, i) => {
    const where = `review.claims[${i}]`;
    if (!filled(c?.claim)) warnings.push(`${where}: missing claim`);
    if (!oneOf(t.holds, c?.holds))
      warnings.push(`${where}: holds must be yes, no, or unproven (got "${c?.holds ?? ""}")`);
    const holds = oneOf(t.holds, c?.holds) ? chip(holdsTone[c.holds], t.holds[c.holds]) : "";
    return `<li data-nsx-field="${where}">${holds}${text(c?.claim)} ${at(c ?? {}, t.claimDesc)}${part(t.proof, c?.proof)}</li>`;
  });
  if (claims.length) parts.push(head(t.claims), `<ul class="tr-list flex flex-col gap-2 text-sm">${claims.join("")}</ul>`);

  const before = items(review.beforeMerge).map((step, i) =>
    `<li data-nsx-field="review.beforeMerge[${i}]">${text(step)}</li>`);
  if (before.length) parts.push(head(t.beforeMerge), `<ul class="flex list-disc flex-col gap-1 ps-5 text-sm">${before.join("")}</ul>`);

  if (!isObject(review.read)) warnings.push("review: missing read — say what was read and what was not");
  const read = (["full", "partly", "notRead"] as const).map((kind) => {
    const list = items(review.read?.[kind]);
    return list.length
      ? `<p><span class="tr-sub font-semibold">${t.readKinds[kind]}:</span> ${list.map((p) => listPath(p)).join(", ")}</p>`
      : "";
  }).join("");
  if (read) parts.push(head(t.read), `<div class="flex flex-col gap-1 text-sm" data-nsx-field="review.read">${read}</div>`);

  return sectionCard("review", t.title, parts.join(""), ' data-nsx-field="review"');
}

interface Manifest {
  howToReview?: unknown;
  /** Changed files that the page leaves out on purpose. */
  skipped?: { path?: string; why?: string }[];
  review?: unknown;
  watch?: unknown;
  title?: string;
  oneLiner?: string;
  featureTree?: unknown[];
  case?: string;
  plainTerms?: string;
  background?: unknown;
  problem?: unknown;
  fix?: unknown;
  codeChanges?: unknown;
  evidence?: unknown;
  behavior?: unknown;
  endToEndFlows?: unknown;
  components?: unknown;
  lenses?: { creational?: string; structural?: string; behavioral?: string };
  edits?: { before?: string; after?: string; rule?: string }[];
  pseudocode?: { title?: string; code?: string }[];
  graph?: GraphModel;
  testResults?: TestResults;
  /** Repo-relative path to a planner manifest this change implements. */
  plan?: string;
  files?: string[];
}


// Normalize indentation: tabs → 2 spaces, strip the common leading indent.
function dedent(code: string): string {
  const lines = String(code).replace(/\t/g, "  ").split("\n");
  const indents = lines
    .filter((l) => l.trim())
    .map((l) => l.match(/^ */)?.[0].length ?? 0);
  const min = indents.length ? Math.min(...indents) : 0;
  return lines.map((l) => l.slice(min)).join("\n").trim();
}

// Paths of hunks anywhere in the raw feature tree (new and legacy shapes).
function hunkPaths(raw: unknown, into: Set<string>) {
  if (Array.isArray(raw)) {
    for (const item of raw) hunkPaths(item, into);
  } else if (raw && typeof raw === "object") {
    const o = raw as Record<string, unknown>;
    if (Array.isArray(o.hunks))
      for (const h of o.hunks) {
        const p = (h as { path?: unknown } | null)?.path;
        if (typeof p === "string" && p) into.add(p);
      }
    for (const v of Object.values(o)) if (v && typeof v === "object") hunkPaths(v, into);
  }
}

// Warn when a definition, a call, a finding, or a claim points at a wrong line.
function checkPlaces(code: CodeVersion, fragments: unknown[], graph: GraphModel | undefined, review: unknown, warnings: string[]) {
  const seen = new Set<string>();
  const check = (where: string, path: unknown, line: unknown, label?: string) => {
    const key = JSON.stringify([where, path, line]);
    if (seen.has(key)) return; // The same component is often named many times.
    seen.add(key);
    checkPlace(code, where, path, line, label, warnings);
  };
  for (const frag of fragments)
    for (const ref of refsIn(frag)) check(`ref "${ref.label}"`, ref.path, ref.line, ref.label);
  // A package has no definition line, and an edge points at a call.
  for (const n of graph?.nodes ?? [])
    check(`node "${n.id}"`, n.path, n.line, n.kind === "package" ? undefined : n.label);
  for (const e of graph?.edges ?? []) check(`edge "${e.id ?? "?"}"`, e.path, e.line);
  if (!isObject(review)) return;
  items((review as Review).findings).forEach((f, i) => check(`review.findings[${i}]`, f?.path, f?.line));
  items((review as Review).claims).forEach((c, i) => check(`review.claims[${i}]`, c?.path, c?.line));
}

const plainPath = (path: string) => path.replace(/\\/g, "/").replace(/^\.\//, "");

/** Warn once with the changed files that nothing on the page names. A named folder covers its files. */
function checkCoverage(target: Target, named: Iterable<string>, warnings: string[]) {
  const known = [...named].map((path) => plainPath(path).replace(/\/+$/, "")).filter(Boolean);
  const covered = (path: string) => known.some((k) => k === "." || path === k || path.startsWith(`${k}/`));
  const left = target.files.filter((f) => !covered(f.path) && !(f.from && covered(f.from))).map((f) => f.path);
  if (!left.length) return;
  const shown = left.slice(0, MAX_LISTED).join(", ") + (left.length > MAX_LISTED ? `, and ${left.length - MAX_LISTED} more` : "");
  warnings.push(`target: ${left.length} of ${target.files.length} changed files are not named on the page: ${shown}`);
}
const MAX_LISTED = 10;

function renderSkipped(raw: Manifest["skipped"], heading: string, warnings: string[]): string {
  if (raw == null) return "";
  if (!Array.isArray(raw)) {
    warnings.push("skipped: expected a list of {path, why}");
    return "";
  }
  const rows = raw.map((item, i) => {
    if (!filled(item?.path)) warnings.push(`skipped[${i}]: missing path`);
    if (!filled(item?.why)) warnings.push(`skipped[${i}]: missing why`);
    return `<li data-nsx-field="skipped[${i}]">${listPath(item?.path ?? "")} — ${escHtml(item?.why ?? "")}</li>`;
  });
  return rows.length
    ? sectionCard("skipped", heading, `<ul class="flex list-disc flex-col gap-1 ps-5 text-sm">${rows.join("")}</ul>`, ' data-nsx-field="skipped"')
    : "";
}

/** The only remote link on the page: the pull or merge request. */
function renderRequestLink(remote: TargetRemote, t: Copy): string {
  const request = remote.request;
  if (!request?.url) return "";
  return `<br><a class="nsx-remote-link" href="${escAttr(request.url)}" target="_blank" rel="noopener noreferrer">${escHtml(t.remote.request(request.kind, request.number))}</a>`;
}

function targetNote(target: Target | null, t: Copy): string {
  if (!target) return "";
  const id = (commit: string) => `<code class="font-mono">${escHtml(commit.slice(0, 10))}</code>`;
  const main = t.target(target.head && id(target.head), id(target.base), escHtml(target.ref ?? ""));
  return `${main}${renderRequestLink(target.remote, t)}`;
}

// The plan this change implements: which of its steps touch a file of the change.
// Returns the section HTML, or null (with a warning) when the plan cannot be used.
async function renderPlan(
  planPath: unknown, changed: Set<string>, t: PlanCopy, warnings: string[],
): Promise<string | null> {
  if (typeof planPath !== "string" || !planPath.trim()) {
    warnings.push("plan: must be a repo-relative path to a planner manifest");
    return null;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(resolve(planPath), "utf8"));
  } catch (e) {
    warnings.push(e instanceof SyntaxError
      ? `plan: cannot be used — ${planPath} is not valid JSON`
      : `plan: cannot read ${planPath}`);
    return null;
  }
  const planWarnings: string[] = [];
  const errors: string[] = [];
  const plan: Plan = normalizePlan(raw, planWarnings, errors);
  if (errors.length) {
    warnings.push(`plan: cannot be used — ${errors[0]}`);
    return null;
  }
  for (const w of planWarnings) warnings.push(`plan: ${w}`);

  const steps = plan.phases.flatMap((p) => p.steps);
  const hit = steps.filter((s) =>
    s.files.some((f) => changed.has(f.split(":")[0].replace(/\\/g, "/").replace(/^\.\//, ""))));
  const status = t.status[plan.status] ?? plan.status;
  const rows = hit.map((s) => {
    const state = t.states[s.state] ?? s.state;
    const check = s.state === "done" ? ` <span class="${chipClass("success")}" data-plan-done><span class="chip__label">✓ ${escHtml(state)}</span></span>` : "";
    return `<li data-plan-step="${escHtml(s.id)}"><span class="font-mono">${escHtml(s.id)}</span> ${escHtml(s.title)} — ${escHtml(state)}${check}</li>`;
  });
  const html = sectionCard("plan", t.title,
    `<p>${refSpan(planPath, undefined, t.fileDesc, plan.title)} ${chipSpan(chipClass("default"), status)}</p>` +
    (rows.length ? `<ul class="flex list-disc flex-col gap-1 ps-5 text-sm">${rows.join("")}</ul>` : "") +
    `<p class="text-sm text-muted">${escHtml(t.touched(hit.length, steps.length))}</p>`, ' data-nsx-field="plan"');
  return html;
}

function lensText(manifest: Manifest, key: "creational" | "structural" | "behavioral"): string {
  const value = manifest.lenses?.[key];
  return typeof value === "string" ? value.trim() : "";
}

function warnCase(manifest: Manifest, spec: CaseSpec, warnings: string[]) {
  const show = (id: string) => spec.sections.includes(id);
  for (const field of spec.warnIfMissing) {
    if (field === "review") {
      if (manifest.review == null) warnings.push(`case ${spec.id}: missing review`);
      continue;
    }
    if (field === "edits") {
      if (!Array.isArray(manifest.edits) || manifest.edits.length === 0)
        warnings.push("edits: missing — each item needs before, after, and rule");
      continue;
    }
    if (field.startsWith("lenses.")) {
      const key = field.slice("lenses.".length) as "creational" | "structural" | "behavioral";
      if (!lensText(manifest, key)) warnings.push(`case ${spec.id}: missing ${field}`);
    }
  }
  const extra: string[] = [];
  if (manifest.background != null && !show("background")) extra.push("background");
  if (manifest.problem != null && !show("problem")) extra.push("problem");
  if (manifest.fix != null && !show("fix")) extra.push("fix");
  if (manifest.watch != null && !show("watch")) extra.push("watch");
  if (manifest.behavior != null && !show("behavior") && spec.id !== "change") extra.push("behavior");
  if (manifest.endToEndFlows != null && !show("endToEndFlows")) extra.push("endToEndFlows");
  if (Array.isArray(manifest.featureTree) && manifest.featureTree.length > 0 && !show("featureTree"))
    extra.push("featureTree");
  for (const key of ["creational", "structural", "behavioral"] as const) {
    if (lensText(manifest, key) && !show(`lenses.${key}`)) extra.push(`lenses.${key}`);
  }
  if (manifest.graph != null && !show("graph")) extra.push("graph");
  if (Array.isArray(manifest.pseudocode) && manifest.pseudocode.length > 0 && !show("flows"))
    extra.push("pseudocode");
  if (typeof manifest.plan === "string" && manifest.plan.trim() && !show("plan")) extra.push("plan");
  if (manifest.skipped != null && !show("skipped")) extra.push("skipped");
  if (manifest.testResults != null && !show("testResults")) extra.push("testResults");
  if (manifest.review != null && !show("review")) extra.push("review");
  if (Array.isArray(manifest.edits) && manifest.edits.length > 0 && !show("edits")) extra.push("edits");
  for (const field of extra) warnings.push(`case ${spec.id}: ${field} is not in this case`);
}

function renderEdits(
  raw: Manifest["edits"], heading: string, warnings: string[],
): string {
  if (!Array.isArray(raw) || raw.length === 0) return "";
  const items = raw.map((item, i) => {
    const before = String(item?.before ?? "");
    const after = String(item?.after ?? "");
    const rule = String(item?.rule ?? "");
    if (!before.trim()) warnings.push(`edits[${i}]: missing before`);
    if (!after.trim()) warnings.push(`edits[${i}]: missing after`);
    if (!rule.trim()) warnings.push(`edits[${i}]: missing rule`);
    return (
      `<article class="surface surface--secondary flex flex-col gap-1 rounded-2xl p-3" data-nsx-field="edits[${i}]">` +
      `<p class="ft-old line-through wrap-anywhere" data-nsx-field="edits[${i}].before">${escHtml(before)}</p>` +
      `<p class="ft-new wrap-anywhere" data-nsx-field="edits[${i}].after">${escHtml(after)}</p>` +
      `<p class="text-sm text-muted wrap-anywhere" data-nsx-field="edits[${i}].rule">${escHtml(rule)}</p>` +
      `</article>`
    );
  });
  return sectionCard("edits", heading, items.join("\n"), ' data-nsx-field="edits"');
}

function normalizeEndToEnd(raw: unknown, code: CodeVersion, warnings: string[]): EndToEndFlow[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) {
    warnings.push("endToEndFlows: expected a list of flows");
    return [];
  }
  if (!raw.length) {
    warnings.push("endToEndFlows: needs at least one flow");
    return [];
  }
  const flows: EndToEndFlow[] = [];
  raw.forEach((flowRaw, i) => {
    const where = `endToEndFlows[${i}]`;
    if (!isObject(flowRaw)) {
      warnings.push(`${where}: flow is not an object`);
      return;
    }
    const rec = flowRaw as Record<string, unknown>;
    const title = String(rec.title ?? "").replace(/\s+/g, " ").trim();
    if (!title) warnings.push(`${where}: missing title — name the journey in plain words`);
    else checkFeaturesOnly(`${where}.title`, [title], warnings);
    const stepsRaw = rec.steps;
    if (!Array.isArray(stepsRaw) || !stepsRaw.length)
      warnings.push(`${where}: needs a non-empty steps list — walk from the first user action to what they finally see`);
    const steps: EndToEndStep[] = [];
    (Array.isArray(stepsRaw) ? stepsRaw : []).forEach((stepRaw, j) => {
      const at = `${where}.steps[${j}]`;
      if (!isObject(stepRaw)) {
        warnings.push(`${at}: step is not an object`);
        return;
      }
      const sr = stepRaw as Record<string, unknown>;
      const plain = String(sr.plain ?? "").replace(/\s+/g, " ").trim();
      if (!plain)
        warnings.push(`${at}: missing plain — write one plain sentence first: who does what, then what happens next`);
      else checkFeaturesOnly(`${at}.plain`, [plain], warnings);
      let detail = "";
      if (sr.detail != null) {
        if (typeof sr.detail !== "string") warnings.push(`${at}: detail must be an HTML fragment string`);
        else detail = sr.detail.trim();
      }
      const terms: EndToEndTerm[] = [];
      if (sr.terms != null && !Array.isArray(sr.terms))
        warnings.push(`${at}: terms must be a list of {term, explain}`);
      if (Array.isArray(sr.terms)) {
        sr.terms.forEach((termRaw, k) => {
          const tat = `${at}.terms[${k}]`;
          if (!isObject(termRaw)) {
            warnings.push(`${tat}: term is not an object`);
            return;
          }
          const tr = termRaw as Record<string, unknown>;
          const term = String(tr.term ?? "").trim();
          const explain = String(tr.explain ?? "").replace(/\s+/g, " ").trim();
          if (!term) warnings.push(`${tat}: missing term`);
          if (!explain) warnings.push(`${tat}: missing explain — say what the term means in everyday words`);
          if (term && explain) terms.push({ term, explain });
        });
      }
      if (detail && terms.length === 0)
        warnings.push(`${at}: detail needs terms — explain each technical term in place in everyday words`);
      let change = sr.change == null || sr.change === "" ? "same" : String(sr.change).trim().toLowerCase();
      if (!END_CHANGES.has(change)) {
        warnings.push(`${at}: change must be same, added, modified, or removed (got "${String(sr.change)}")`);
        change = "same";
      }
      const trigger = flatText(sr.trigger);
      if (trigger) checkFeaturesOnly(`${at}.trigger`, [trigger], warnings);
      const before = flatText(sr.before);
      const afterRaw = flatText(sr.after);
      const parseStepState = (value: unknown, key: string, hasText: boolean, fallback: BehaviorState): BehaviorState => {
        if (value == null || String(value).trim() === "") return hasText ? "present" : fallback;
        const state = String(value).trim().toLowerCase();
        if (BEHAVIOR_STATES.has(state as BehaviorState)) return state as BehaviorState;
        warnings.push(`${at}: ${key} must be present, none, or unknown`);
        return hasText ? "present" : fallback;
      };
      const beforeState = parseStepState(sr.beforeState, "beforeState", before !== "", change === "added" ? "none" : "present");
      const afterState = parseStepState(sr.afterState, "afterState", afterRaw !== "", change === "removed" ? "none" : "present");
      if (before) checkFeaturesOnly(`${at}.before`, [before], warnings);
      const after = afterRaw || (afterState === "present" ? plain : "");
      if (afterRaw) checkFeaturesOnly(`${at}.after`, [afterRaw], warnings);
      const evidence = normalizeEvidence(sr.evidence, `${at}.evidence`, code, warnings);
      const behaviorUntraced = parseNotes(sr.untraced, `${at}.untraced`, warnings);
      let branch = "main";
      if (sr.branch != null) {
        if (typeof sr.branch !== "string") warnings.push(`${at}: branch must be a word`);
        else branch = sr.branch.trim() || "main";
      }
      steps.push({
        plain,
        detail: detail || undefined,
        terms,
        change: change as EndToEndStep["change"],
        trigger,
        beforeState,
        afterState,
        before,
        after,
        evidence,
        behaviorUntraced,
        branch,
      });
    });
    const untraced: string[] = [];
    const u = rec.untraced;
    if (typeof u === "string") {
      const note = u.replace(/\s+/g, " ").trim();
      if (note) {
        untraced.push(note);
        checkFeaturesOnly(`${where}.untraced[0]`, [note], warnings);
      }
    } else if (Array.isArray(u)) {
      u.forEach((item, k) => {
        const note = String(item ?? "").replace(/\s+/g, " ").trim();
        if (note) {
          untraced.push(note);
          checkFeaturesOnly(`${where}.untraced[${k}]`, [note], warnings);
        } else warnings.push(`${where}.untraced[${k}]: empty note — say what was not traced`);
      });
    } else if (u != null) {
      warnings.push(`${where}: untraced must be a sentence or a list of sentences`);
    }
    flows.push({ title, steps, untraced });
  });
  return flows;
}

function renderEndToEnd(
  flows: EndToEndFlow[],
  t: Copy,
  concepts: Concept[],
  baseKnown = false,
): string {
  const branchTones = new Set(["main", "error", "wait", "retry"]);
  const text = (value: string) => wrapConcepts(escHtml(value), concepts);
  const flowHtml = (flow: EndToEndFlow, fi: number) => {
    const steps = flow.steps.map((step, si) => {
      const changed = step.change !== "same";
      const tags: string[] = [];
      if (changed)
        tags.push(
          `<span class="nsx-j-tag nsx-j-tag--${step.change}">${escHtml(t.endToEnd.changed)} · ${escHtml(t.groups[step.change] ?? step.change)}</span>`,
        );
      if (step.branch !== "main") {
        const branchLabel = (t.endToEnd.branches as Record<string, string>)[step.branch] ?? step.branch;
        const branchTone = branchTones.has(step.branch) ? ` nsx-j-tag--${step.branch}` : "";
        tags.push(`<span class="nsx-j-tag${branchTone}">${escHtml(branchLabel)}</span>`);
      }
      const meta = tags.length ? `<div class="nsx-j-meta">${tags.join("")}</div>` : "";
      const behavior = changed && (step.before || step.trigger)
        ? renderBehaviorCases(
          [{
            trigger: step.trigger,
            kind: "",
            beforeState: step.beforeState,
            afterState: step.afterState,
            before: step.before,
            after: step.after,
            evidence: step.evidence,
            untraced: step.behaviorUntraced,
          }],
          [],
          t,
          concepts,
          "",
          true,
          baseKnown,
        )
        : "";
      const detailParts: string[] = [];
      if (step.detail)
        detailParts.push(
          `<div class="typography-prose nsx-prose nsx-j-detail-prose">${wrapConcepts(step.detail, concepts)}</div>`,
        );
      if (step.terms.length) {
        const terms = step.terms
          .map((term) => `<div class="nsx-j-term"><dt>${escHtml(term.term)}</dt><dd>${escHtml(term.explain)}</dd></div>`)
          .join("");
        detailParts.push(
          `<p class="nsx-j-terms-head">${escHtml(t.endToEnd.terms)}</p><dl class="nsx-j-terms">${terms}</dl>`,
        );
      }
      const detail = detailParts.length
        ? `<details class="nsx-j-detail"><summary class="nsx-j-detail-summary">${escHtml(t.endToEnd.detail)}</summary><div class="nsx-j-detail-body">${detailParts.join("")}</div></details>`
        : "";
      return (
        `<li class="nsx-j-step${changed ? ` nsx-j-step--${step.change}` : ""}" id="nsx-flow-${fi}-step-${si}" data-change="${escHtml(step.change)}" data-branch="${escHtml(step.branch)}" data-nsx-field="endToEndFlows[${fi}].steps[${si}]">` +
        `<span class="nsx-j-num" aria-hidden="true">${si + 1}</span>` +
        `<div class="nsx-j-body">${meta}<p class="nsx-j-plain">${text(step.plain)}</p>${behavior}${detail}</div>` +
        `</li>`
      );
    }).join("");
    const untraced = flow.untraced.length
      ? `<div class="nsx-j-untraced" data-nsx-field="endToEndFlows[${fi}].untraced"><span class="nsx-j-untraced-k">${escHtml(t.endToEnd.untraced)}:</span>` +
        (flow.untraced.length === 1
          ? ` ${text(flow.untraced[0])}`
          : `<ul>${flow.untraced.map((note) => `<li>${text(note)}</li>`).join("")}</ul>`) +
        `</div>`
      : "";
    return (
      `<article class="nsx-j-flow" data-nsx-field="endToEndFlows[${fi}]">` +
      `<h3 class="nsx-j-title">${text(flow.title)}</h3>` +
      `<ol class="nsx-j-steps">${steps}</ol>${untraced}</article>`
    );
  };
  const inner = `<div class="nsx-journey">${flows.map(flowHtml).join("")}</div>`;
  return sectionCard("endToEndFlows", escHtml(t.endToEnd.title), inner, ' data-nsx-field="endToEndFlows"');
}

function renderCoverage(result: CoverageResult, t: Copy): string {
  const toneFor = (status: string): Color =>
    status === "added" ? "success" : status === "deleted" ? "danger" : status === "modified" ? "warning" : "default";
  const statusChip = (file: CoverageResult["files"][number]) =>
    chipSpan(`tr-chip ${chipClass(toneFor(file.status))}`, t.coverage.statuses[file.status]);
  // The file list as a folder tree: files group under their directories, in the
  // order the manifest lists them. Each file keeps its status chip, rename arrow
  // and excluded reason; a folder label copies the folder path like a file does.
  const tree = (files: CoverageResult["files"]): string => {
    interface Entry { file: CoverageResult["files"][number]; name: string }
    interface Folder { dirs: Map<string, Folder>; files: Entry[] }
    const root: Folder = { dirs: new Map(), files: [] };
    for (const file of files) {
      const parts = file.path.split("/");
      const name = parts.pop() ?? file.path;
      let node = root;
      for (const part of parts) {
        let child = node.dirs.get(part);
        if (!child) {
          child = { dirs: new Map(), files: [] };
          node.dirs.set(part, child);
        }
        node = child;
      }
      node.files.push({ file, name });
    }
    const row = (entry: { file: CoverageResult["files"][number]; name: string }): string => {
      const file = entry.file;
      const renamed = file.from
        ? `<span class="nsx-cov-rename" data-nsx-path="${escAttr(file.from)}">${escHtml(file.from)}</span> →`
        : "";
      const reason = file.kind !== "main"
        ? ` — <span class="nsx-cov-reason">${escHtml(t.coverage.reasons[file.kind as keyof typeof t.coverage.reasons])}</span>`
        : "";
      // The tree shows the file name only; the marker still copies the full path.
      const pathHtml = `<code class="nsx-filepath font-mono wrap-anywhere" data-nsx-path="${escAttr(file.path)}">${shortPath(entry.name)}</code>`;
      return `<li class="ft-item"><div class="ft-row nsx-cov-item" data-kind="${escAttr(file.kind)}" data-status="${escHtml(file.status)}">` +
        `${statusChip(file)} ${renamed} ${pathHtml}${reason}</div></li>`;
    };
    const folder = (name: string, node: Folder, prefix: string): string => {
      const path = `${prefix}${name}/`;
      const kids = [...node.dirs].map(([dir, child]) => folder(dir, child, path)).join("") + node.files.map(row).join("");
      return `<li class="ft-item"><div class="ft-row"><code class="nsx-filepath nsx-cov-folder font-mono" data-nsx-path="${escAttr(path)}">${escHtml(name)}/</code></div><ul>${kids}</ul></li>`;
    };
    const top = [...root.dirs].map(([dir, child]) => folder(dir, child, "")).join("") + root.files.map(row).join("");
    return `<ul class="ftree nsx-cov-tree text-sm">${top}</ul>`;
  };
  const large = result.main.length + result.excluded.length > LARGE_FILES;
  const hunks = result.main.reduce((sum, file) => sum + file.hunks, 0);
  const parts: string[] = [
    `<p class="text-sm text-muted">${escHtml(t.coverage.summary(result.main.length, hunks, result.excluded.length))}</p>`,
  ];
  const group = (title: string, files: CoverageResult["files"]) => large
    ? `<details class="nsx-cov-more"><summary class="tr-sub font-semibold">${escHtml(title)} (${files.length})</summary>${tree(files)}</details>`
    : `<h3 class="tr-sub font-semibold">${escHtml(title)}</h3>` + tree(files);
  if (result.main.length) parts.push(group(t.coverage.mainTitle, result.main));
  if (result.excluded.length) parts.push(group(t.coverage.excludedTitle, result.excluded));
  parts.push(`<p class="text-xs text-muted">${escHtml(t.coverage.note)}</p>`);
  return sectionCard("coverage", escHtml(t.coverage.title), parts.join(""), "");
}

async function render(ctx: RenderContext): Promise<TemplateResult> {
  const { lang, concepts, code, warnings } = ctx;
  // A hunk that names only its place gets the real diff before anything reads the tree.
  const hunkFill = fillHunks((ctx.manifest as Manifest).featureTree, code.target);
  if (hunkFill.errors.length) {
    for (const error of hunkFill.errors) console.error(error);
    process.exit(2);
  }
  const manifest = { ...(ctx.manifest as Manifest), featureTree: hunkFill.tree } as Manifest;
  const t = L10N[lang];
  const resolved = resolveCase(manifest.case);
  const spec = "spec" in resolved ? resolved.spec : null;
  if (!spec && "error" in resolved) warnings.push(resolved.error);
  const show = (id: string) => spec?.sections.includes(id) ?? false;
  // A lens with no text has no heading: the page fits the change.

  const graphModel = (show("graph") ? manifest.graph : undefined) as GraphModel | undefined;
  if (show("graph")) warnings.push(...validateGraph(manifest.graph));
  if (spec) warnCase(manifest, spec, warnings);

  const lensOn = (key: "creational" | "structural" | "behavioral") =>
    show(`lenses.${key}`) && lensText(manifest, key).length > 0;

  const coverage = spec?.id === "change" && code.target && show("featureTree")
    ? checkFeatureCoverage(code.target, manifest.featureTree, code)
    : null;
  if (coverage?.errors.length) {
    for (const error of coverage.errors) console.error(error);
    process.exit(2);
  }
  if (manifest.behavior != null && show("featureTree"))
    warnings.push("behavior: move each case onto the featureTree change it belongs to — the page no longer has a separate before and after list");
  if (spec?.id === "change" && code.target && show("featureTree") && !hasBehavior(manifest.featureTree)) {
    console.error(
      "featureTree: no change has behavior — required for a change with a target; add the triggered before/after cases to each featureTree change",
    );
    process.exit(2);
  }
  if (spec && code.target && show("background") && manifest.background == null) {
    console.error(
      "background: missing — required for an explanation with a target; add the product and plain terms for a reader who knows nothing about the project",
    );
    process.exit(2);
  }
  if (spec && code.target && show("problem") && manifest.problem == null) {
    console.error(
      "problem: missing — required near the top of an explanation with a target; add what was wrong or missing (who saw it and when) and the cause (or say the cause cannot be established)",
    );
    process.exit(2);
  }
  if (spec && code.target && show("fix") && manifest.fix == null) {
    console.error(
      "fix: missing — required right after the problem on an explanation with a target; add what was done and why this way",
    );
    process.exit(2);
  }
  if (spec && code.target && show("howToReview") && manifest.howToReview == null) {
    console.error(
      "howToReview: missing — required with a target; list what a reviewer must try or read for this change, each with the result to expect and the place on the page",
    );
    process.exit(2);
  }
  if (spec && code.target && show("evidence") && manifest.evidence == null)
    warnings.push(
      "evidence: missing — add screenshots, video, logs, console output, or files tied to problem, fix, a step, or a hunk, or use [] when none was found",
    );
  const background = show("background") ? normalizeBackground(manifest.background, warnings) : null;
  const problem = show("problem") ? normalizeProblem(manifest.problem, warnings) : null;
  const fix = show("fix") ? normalizeFix(manifest.fix, warnings) : null;
  if (coverage) {
    for (const [i, item] of items(manifest.skipped).entries()) {
      const skippedPath = filled(item?.path) ? plainPath(item.path) : "";
      if (!skippedPath) continue;
      if (coverage.main.some((f) => plainPath(f.path) === skippedPath || (f.from && plainPath(f.from) === skippedPath)))
        warnings.push(`skipped[${i}]: "${item.path}" is a main source file — explain its hunks in featureTree instead of skipping it`);
    }
  }

  const endToEndFlows = show("endToEndFlows") ? normalizeEndToEnd(manifest.endToEndFlows, code, warnings) : [];
  const evidenceItems = show("evidence")
    ? await normalizeEvidenceItems(manifest.evidence, warnings, t, {
        flows: endToEndFlows,
        hunkRefs: featureHunks(manifest.featureTree),
        hasProblem: Boolean(problem),
        hasFix: Boolean(fix),
        outDir: ctx.outDir,
        name: ctx.name,
      })
    : [];
  const endToEndDetails: { field: string; html: string }[] = [];
  endToEndFlows.forEach((flow, i) =>
    flow.steps.forEach((step, j) => {
      if (step.detail) endToEndDetails.push({ field: `endToEndFlows[${i}].steps[${j}].detail`, html: step.detail });
    }),
  );
  if (background) {
    const plainText = (html: string) => stripTags(html.replace(/<span\b[^>]*class=["'][^"']*\bref\b[^"']*["'][^>]*>[\s\S]*?<\/span>/g, ""));
    const plainFields: { where: string; text: string }[] = [
      { where: "background", text: background.product },
      ...background.terms.map((term) => ({ where: "background.terms explain", text: term.explain })),
      ...problem ? [
        { where: "problem.what", text: problem.what },
        ...(problem.cause ? [{ where: "problem.cause", text: problem.cause }] : []),
      ] : [],
      ...fix ? [
        { where: "fix.what", text: fix.what },
        { where: "fix.why", text: fix.why },
      ] : [],
      { where: "oneLiner", text: plainText(manifest.oneLiner ?? "") },
      ...treeTexts(manifest.featureTree).filter((text): text is string => typeof text === "string")
        .map((text) => ({ where: "featureTree", text })),
      ...endToEndFlows.flatMap((flow, i) => [
        { where: `endToEndFlows[${i}].title`, text: flow.title },
        ...flow.steps.flatMap((step, j) => [
          { where: `endToEndFlows[${i}].steps[${j}].plain`, text: step.plain },
          { where: `endToEndFlows[${i}].steps[${j}].trigger`, text: step.trigger },
          { where: `endToEndFlows[${i}].steps[${j}].before`, text: step.before },
          { where: `endToEndFlows[${i}].steps[${j}].after`, text: step.after },
        ]),
        ...flow.untraced.map((note, k) => ({ where: `endToEndFlows[${i}].untraced[${k}]`, text: note })),
      ]),
    ];
    checkUnexplainedTerms(plainFields, background.terms, warnings);
  }

  // Every file a reference points at: .ref spans in the sections this case shows.
  const fragments = [
    manifest.oneLiner,
    ...endToEndDetails.map((d) => d.html),
    problem?.technical,
    fix?.technical,
    lensOn("creational") ? manifest.lenses?.creational : "",
    lensOn("structural") ? manifest.lenses?.structural : "",
    lensOn("behavioral") ? manifest.lenses?.behavioral : "",
  ].filter(Boolean);
  const paths = new Set<string>();
  for (const frag of fragments) {
    for (const m of String(frag).matchAll(/data-path=["']([^"']+)["']/g))
      paths.add(m[1]);
  }
  for (const n of graphModel?.nodes || []) if (n.path) paths.add(n.path);
  for (const e of graphModel?.edges || []) if (e.path) paths.add(e.path);
  for (const p of evidencePathsIn(manifest)) paths.add(p);
  if (show("review")) for (const p of reviewPaths(manifest.review)) paths.add(p);
  const watched = show("watch") && Array.isArray(manifest.watch) ? manifest.watch as WatchPoint[] : [];
  for (const [i, point] of watched.entries()) {
    if (filled(point?.path)) paths.add(point.path);
    checkPlace(code, `watch[${i}]`, point?.path, point?.line, undefined, warnings);
  }
  if (show("testResults")) {
    for (const f of testFiles(manifest.testResults))
      if (f?.path) paths.add(String(f.path));
    for (const f of testFiles(manifest.testResults))
      if (f?.path && code.read(String(f.path)) == null)
        warnings.push(`testResults: spec "${f.path}" cannot be read from the current directory — run render from the repo root`);
    for (const f of testFiles(manifest.testResults)) {
      checkPlace(code, "testResults", f?.path, f?.line, undefined, warnings);
      for (const test of items(f?.tests)) checkPlace(code, `testResults: "${test?.name ?? "?"}"`, f?.path, test?.line, undefined, warnings);
    }
    checkTestResults(manifest.testResults, warnings);
  }
  checkPlaces(code, fragments, graphModel, show("review") ? manifest.review : undefined, warnings);
  // Plan-independent change paths: every file the change names, in any field.
  const changed = new Set<string>();
  if (show("featureTree")) hunkPaths(manifest.featureTree, changed);
  for (const p of paths) changed.add(p);
  if (Array.isArray(manifest.files)) for (const f of manifest.files) changed.add(String(f));
  for (const p of [...changed]) changed.add(plainPath(p));
  if (code.target && !coverage && (show("featureTree") || show("review"))) {
    const read = isObject(manifest.review) ? (manifest.review as Review).read : undefined;
    const listed = show("review")
      ? [...items(read?.full), ...items(read?.partly), ...items(read?.notRead)]
      : items(manifest.skipped).map((s) => s?.path);
    checkCoverage(code.target, [...changed, ...listed.filter(filled)], warnings);
  }
  const planSection = !show("plan") || manifest.plan === undefined
    ? null
    : await renderPlan(manifest.plan, changed, t.plan, warnings);

  const graph = { lang, ...(graphModel ?? { nodes: [], edges: [], flows: [] }) };
  const pseudocode = show("flows")
    ? (manifest.pseudocode || [])
      .map(
        (f, i) =>
          `<figure class="flex flex-col gap-1" data-nsx-field="pseudocode[${i}]"><figcaption class="text-sm font-medium">${escHtml(f.title ?? "")}</figcaption>` +
          `<pre tabindex="0" class="pcode surface surface--default overflow-x-auto rounded-xl border border-border p-4 font-mono text-sm leading-6"><code class="language-nspseudo">${escHtml(dedent(f.code ?? ""))}</code></pre></figure>`,
      )
      .join("\n")
    : "";
  const flowsSection = pseudocode
    ? sectionCard("flows", t.flows, pseudocode)
    : "";

  const oneLiner = wrapConcepts(manifest.oneLiner ?? "", concepts);
  const close = SHARED_COPY[lang].close;
  // The size line comes with `watch`, so that a manifest without it draws the page as before.
  const hunksOfChange = code.target?.hunks ?? [];
  const scale = code.target && show("watch") && Array.isArray(manifest.watch)
    ? t.watch.scale(code.target.files.length, hunksOfChange.reduce((n, h) => n + h.added.length, 0),
      hunksOfChange.reduce((n, h) => n + h.removed.length, 0), manifest.watch.length)
    : "";
  const branches = show("featureTree") && Array.isArray(manifest.featureTree) ? manifest.featureTree.filter(isObject) as Record<string, unknown>[] : [];
  const first = branches
    .map((node) => ({ label: flatText(node.label), reason: flatText(node.readFirst) }))
    .filter((item) => item.label && item.reason);
  if (first.length > 1) warnings.push("featureTree: more than one branch has readFirst — name the one to read first");
  if (!first.length && branches.length > 1 && (code.target?.files.length ?? 0) > LARGE_FILES)
    warnings.push("featureTree: a large change needs readFirst on the branch to read first, with why");
  const overviewSection = renderOverview(background, problem, fix, t, concepts, scale, first);
  const watchSection = show("watch") ? renderWatch(manifest.watch, t, concepts, warnings) : "";
  const termsSection = background ? renderTerms(background, t, concepts) : "";
  const evidenceSection = show("evidence") ? renderEvidenceSection(evidenceItems, t) : "";
  const endToEndSection = show("endToEndFlows") && endToEndFlows.length
    ? renderEndToEnd(endToEndFlows, t, concepts, Boolean(code.target))
    : "";
  const coverageSection = coverage ? renderCoverage(coverage, t) : "";
  const featureTree = show("featureTree") ? renderTree(manifest.featureTree, t, concepts, code, warnings, close) : "";
  const testsSection = show("testResults") ? renderTestResults(manifest.testResults, t.tests) : "";
  const editsSection = show("edits") ? renderEdits(manifest.edits, t.edits, warnings) : "";
  const skippedSection = show("skipped") ? renderSkipped(manifest.skipped, t.skipped, warnings) : "";
  const reviewSection = show("review") ? renderReview(manifest.review, t.review, concepts, warnings) : "";

  const prose = (html: string) => `<div class="typography-prose nsx-prose">${html}</div>`;
  const lenses = (["creational", "structural", "behavioral"] as const).filter(lensOn).map((key) => ({
    key, html: wrapConcepts(manifest.lenses?.[key] || "", concepts),
  }));
  const lensSection = lenses.length
    ? sectionCard("lenses", t.lensesTitle, lenses.map(({ key, html }) =>
      `<div id="sec-lenses-${key}" data-nsx-field="lenses.${key}"><h3 class="text-base font-semibold">${escHtml(t.lenses[key])}</h3>${prose(html)}</div>`).join(""))
    : "";
  const graphSection = show("graph")
    ? sectionCard("graph", t.diagram, `<div class="lens-diagram rounded-2xl"><script class="graph-model" type="application/json">${escJson(graph)}</script></div>`, ' data-nsx-field="graph"')
    : "";

  // Four tabs, in the order a reader asks: what is this, what changes for them, how it runs, how we know.
  // A tab with nothing in it is left out. The parts that name code sit under the code-reader heading.
  const join = (...parts: string[]) => parts.filter(Boolean).join("\n  ");
  const readers = (...parts: string[]) => {
    const inner = join(...parts);
    return inner
      ? `<div class="nsx-code-readers flex flex-col gap-4 md:gap-6" data-nsx-group="code-readers">\n  <h2 class="card__title text-lg font-semibold">${escHtml(t.codeReaders)}</h2>\n  ${inner}\n  </div>`
      : "";
  };
  const treeSection = featureTree ? sectionCard("featureTree", t.features, featureTree, ' data-nsx-field="featureTree"') : "";
  const changes = join(treeSection, editsSection, readers(coverageSection, skippedSection, lensSection));
  const flows = join(endToEndSection, readers(graphSection, flowsSection));
  const checks = join(reviewSection, evidenceSection, planSection ?? "", testsSection);
  // Written from the manifest: what to check on this very change.
  const guide = renderHowToReview(manifest.howToReview, {
    t, lang, warnings, flows: endToEndFlows, hunkRefs: featureHunks(manifest.featureTree),
    hasProblem: Boolean(problem), hasFix: Boolean(fix), sections: overviewSection + watchSection + changes + flows + checks,
  });
  const { sections, nav } = pageTabs([
    { id: "overview", title: t.tabs.overview, html: join(overviewSection, watchSection, termsSection, guide) },
    { id: "change", title: t.tabs.change, html: changes },
    { id: "flows", title: t.tabs.flows, html: flows },
    { id: "checks", title: t.tabs.checks, html: checks },
  ]);

  checkFeaturesOnly("oneLiner", [stripTags(manifest.oneLiner || "")], warnings);
  if (show("featureTree")) checkFeaturesOnly("featureTree", treeTexts(manifest.featureTree), warnings);
  if (fragments.some((frag) => /class\s*=\s*["'][^"']*\bterm\b/.test(String(frag))))
    warnings.push(
      `hand-written .term span — list the word in concepts and let render wrap it`,
    );

  const labels: string[] = [];
  for (const frag of fragments) {
    for (const m of String(frag).matchAll(REF_RE))
      labels.push(m[2].replace(/<[^>]+>/g, "").trim());
  }
  for (const n of graphModel?.nodes || []) if (n.label) labels.push(n.label);
  for (const e of graphModel?.edges || [])
    labels.push(e.decides ? `${e.label ?? ""} — ${e.decides}` : (e.label ?? ""));

  const bareFields: [string, string | undefined][] = [["oneLiner", manifest.oneLiner]];
  for (const detail of endToEndDetails) bareFields.push([detail.field, detail.html]);
  if (problem?.technical) bareFields.push(["problem.technical", problem.technical]);
  if (fix?.technical) bareFields.push(["fix.technical", fix.technical]);
  if (lensOn("creational")) bareFields.push(["lenses.creational", manifest.lenses?.creational]);
  if (lensOn("structural")) bareFields.push(["lenses.structural", manifest.lenses?.structural]);
  if (lensOn("behavioral")) bareFields.push(["lenses.behavioral", manifest.lenses?.behavioral]);

  return {
    oneLiner,
    sections,
    nav,
    embed: [...paths],
    embedBefore: code.target ? [...beforePathsIn(manifest)] : [],
    // The plan is a working file of this skill, not a part of the explained version.
    embedFromDisk: planSection ? [manifest.plan as string] : [],
    note: targetNote(code.target, t),
    ui: { plain: t.plain },
    css: [
      overviewSection || termsSection ? BACKGROUND_CSS + PROBLEM_FIX_CSS : "",
      overviewSection || featureTree ? VIEWS_CSS : "",
      evidenceSection ? EVIDENCE_CSS : "",
      endToEndSection ? END_TO_END_CSS : "",
      featureTree || endToEndSection ? BEHAVIOR_CSS : "",
      coverageSection ? COVERAGE_CSS : "",
    ].filter(Boolean).join("") || undefined,
    prose: [oneLiner, overviewSection, watchSection, termsSection, endToEndSection, featureTree, lensSection, reviewSection, editsSection],
    labels,
    refFragments: fragments,
    afterWrite: () => checkBareCode(bareFields, warnings),
  };
}

export const reviewer: Template = {
  id: "reviewer",
  required: ["title", "oneLiner", "graph"],
  summary: {
    vi: "Giải thích một change: lời thường, rồi phần cho người đọc code: cây tính năng, ba góc nhìn, sơ đồ, luồng chạy, kết quả test.",
    en: "Explain a code change: plain terms, then the code-reader part: feature tree, three lenses, diagram, flows, test results.",
  },
  playbook: join(dirname(fileURLToPath(import.meta.url)), "playbook.md"),
  render,
};
