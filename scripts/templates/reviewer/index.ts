// Reviewer template: explains a code change. Plain terms for readers, then the code-reader part:
// feature tree, three lenses, diagram, flows, tests.

import { readFile, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { GraphModel } from "../../src/types.ts";
import { escAttr, escHtml, escJson, stripTags } from "../../core/html.ts";
import { inertTerms, wrapConcepts } from "../../core/concepts.ts";
import type { Concept } from "../../core/concepts.ts";
import { REF_RE, checkBareCode, refSpan, refsIn } from "../../core/refs.ts";
import { validateGraph } from "../../core/graph.ts";
import { secretDiffReason } from "../../core/secrets.ts";
import { checkHunk, checkPlace, holdsQuote, placeProblem } from "../../core/locate.ts";
import { checkFeatureCoverage } from "../../core/coverage.ts";
import type { CoverageResult } from "../../core/coverage.ts";
import type { CodeVersion, Target, TargetRemote } from "../../core/target.ts";
import type { RenderContext, Template, TemplateResult } from "../../core/template.ts";
import { SHARED_COPY } from "../../core/l10n.ts";
import { L10N } from "./l10n.ts";
import { howToTitle, renderHowToReview } from "./how-to.ts";
import { END_TO_END_CSS } from "./flow-css.ts";
import { COMPONENT_CSS } from "./components-css.ts";
import { BEHAVIOR_CSS } from "./behavior-css.ts";
import { BACKGROUND_CSS } from "./background-css.ts";
import { PROBLEM_FIX_CSS } from "./problem-fix-css.ts";
import { CODE_CHANGES_CSS, VIEWS_CSS } from "./code-changes-css.ts";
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
import { chipClass, chipSpan, sectionCard, shortPath, viewTabs } from "../../core/ui.ts";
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
  environment?: string; earlier?: TestRun[]; files?: TestFile[];
}
interface Located { path?: string; line?: number }
interface Claim extends Located { claim?: string; holds?: string; proof?: string }
interface Finding extends Located { title?: string; severity?: string; status?: string; scenario?: string; evidence?: string; fix?: string }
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
  users: string;
  area: string;
  problem: string;
  terms: EndToEndTerm[];
}
interface ProblemModel {
  what: string;
  who: string;
  when: string;
  cause: string;
  causeState: "known" | "unknown";
  technical: string;
}
interface FixModel {
  what: string;
  why: string;
  technical: string;
}
interface CodeChangeEntry {
  path: string;
  role: string;
  user: string;
  what: string;
  why: string;
  index: number;
}
interface EvidenceHunkRef { path: string; line?: number }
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
interface FeatureHunk { path: string; line?: number; diff: string; explain: string; technical?: string }
interface FeatureChange {
  kind?: string; text?: string; old?: string; new?: string; hunks: FeatureHunk[];
  behavior: BehaviorSet; field: string;
}
interface FeatureNode { label: string; children: FeatureNode[]; changes: FeatureChange[] }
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
interface EndToEndFlow { title: string; steps: EndToEndStep[]; untraced: string[] }
interface ComponentStepLink { flow: number; step: number }
interface ComponentModel {
  id: string;
  name: string;
  what: string;
  receives: string;
  handsOn: string;
  talksTo: string[];
  external: boolean;
  change: EndToEndStep["change"];
  before: string;
  flowSteps: ComponentStepLink[];
  graphNodes: string[];
  detail?: string;
  terms: EndToEndTerm[];
  untraced: string[];
}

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
    warnings.push("background: expected an object with product, users, area, problem, and terms");
    return null;
  }
  const rec = raw as Record<string, unknown>;
  const field = (key: "product" | "users" | "area" | "problem", hint: string): string => {
    const value = flatText(rec[key]);
    if (!value) warnings.push(`background: missing ${key} — ${hint}`);
    else checkFeaturesOnly(`background.${key}`, [value], warnings);
    return value;
  };
  const product = field("product", "say in everyday words what the product is");
  const users = field("users", "say in everyday words who uses it");
  const area = field("area", "say in everyday words which part this change is about");
  const problem = field("problem", "say in everyday words what was wrong or missing before");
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
  return { product, users, area, problem, terms };
}

function renderBackground(bg: BackgroundModel, t: Copy, concepts: Concept[]): string {
  const text = (value: string) => wrapConcepts(escHtml(value), concepts);
  const fields = (
    [
      ["product", t.background.product, bg.product],
      ["users", t.background.users, bg.users],
      ["area", t.background.area, bg.area],
      ["problem", t.background.problem, bg.problem],
    ] as [string, string, string][]
  ).map(([field, label, value]) =>
    `<div class="nsx-bg-field" data-nsx-field="background.${field}"><dt>${escHtml(label)}</dt><dd>${text(value)}</dd></div>`,
  ).join("");
  return sectionCard(
    "background",
    escHtml(t.background.title),
    `<div class="nsx-bg"><dl class="nsx-bg-grid">${fields}</dl></div>`,
    ' data-nsx-field="background"',
  );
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
  const field = (key: "what" | "who" | "when", hint: string): string => {
    const value = flatText(rec[key]);
    if (!value) warnings.push(`problem: missing ${key} — ${hint}`);
    else checkFeaturesOnly(`problem.${key}`, [value], warnings);
    return value;
  };
  const what = field("what", "say in plain words what was wrong or missing");
  const who = field("who", "say in plain words who saw it");
  const when = field("when", "say in plain words when they saw it");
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
  return { what, who, when, cause, causeState, technical: technicalView(rec.technical, "problem", warnings) };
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
  return { what, why, technical: technicalView(rec.technical, "fix", warnings) };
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

function normalizeCodeChanges(raw: unknown, warnings: string[]): Map<string, CodeChangeEntry> {
  const map = new Map<string, CodeChangeEntry>();
  if (raw == null) return map;
  if (!Array.isArray(raw)) {
    warnings.push("codeChanges: expected a list of {path, what, why} entries");
    return map;
  }
  raw.forEach((item, i) => {
    if (!isObject(item)) {
      warnings.push(`codeChanges[${i}]: entry is not an object`);
      return;
    }
    const rec = item as Record<string, unknown>;
    const path = flatText(rec.path);
    const what = flatText(rec.what);
    const why = flatText(rec.why);
    if (!path) warnings.push(`codeChanges[${i}]: missing path`);
    if (!what) warnings.push(`codeChanges[${i}]: missing what — say what changed in this file`);
    if (!why) warnings.push(`codeChanges[${i}]: missing why — say why this file changed`);
    if (!path || !what || !why) return;
    const role = flatText(rec.role);
    const user = flatText(rec.user);
    if (!role) warnings.push(`codeChanges[${i}]: missing role — say what this file is for`);
    if (!user) warnings.push(`codeChanges[${i}]: missing user — say what a person sees because of this file's change`);
    else checkFeaturesOnly(`codeChanges[${i}].user`, [user], warnings);
    const key = normPath(path);
    if (map.has(key)) {
      warnings.push(`codeChanges[${i}]: duplicate path "${path}"`);
      return;
    }
    map.set(key, { path, role, user, what, why, index: i });
  });
  return map;
}

function codeChangeEntry(
  map: Map<string, CodeChangeEntry>,
  file: CoverageResult["files"][number],
): CodeChangeEntry | undefined {
  const byPath = map.get(normPath(file.path));
  if (byPath) return byPath;
  return file.from ? map.get(normPath(file.from)) : undefined;
}

/** One section seen from both sides: what a person meets, and what the code does. */
function twoViews(user: string, technical: string, field: string, t: Copy, concepts: Concept[]): string {
  if (!technical) return `<div class="nsx-pf">${user}</div>`;
  return `<div class="nsx-pf">` + viewTabs(`nsx-views-${field.split(".")[0]}`, [
    { key: "user", label: t.views.user, html: user },
    {
      key: "technical", label: t.views.technical, attrs: ` data-nsx-field="${field}"`,
      html: `<div class="typography-prose nsx-prose">${wrapConcepts(technical, concepts)}</div>`,
    },
  ]) + `</div>`;
}

function renderProblem(problem: ProblemModel, t: Copy, concepts: Concept[]): string {
  const text = (value: string) => wrapConcepts(escHtml(value), concepts);
  const causeText = problem.cause
    ? text(problem.cause) + (problem.causeState === "unknown"
      ? ` <span class="nsx-pf-cause-unknown">(${escHtml(t.problem.causeUnknownTag)})</span>` : "")
    : `<span class="nsx-pf-cause-unknown">${escHtml(t.problem.causeUnknown)}</span>`;
  const user =
    `<dl class="nsx-pf-grid">` +
    `<div class="nsx-pf-field" data-nsx-field="problem.what"><dt>${escHtml(t.problem.what)}</dt><dd>${text(problem.what)}</dd></div>` +
    `<div class="nsx-pf-field" data-nsx-field="problem.who"><dt>${escHtml(t.problem.who)}</dt><dd>${text(problem.who)}</dd></div>` +
    `<div class="nsx-pf-field" data-nsx-field="problem.when"><dt>${escHtml(t.problem.when)}</dt><dd>${text(problem.when)}</dd></div>` +
    `<div class="nsx-pf-field nsx-pf-field--wide" data-nsx-field="problem.cause"><dt>${escHtml(t.problem.cause)}</dt><dd>${causeText}</dd></div>` +
    `</dl>`;
  return sectionCard(
    "problem",
    escHtml(t.problem.title),
    twoViews(user, problem.technical, "problem.technical", t, concepts),
    ' data-nsx-field="problem"',
  );
}

function renderFix(fix: FixModel, t: Copy, concepts: Concept[]): string {
  const text = (value: string) => wrapConcepts(escHtml(value), concepts);
  const user =
    `<dl class="nsx-pf-grid">` +
    `<div class="nsx-pf-field" data-nsx-field="fix.what"><dt>${escHtml(t.fix.what)}</dt><dd>${text(fix.what)}</dd></div>` +
    `<div class="nsx-pf-field" data-nsx-field="fix.why"><dt>${escHtml(t.fix.why)}</dt><dd>${text(fix.why)}</dd></div>` +
    `</dl>`;
  return sectionCard(
    "fix",
    escHtml(t.fix.title),
    twoViews(user, fix.technical, "fix.technical", t, concepts),
    ' data-nsx-field="fix"',
  );
}

function diffHtml(diff: string): string {
  return diff.split(/\r?\n/).map((line) => {
    const cls = line.startsWith("+") && !line.startsWith("+++")
      ? "ft-add"
      : line.startsWith("-") && !line.startsWith("---")
        ? "ft-del"
        : "ft-ctx";
    return `<span class="${cls}">${escHtml(line)}</span>`;
  }).join("\n");
}

/** One diff, everywhere diffs show: what it does, then the code, in one column. */
function hunkItem(
  id: string,
  hunk: { path: string; line?: number; diff: string; explain: string; technical?: string },
  opts: { where?: string; heading?: string; cls?: string; attrs?: string },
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
    `<p class="ft-path font-mono text-xs text-muted wrap-anywhere">${escHtml(at)}</p>` +
    `<pre tabindex="0" class="ft-diff surface surface--secondary rounded-xl p-3 font-mono text-xs leading-5">${diffHtml(hunk.diff)}</pre>` +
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

interface ChangeNode { files: string[]; children: Map<string, ChangeNode> }

/** The feature labels shared by every hunk of a file: where the file sits in the change tree. */
function commonTrail(trails: string[][]): string[] {
  const [first = [], ...rest] = trails;
  let n = 0;
  while (n < first.length && rest.every((trail) => trail[n] === first[n])) n++;
  return first.slice(0, n);
}

// The change tree of the main source files: feature, then file, then each diff. Tests and formal
// specifications are not main source, so they never get here.
function renderCodeChanges(
  entries: Map<string, CodeChangeEntry>,
  coverage: CoverageResult,
  t: Copy,
  concepts: Concept[],
  close: string,
): string {
  const text = (value: string) => wrapConcepts(escHtml(value), concepts);
  const toneFor = (status: string): Color =>
    status === "added" ? "success" : status === "deleted" ? "danger" : status === "modified" ? "warning" : "default";
  const field = (label: string, value: string) =>
    value ? `<div class="nsx-cc-meta-field"><dt>${escHtml(label)}</dt><dd>${text(value)}</dd></div>` : "";
  const root: ChangeNode = { files: [], children: new Map() };
  coverage.main.forEach((file, fileIndex) => {
    const entry = codeChangeEntry(entries, file);
    if (!entry) return;
    const dialogId = `nsx-cc-dlg-${fileIndex}`;
    const hunks = file.items.map((item, j) => hunkItem(
      `nsx-cc-views-${fileIndex}-${j}`,
      item,
      {
        where: item.labels.join(" › "),
        heading: `${t.codeChanges.hunkExplain} ${j + 1}`,
        cls: "nsx-cc-hunk",
        attrs: ` id="nsx-cc-hunk-${fileIndex}-${j}" data-path="${escAttr(item.path)}"${item.line != null ? ` data-line="${item.line}"` : ""}`,
      },
      t,
      concepts,
    )).join("");
    const from = file.from ? `<span class="nsx-cc-from">${shortPath(file.from)} →</span> ` : "";
    const fullPath = file.from ? `${file.from} → ${file.path}` : file.path;
    const views = viewTabs(`nsx-cc-file-views-${fileIndex}`, [
      ...entry.user ? [{ key: "user" as const, label: t.views.user, html: `<p class="nsx-cc-explain-text">${text(entry.user)}</p>` }] : [],
      {
        key: "technical" as const, label: t.views.technical,
        html: `<dl class="nsx-cc-meta">${field(t.codeChanges.fileWhat, entry.what)}${field(t.codeChanges.fileWhy, entry.why)}</dl>`,
      },
    ]);
    const body =
      `<dl class="nsx-cc-meta">${field(t.codeChanges.fileRole, entry.role)}</dl>` +
      views +
      `<ul class="nsx-cc-hunks">${hunks}</ul>`;
    const card =
      `<li class="nsx-cc-node"><article data-nsx-field="codeChanges[${entry.index}]">` +
      `<button type="button" class="nsx-dlg-trigger nsx-cc-file" id="nsx-cc-btn-${fileIndex}" popovertarget="${dialogId}" aria-haspopup="dialog" title="${escAttr(fullPath)}">` +
        `<span class="nsx-cc-headline">${chipSpan(`tr-chip ${chipClass(toneFor(file.status))}`, t.coverage.statuses[file.status])}` +
        `<span class="nsx-cc-path font-mono">${from}${shortPath(file.path)}</span></span>` +
        (entry.user ? `<span class="nsx-cc-summary">${inertTerms(text(entry.user))}</span>` : "") +
      `</button>` +
      diffDialog(dialogId, `<span class="font-mono">${escHtml(fullPath)}</span>`, body, close) +
      `</article></li>`;
    let node = root;
    for (const label of commonTrail(file.items.map((item) => item.labels))) {
      let child = node.children.get(label);
      if (!child) node.children.set(label, child = { files: [], children: new Map() });
      node = child;
    }
    node.files.push(card);
  });
  const list = (node: ChangeNode): string =>
    [...node.children].map(([label, child]) =>
      `<li class="nsx-cc-node"><p class="nsx-cc-feature">${text(label)}</p><ul class="nsx-cc-tree">${list(child)}</ul></li>`,
    ).join("") + node.files.join("");
  return sectionCard(
    "codeChanges",
    escHtml(t.codeChanges.title),
    `<div class="nsx-cc"><ul class="nsx-cc-tree nsx-cc-root">${list(root)}</ul></div>`,
    ' data-nsx-field="codeChanges"',
  );
}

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

function resolveEvidenceSupport(raw: unknown, t: Copy, opts: {
  hasProblem: boolean;
  hasFix: boolean;
  flows: EndToEndFlow[];
  hunkRefs: EvidenceHunkRef[];
  coverage: CoverageResult | null;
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
    let href = "#sec-featureTree";
    if (opts.coverage) {
      outer: for (let fi = 0; fi < opts.coverage.main.length; fi++) {
        const file = opts.coverage.main[fi];
        for (let j = 0; j < file.items.length; j++) {
          const item = file.items[j];
          if (normPath(item.path) === path && (line == null || item.line == null || item.line === line)) {
            href = `#nsx-cc-hunk-${fi}-${j}`;
            break outer;
          }
        }
      }
    }
    return { ok: true, label, href };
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
  coverage: CoverageResult | null;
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
      coverage: opts.coverage,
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
      "",
      // One sentence: nothing to open.
      false,
    );
  }
  const cards = items.map((item) => {
    const chips = [
      chipSpan(`tr-chip ${chipClass("default")}`, t.evidence.kinds[item.kind]),
      item.stage
        ? `<span class="nsx-ev-chip-stage">${escHtml(item.stage === "before" ? t.evidence.before : t.evidence.after)}</span>`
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
          `<p class="nsx-ev-note"><a class="nsx-ev-link" href="${escAttr(item.relPath)}" target="_blank" rel="noopener">${escHtml(t.evidence.local)}: ${escHtml(item.relPath)}</a>${escHtml(size)}</p>`,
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
  if (ev.path) {
    const full = ev.line != null ? `${ev.path}:${ev.line}` : ev.path;
    const base = ev.stage === "before" && baseKnown ? ' data-nsx-open-base="1"' : "";
    parts.push(
      `<button type="button" class="nsx-ba-file button button--ghost button--sm" data-nsx-open-path="${escAttr(ev.path)}" data-nsx-open-line="${ev.line ?? ""}"${base} title="${escAttr(full)}" aria-label="${escAttr(full)}">${shortPath(ev.path, ev.line)}</button>`,
    );
  }
  if (ev.quote) parts.push(`<code class="nsx-ba-quote">${escHtml(ev.quote)}</code>`);
  if (ev.note) parts.push(`<span class="nsx-ba-note">${escHtml(ev.note)}</span>`);
  return `<li class="nsx-ba-ev">${parts.join("")}</li>`;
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
  if (!explain)
    warnings.push(
      `featureTree: ${where} hunk has no plain explanation — say what this diff does in a sentence a reader understands`,
    );
  const secret = secretDiffReason(path, diff, code);
  if (secret) warnings.push(`featureTree: ${where} diff of ${path} left out — ${secret}`);
  else checkHunk(code, `featureTree: ${where}`, path, diff, warnings);
  checkPlace(code, `featureTree: ${where}`, path, line, undefined, warnings);
  const technical = flatText(rec.technical);
  return { path, line, diff: secret ? "…" : diff, explain, ...(technical ? { technical } : {}) };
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
  if (rec.behavior == null)
    warnings.push(
      `featureTree: ${where} change has no behaviour before/after — add behavior with trigger, before, after, and evidence where you have it`,
    );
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
  return { label, children, changes };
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
  const renderNode = (node: FeatureNode): string => {
    const hunks = relativeHunks(node);
    const kids = node.children.length
      ? `<ul>${node.children.map(renderNode).join("")}</ul>`
      : "";
    const toneSource = node.changes.length
      ? node.changes.map((change) => change.kind ?? "")
      : nestedKinds(node);
    const kinds = new Set(toneSource.filter(Boolean));
    const tone = kinds.size === 1 ? (FT_CLASS[[...kinds][0] ?? ""] ?? "") : "";
    const desc = node.changes.map(hunkBody).join(" ");
    const face = desc ? `${textOf(node.label)} ${desc}` : textOf(node.label);
    if (!hunks.length)
      return `<li class="ft-item"><div class="ft-row"><span class="${["ft-label", tone].filter(Boolean).join(" ")}"><span>${inertTerms(face)}</span></span></div>${kids}</li>`;
    const n = ++seq;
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
    const items = hunks.map((hunk, i) => hunkItem(`ftc-${n}-views-${i}`, hunk, { where: hunk.where }, t, concepts)).join("");
    return `<li class="ft-item"><div class="ft-row">` +
      `<button type="button" class="${["ft-trigger nsx-dlg-trigger button button--ghost button--sm", tone].filter(Boolean).join(" ")}" id="ftb-${n}" popovertarget="ftc-${n}" aria-haspopup="dialog"><span>${inertTerms(face)}</span></button>` +
      diffDialog(`ftc-${n}`, textOf(node.label), `${behaviorBlock}<ul class="flex flex-col gap-4">${items}</ul>`, close) +
      `</div>${kids}</li>`;
  };
  return `<div class="ftree-scroll"><ul class="ftree">${nodes.map(renderNode).join("")}</ul></div>`;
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
    for (const key of ["label", "text", "old", "new", "explain"]) if (key in rec) out.push(rec[key]);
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

function renderReview(raw: unknown, t: ReviewCopy, concepts: Concept[], warnings: string[]): string {
  if (raw == null) return "";
  if (!isObject(raw)) {
    warnings.push("review: expected an object");
    return "";
  }
  const review = raw as Review;
  const text = (value: unknown) => wrapConcepts(escHtml(value ?? ""), concepts);
  const chip = (tone: string, label: string) => chipSpan(`tr-chip tr-${tone} ${chipClass(TONE[tone])} me-1`, label);
  const at = (item: Located, desc: string) => {
    if (!filled(item.path)) return "";
    const line = Number.isInteger(item.line) && Number(item.line) >= 1 ? item.line : undefined;
    return refSpan(item.path, line, desc, item.path.split("/").pop() ?? item.path);
  };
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
    return `<article class="surface surface--secondary flex flex-col gap-1 rounded-2xl p-3 text-sm" data-nsx-field="${where}"><p>${severity}${status}<span class="tr-sub font-semibold">${text(f?.title)}</span> ${at(f ?? {}, t.findingDesc)}</p>` +
      `${part(t.scenario, f?.scenario)}${part(t.evidence, f?.evidence)}${part(t.fix, f?.fix)}</article>`;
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
      ? `<p><span class="tr-sub font-semibold">${t.readKinds[kind]}:</span> ${list.map((p) => `<code class="font-mono wrap-anywhere">${escHtml(p)}</code>`).join(", ")}</p>`
      : "";
  }).join("");
  if (read) parts.push(head(t.read), `<div class="flex flex-col gap-1 text-sm" data-nsx-field="review.read">${read}</div>`);

  return sectionCard("review", t.title, parts.join(""), ' data-nsx-field="review"');
}

interface Manifest {
  /** Changed files that the page leaves out on purpose. */
  skipped?: { path?: string; why?: string }[];
  review?: unknown;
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
    return `<li data-nsx-field="skipped[${i}]"><code class="font-mono wrap-anywhere">${escHtml(item?.path ?? "")}</code> — ${escHtml(item?.why ?? "")}</li>`;
  });
  return rows.length
    ? sectionCard("skipped", heading, `<ul class="flex list-disc flex-col gap-1 ps-5 text-sm">${rows.join("")}</ul>`, ' data-nsx-field="skipped"')
    : "";
}

function renderRemoteLinks(remote: TargetRemote, t: Copy): string {
  const note = (text: string) => `<span class="nsx-remote-note">${escHtml(text)}</span>`;
  const link = (url: string, label: string) =>
    `<a class="nsx-remote-link" href="${escAttr(url)}" target="_blank" rel="noopener noreferrer">${escHtml(label)}</a>`;
  const sep = `<span class="nsx-remote-sep" aria-hidden="true">·</span>`;
  if (!remote.remote) return note(t.remote.noRemote);
  const items: string[] = [];
  const known = Boolean(remote.forge && remote.webUrl);
  if (!known) {
    items.push(note(remote.host ? t.remote.unknownHost(remote.host, remote.project ?? "") : t.remote.unknownRemote(remote.remote)));
  }
  if (remote.request) {
    const label = t.remote.request(remote.request.kind, remote.request.number);
    items.push(known && remote.request.url ? link(remote.request.url, label) : note(label));
  }
  if (remote.branch) {
    const label = remote.branch.onRemote
      ? t.remote.branch(remote.branch.name)
      : remote.branch.local ? t.remote.branchLocal(remote.branch.name) : t.remote.branchNotRemote(remote.branch.name);
    items.push(known && remote.branch.url && remote.branch.onRemote ? link(remote.branch.url, label) : note(label));
  }
  if (remote.compareUrl && known && remote.head) {
    items.push(link(remote.compareUrl, t.remote.compare(remote.base.sha.slice(0, 10), remote.head.sha.slice(0, 10))));
  }
  const baseLabel = t.remote.baseCommit(remote.base.sha.slice(0, 10));
  items.push(known && remote.base.onRemote && remote.base.url ? link(remote.base.url, baseLabel) : note(t.remote.notOnRemote(baseLabel)));
  if (remote.head) {
    const headLabel = t.remote.headCommit(remote.head.sha.slice(0, 10));
    items.push(known && remote.head.onRemote && remote.head.url ? link(remote.head.url, headLabel) : note(t.remote.notOnRemote(headLabel)));
  }
  return `<span class="nsx-remote-k">${escHtml(t.remote.title)}:</span> ${items.join(sep)}`;
}

function targetNote(target: Target | null, t: Copy): string {
  if (!target) return "";
  const id = (commit: string) => `<code class="font-mono">${escHtml(commit.slice(0, 10))}</code>`;
  const main = t.target(target.head && id(target.head), id(target.base), escHtml(target.ref ?? ""));
  return `${main}<br><span class="nsx-remote">${renderRemoteLinks(target.remote, t)}</span>`;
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
  if (manifest.codeChanges != null && !show("codeChanges")) extra.push("codeChanges");
  if (manifest.behavior != null && !show("behavior")) extra.push("behavior");
  if (manifest.endToEndFlows != null && !show("endToEndFlows")) extra.push("endToEndFlows");
  if (manifest.components != null && !show("components")) extra.push("components");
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

function renderBehaviorSection(set: BehaviorSet, t: Copy, concepts: Concept[], baseKnown: boolean): string {
  if (!set.cases.length && !set.untraced.length) return "";
  return sectionCard(
    "behavior",
    escHtml(t.behavior.title),
    renderBehaviorCases(set.cases, set.untraced, t, concepts, "behavior", false, baseKnown),
    ' data-nsx-field="behavior"',
  );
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
      if (change !== "same" && !trigger)
        warnings.push(`${at}: touched step needs trigger — say the same condition that leads to the step before and after`);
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
      if (change !== "same" && beforeState === "present" && !before)
        warnings.push(`${at}: touched step needs before — say what was different before`);
      if (before) checkFeaturesOnly(`${at}.before`, [before], warnings);
      const after = afterRaw || (afterState === "present" ? plain : "");
      if (change !== "same" && afterState === "present" && !after)
        warnings.push(`${at}: missing after — say what happens now under this trigger`);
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
  stepComponents: Map<string, { id: string; name: string }[]> = new Map(),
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
      const behavior = changed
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
      const linked = stepComponents.get(`${fi}:${si}`) ?? [];
      const componentLinks = linked.length
        ? `<div class="nsx-j-step-components"><span class="nsx-j-step-components-k">${escHtml(t.components.onStep)}:</span> ${linked.map((c) => `<a class="nsx-comp-link" href="#nsx-comp-${escAttr(c.id)}">${escHtml(c.name)}</a>`).join(", ")}</div>`
        : "";
      return (
        `<li class="nsx-j-step${changed ? ` nsx-j-step--${step.change}` : ""}" id="nsx-flow-${fi}-step-${si}" data-change="${escHtml(step.change)}" data-branch="${escHtml(step.branch)}" data-nsx-field="endToEndFlows[${fi}].steps[${si}]">` +
        `<span class="nsx-j-num" aria-hidden="true">${si + 1}</span>` +
        `<div class="nsx-j-body">${meta}<p class="nsx-j-plain">${text(step.plain)}</p>${behavior}${detail}${componentLinks}</div>` +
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

function normalizeComponents(
  raw: unknown,
  flows: EndToEndFlow[],
  graph: GraphModel | undefined,
  warnings: string[],
): ComponentModel[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) {
    warnings.push("components: expected a list of components");
    return [];
  }
  if (!raw.length) {
    warnings.push("components: needs at least one component");
    return [];
  }
  const graphNodeIds = new Set((graph?.nodes ?? []).map((n) => n.id));
  const models: ComponentModel[] = [];
  const seen = new Set<string>();
  raw.forEach((item, i) => {
    const where = `components[${i}]`;
    if (!isObject(item)) {
      warnings.push(`${where}: component is not an object`);
      return;
    }
    const rec = item as Record<string, unknown>;
    const id = String(rec.id ?? "").trim();
    if (!id) warnings.push(`${where}: missing id — give the component a stable id for links`);
    else if (seen.has(id)) warnings.push(`${where}: duplicate id "${id}"`);
    else seen.add(id);
    const plain = (key: string, hint: string): string => {
      const value = String(rec[key] ?? "").replace(/\s+/g, " ").trim();
      if (!value) warnings.push(`${where}: missing ${key} — ${hint}`);
      else checkFeaturesOnly(`${where}.${key}`, [value], warnings);
      return value;
    };
    const name = plain("name", "give the component an everyday name");
    const what = plain("what", "say in one plain sentence what this component is and what job it does");
    const receives = plain("receives", "say in plain words what it receives");
    const handsOn = plain("handsOn", "say in plain words what it passes on");
    let external = false;
    if (rec.external != null) {
      if (typeof rec.external !== "boolean") warnings.push(`${where}: external must be true or false`);
      else external = rec.external;
    }
    let talksTo: string[] = [];
    if (rec.talksTo == null) {
      warnings.push(`${where}: missing talksTo — list the component ids it talks to, or []`);
    } else if (!Array.isArray(rec.talksTo)) {
      warnings.push(`${where}: talksTo must be a list of component ids`);
    } else {
      talksTo = rec.talksTo.map((v) => String(v ?? "").trim()).filter(Boolean);
    }
    let change = rec.change == null || rec.change === "" ? "same" : String(rec.change).trim().toLowerCase();
    if (!END_CHANGES.has(change)) {
      warnings.push(`${where}: change must be same, added, modified, or removed (got "${String(rec.change)}")`);
      change = "same";
    }
    const before = String(rec.before ?? "").replace(/\s+/g, " ").trim();
    if (change !== "same" && !before)
      warnings.push(`${where}: touched component needs before — say what was different before`);
    if (before) checkFeaturesOnly(`${where}.before`, [before], warnings);
    let detail = "";
    if (rec.detail != null) {
      if (typeof rec.detail !== "string") warnings.push(`${where}: detail must be an HTML fragment string`);
      else detail = rec.detail.trim();
    }
    if (!detail)
      warnings.push(`${where}: missing detail — add the real name, file and main functions in the technical detail`);
    const terms: EndToEndTerm[] = [];
    if (rec.terms != null && !Array.isArray(rec.terms))
      warnings.push(`${where}: terms must be a list of {term, explain}`);
    if (Array.isArray(rec.terms)) {
      rec.terms.forEach((termRaw, k) => {
        const at = `${where}.terms[${k}]`;
        if (!isObject(termRaw)) {
          warnings.push(`${at}: term is not an object`);
          return;
        }
        const tr = termRaw as Record<string, unknown>;
        const term = String(tr.term ?? "").trim();
        const explain = String(tr.explain ?? "").replace(/\s+/g, " ").trim();
        if (!term) warnings.push(`${at}: missing term`);
        if (!explain) warnings.push(`${at}: missing explain — say what the term means in everyday words`);
        if (term && explain) terms.push({ term, explain });
      });
    }
    if (detail && terms.length === 0)
      warnings.push(`${where}: detail needs terms — explain each technical term in place in everyday words`);
    const flowSteps: ComponentStepLink[] = [];
    if (rec.flowSteps != null && !Array.isArray(rec.flowSteps))
      warnings.push(`${where}: flowSteps must be a list of {flow, step}`);
    if (Array.isArray(rec.flowSteps)) {
      rec.flowSteps.forEach((link, k) => {
        const at = `${where}.flowSteps[${k}]`;
        if (!isObject(link)) {
          warnings.push(`${at}: link is not an object`);
          return;
        }
        const lr = link as Record<string, unknown>;
        const flow = Number(lr.flow);
        const step = Number(lr.step);
        if (!Number.isInteger(flow) || !Number.isInteger(step) || flow < 0 || step < 0) {
          warnings.push(`${at}: flow and step must be zero-based integers`);
          return;
        }
        flowSteps.push({ flow, step });
      });
    }
    const graphNodes: string[] = [];
    if (rec.graphNodes != null && !Array.isArray(rec.graphNodes))
      warnings.push(`${where}: graphNodes must be a list of graph node ids`);
    if (Array.isArray(rec.graphNodes))
      rec.graphNodes.forEach((idRaw, k) => {
        const nodeId = String(idRaw ?? "").trim();
        if (nodeId) graphNodes.push(nodeId);
        else warnings.push(`${where}.graphNodes[${k}]: empty node id`);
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
      u.forEach((noteRaw, k) => {
        const note = String(noteRaw ?? "").replace(/\s+/g, " ").trim();
        if (note) {
          untraced.push(note);
          checkFeaturesOnly(`${where}.untraced[${k}]`, [note], warnings);
        } else warnings.push(`${where}.untraced[${k}]: empty note — say what was not traced`);
      });
    } else if (u != null) {
      warnings.push(`${where}: untraced must be a sentence or a list of sentences`);
    }
    models.push({
      id, name, what, receives, handsOn, talksTo, external,
      change: change as ComponentModel["change"], before, flowSteps, graphNodes,
      detail: detail || undefined, terms, untraced,
    });
  });
  const ids = new Set(models.map((m) => m.id).filter(Boolean));
  models.forEach((model, i) => {
    const where = `components[${i}]`;
    for (const target of model.talksTo)
      if (!ids.has(target)) warnings.push(`${where}.talksTo: "${target}" is not a component id`);
    model.flowSteps.forEach((link, k) => {
      if (link.flow >= flows.length)
        warnings.push(`${where}.flowSteps[${k}]: flow ${link.flow} is out of range (${flows.length} flows exist)`);
      else if (link.step >= flows[link.flow].steps.length)
        warnings.push(`${where}.flowSteps[${k}]: step ${link.step} is out of range in flow ${link.flow}`);
    });
    model.graphNodes.forEach((nodeId, k) => {
      if (!graphNodeIds.has(nodeId))
        warnings.push(`${where}.graphNodes[${k}]: "${nodeId}" is not a graph node`);
    });
    if (!model.flowSteps.length && !model.graphNodes.length)
      warnings.push(`${where}: link at least one flow step or diagram node where this component appears`);
  });
  return models;
}

function renderComponents(
  models: ComponentModel[],
  t: Copy,
  concepts: Concept[],
  flows: EndToEndFlow[],
  graph: GraphModel | undefined,
): string {
  const text = (value: string) => wrapConcepts(escHtml(value), concepts);
  const byId = new Map(models.map((m) => [m.id, m]));
  const nodeLabel = new Map((graph?.nodes ?? []).map((n) => [n.id, n.label]));
  const cards = models.map((model, i) => {
    const changed = model.change !== "same";
    const tags: string[] = [];
    if (changed)
      tags.push(
        `<span class="nsx-j-tag nsx-j-tag--${model.change}">${escHtml(t.endToEnd.changed)} · ${escHtml(t.groups[model.change] ?? model.change)}</span>`,
      );
    if (model.external)
      tags.push(`<span class="nsx-j-tag nsx-j-tag--external">${escHtml(t.components.external)}</span>`);
    const meta = tags.length ? `<div class="nsx-j-meta">${tags.join("")}</div>` : "";
    const before = model.before
      ? `<p class="nsx-comp-before"><span class="nsx-comp-before-k">${escHtml(t.endToEnd.before)}</span> ${text(model.before)}</p>`
      : "";
    const talks = model.talksTo.length
      ? model.talksTo
          .map((id) => `<a class="nsx-comp-link" href="#nsx-comp-${escAttr(id)}">${escHtml(byId.get(id)?.name || id)}</a>`)
          .join(", ")
      : escHtml(t.components.none);
    const flowLinks = model.flowSteps
      .map(({ flow, step }) => {
        const title = flows[flow]?.title ?? `flow ${flow}`;
        return `<a class="nsx-comp-link" href="#nsx-flow-${flow}-step-${step}">${escHtml(title)} › ${escHtml(t.components.step)} ${step + 1}</a>`;
      })
      .join(" ");
    const nodeLinks = model.graphNodes
      .map((id) => `<a class="nsx-comp-link" href="#sec-graph" data-graph-node="${escAttr(id)}">${escHtml(nodeLabel.get(id) ?? id)}</a>`)
      .join(" ");
    const appears = [flowLinks, nodeLinks].filter(Boolean).join(" ");
    const links = appears
      ? `<p class="nsx-comp-links"><span class="nsx-comp-links-k">${escHtml(t.components.appearsIn)}:</span> ${appears}</p>`
      : "";
    const detailParts: string[] = [];
    if (model.detail)
      detailParts.push(
        `<div class="typography-prose nsx-prose nsx-j-detail-prose">${wrapConcepts(model.detail, concepts)}</div>`,
      );
    if (model.terms.length) {
      const terms = model.terms
        .map((term) => `<div class="nsx-j-term"><dt>${escHtml(term.term)}</dt><dd>${escHtml(term.explain)}</dd></div>`)
        .join("");
      detailParts.push(
        `<p class="nsx-j-terms-head">${escHtml(t.endToEnd.terms)}</p><dl class="nsx-j-terms">${terms}</dl>`,
      );
    }
    const detail = detailParts.length
      ? `<details class="nsx-j-detail nsx-comp-detail"><summary class="nsx-j-detail-summary">${escHtml(t.endToEnd.detail)}</summary><div class="nsx-j-detail-body">${detailParts.join("")}</div></details>`
      : "";
    const untraced = model.untraced.length
      ? `<p class="nsx-comp-untraced"><span class="nsx-comp-untraced-k">${escHtml(t.endToEnd.untraced)}:</span> ${model.untraced.map(text).join("; ")}</p>`
      : "";
    return (
      `<article class="nsx-comp${changed ? ` nsx-comp--${model.change}` : ""}" id="nsx-comp-${escAttr(model.id)}" data-change="${escHtml(model.change)}" data-nsx-field="components[${i}]">` +
      `<div class="nsx-comp-head"><h3 class="nsx-comp-name">${text(model.name)}</h3>${meta}</div>` +
      `<p class="nsx-comp-what"><span class="nsx-comp-what-k">${escHtml(t.components.what)}:</span> ${text(model.what)}</p>` +
      `<dl class="nsx-comp-grid">` +
      `<div class="nsx-comp-field"><dt>${escHtml(t.components.receives)}</dt><dd>${text(model.receives)}</dd></div>` +
      `<div class="nsx-comp-field"><dt>${escHtml(t.components.handsOn)}</dt><dd>${text(model.handsOn)}</dd></div>` +
      `<div class="nsx-comp-field"><dt>${escHtml(t.components.talksTo)}</dt><dd>${talks}</dd></div>` +
      `</dl>${before}${links}${detail}${untraced}</article>`
    );
  }).join("");
  return sectionCard("components", escHtml(t.components.title), `<div class="nsx-components">${cards}</div>`, ' data-nsx-field="components"');
}

function renderCoverage(result: CoverageResult, t: Copy): string {
  const toneFor = (status: string): Color =>
    status === "added" ? "success" : status === "deleted" ? "danger" : status === "modified" ? "warning" : "default";
  const fileHtml = (file: CoverageResult["files"][number]) => {
    const path = file.from
      ? `${escHtml(file.from)} → <code class="font-mono wrap-anywhere">${escHtml(file.path)}</code>`
      : `<code class="font-mono wrap-anywhere">${escHtml(file.path)}</code>`;
    return path;
  };
  const statusChip = (file: CoverageResult["files"][number]) =>
    chipSpan(`tr-chip ${chipClass(toneFor(file.status))}`, t.coverage.statuses[file.status]);
  const mainItems = result.main
    .map((file) => `<li class="nsx-cov-item" data-kind="main" data-status="${escHtml(file.status)}">${statusChip(file)} ${fileHtml(file)}</li>`)
    .join("");
  const excludedItems = result.excluded
    .map((file) => `<li class="nsx-cov-item" data-kind="${escHtml(file.kind)}" data-status="${escHtml(file.status)}">${statusChip(file)} ${fileHtml(file)} — <span class="nsx-cov-reason">${escHtml(t.coverage.reasons[file.kind as keyof typeof t.coverage.reasons])}</span></li>`)
    .join("");
  const hunks = result.main.reduce((sum, file) => sum + file.hunks, 0);
  const parts: string[] = [
    `<p class="text-sm text-muted">${escHtml(t.coverage.summary(result.main.length, hunks, result.excluded.length))}</p>`,
  ];
  if (mainItems)
    parts.push(
      `<h3 class="tr-sub font-semibold">${escHtml(t.coverage.mainTitle)}</h3>` +
      `<ul class="nsx-cov-list flex list-disc flex-col gap-1 ps-5 text-sm">${mainItems}</ul>`,
    );
  if (excludedItems)
    parts.push(
      `<h3 class="tr-sub font-semibold">${escHtml(t.coverage.excludedTitle)}</h3>` +
      `<ul class="nsx-cov-list flex list-disc flex-col gap-1 ps-5 text-sm">${excludedItems}</ul>`,
    );
  parts.push(`<p class="text-xs text-muted">${escHtml(t.coverage.note)}</p>`);
  return sectionCard("coverage", escHtml(t.coverage.title), parts.join(""), "");
}

async function render(ctx: RenderContext): Promise<TemplateResult> {
  const manifest = ctx.manifest as Manifest;
  const { lang, concepts, code, warnings } = ctx;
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
  if (spec?.id === "change" && code.target && show("behavior") && manifest.behavior == null) {
    console.error(
      "behavior: missing — required for a change with a target; add triggered before/after behaviour cases with evidence from the base and current code",
    );
    process.exit(2);
  }
  if (spec && code.target && show("background") && manifest.background == null) {
    console.error(
      "background: missing — required for an explanation with a target; add product, users, area, problem, and plain terms for a reader who knows nothing about the project",
    );
    process.exit(2);
  }
  if (spec && code.target && show("problem") && manifest.problem == null) {
    console.error(
      "problem: missing — required near the top of an explanation with a target; add what was wrong or missing, who saw it, when, and the cause (or say the cause cannot be established)",
    );
    process.exit(2);
  }
  if (spec && code.target && show("fix") && manifest.fix == null) {
    console.error(
      "fix: missing — required right after the problem on an explanation with a target; add what was done and why this way",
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
  const codeChanges = show("codeChanges") ? normalizeCodeChanges(manifest.codeChanges, warnings) : new Map<string, CodeChangeEntry>();
  if (coverage && show("codeChanges")) {
    if (manifest.codeChanges == null && coverage.main.length) {
      console.error(
        "codeChanges: missing — required with coverage; add {path, what, why} for every changed main source file",
      );
      process.exit(2);
    }
    const missing = coverage.main.filter((file) => !codeChangeEntry(codeChanges, file));
    if (missing.length) {
      for (const file of missing)
        console.error(
          `codeChanges: missing ${file.path} — add {path, what, why} so its real diff and hunk explanations show near the top`,
        );
      process.exit(2);
    }
  }
  const behaviorSet = show("behavior")
    ? normalizeBehaviorSet(manifest.behavior, "behavior", code, warnings)
    : { cases: [], untraced: [] };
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
        coverage,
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
  const components = show("components")
    ? normalizeComponents(manifest.components, endToEndFlows, graphModel, warnings)
    : [];
  const componentDetails: { field: string; html: string }[] = [];
  components.forEach((component, i) => {
    if (component.detail) componentDetails.push({ field: `components[${i}].detail`, html: component.detail });
  });
  const stepComponents = new Map<string, { id: string; name: string }[]>();
  components.forEach((component) => {
    component.flowSteps.forEach(({ flow, step }) => {
      const key = `${flow}:${step}`;
      const list = stepComponents.get(key) ?? [];
      if (!list.some((entry) => entry.id === component.id)) list.push({ id: component.id, name: component.name });
      stepComponents.set(key, list);
    });
  });
  if (background) {
    const plainText = (html: string) => stripTags(html.replace(/<span\b[^>]*class=["'][^"']*\bref\b[^"']*["'][^>]*>[\s\S]*?<\/span>/g, ""));
    const plainFields: { where: string; text: string }[] = [
      { where: "background", text: [background.product, background.users, background.area, background.problem].join(" ") },
      ...background.terms.map((term) => ({ where: "background.terms explain", text: term.explain })),
      ...problem ? [
        { where: "problem.what", text: problem.what },
        { where: "problem.who", text: problem.who },
        { where: "problem.when", text: problem.when },
        ...(problem.cause ? [{ where: "problem.cause", text: problem.cause }] : []),
      ] : [],
      ...fix ? [
        { where: "fix.what", text: fix.what },
        { where: "fix.why", text: fix.why },
      ] : [],
      { where: "oneLiner", text: plainText(manifest.oneLiner ?? "") },
      { where: "plainTerms", text: plainText(manifest.plainTerms ?? "") },
      ...behaviorSet.cases.flatMap((c, i) => [
        { where: `behavior.cases[${i}].trigger`, text: c.trigger },
        { where: `behavior.cases[${i}].before`, text: c.before },
        { where: `behavior.cases[${i}].after`, text: c.after },
        ...c.untraced.map((note, k) => ({ where: `behavior.cases[${i}].untraced[${k}]`, text: note })),
      ]),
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
      ...components.flatMap((c, i) => [
        { where: `components[${i}].name`, text: c.name },
        { where: `components[${i}].what`, text: c.what },
        { where: `components[${i}].receives`, text: c.receives },
        { where: `components[${i}].handsOn`, text: c.handsOn },
        { where: `components[${i}].before`, text: c.before },
        ...c.untraced.map((note, k) => ({ where: `components[${i}].untraced[${k}]`, text: note })),
      ]),
    ];
    checkUnexplainedTerms(plainFields, background.terms, warnings);
  }

  // Every file a reference points at: .ref spans in the sections this case shows.
  const fragments = [
    manifest.oneLiner,
    show("plainTerms") ? manifest.plainTerms : "",
    ...endToEndDetails.map((d) => d.html),
    ...componentDetails.map((d) => d.html),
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
  const backgroundSection = show("background") && background ? renderBackground(background, t, concepts) : "";
  const termsSection = show("background") && background ? renderTerms(background, t, concepts) : "";
  const problemSection = show("problem") && problem ? renderProblem(problem, t, concepts) : "";
  const fixSection = show("fix") && fix ? renderFix(fix, t, concepts) : "";
  const codeChangesSection = show("codeChanges") && coverage?.main.length ? renderCodeChanges(codeChanges, coverage, t, concepts, close) : "";
  const evidenceSection = show("evidence") ? renderEvidenceSection(evidenceItems, t) : "";
  const behaviorSection = show("behavior") ? renderBehaviorSection(behaviorSet, t, concepts, Boolean(code.target)) : "";
  const endToEndSection = show("endToEndFlows") && endToEndFlows.length
    ? renderEndToEnd(endToEndFlows, t, concepts, stepComponents, Boolean(code.target))
    : "";
  const componentsSection = show("components") && components.length
    ? renderComponents(components, t, concepts, endToEndFlows, graphModel)
    : "";
  const coverageSection = coverage ? renderCoverage(coverage, t) : "";
  const featureTree = show("featureTree") ? renderTree(manifest.featureTree, t, concepts, code, warnings, close) : "";
  const plain = show("plainTerms") ? wrapConcepts(manifest.plainTerms || "", concepts) : "";
  const creational = lensOn("creational") ? wrapConcepts(manifest.lenses?.creational || "", concepts) : "";
  const structural = lensOn("structural") ? wrapConcepts(manifest.lenses?.structural || "", concepts) : "";
  const behavioral = lensOn("behavioral") ? wrapConcepts(manifest.lenses?.behavioral || "", concepts) : "";
  const testsSection = show("testResults") ? renderTestResults(manifest.testResults, t.tests) : "";
  const editsSection = show("edits") ? renderEdits(manifest.edits, t.edits, warnings) : "";
  const skippedSection = show("skipped") ? renderSkipped(manifest.skipped, t.skipped, warnings) : "";
  const reviewSection = show("review") ? renderReview(manifest.review, t.review, concepts, warnings) : "";

  const nav: { id: string; title: string }[] = [];
  const block = (field: string, heading: string, inner: string) => {
    const id = field.replace(".", "-");
    return sectionCard(id, heading, inner, ` data-nsx-field="${field}"`);
  };
  const prose = (html: string) => `<div class="typography-prose nsx-prose">${html}</div>`;
  const lensEntry = (key: "creational" | "structural" | "behavioral", title: string, text: string): [string, string, string] =>
    [`lenses-${key}`, title, lensOn(key) ? block(`lenses.${key}`, escHtml(title), prose(text)) : ""];
  const backgroundEntry: [string, string, string] = ["background", t.background.title, backgroundSection];
  const termsEntry: [string, string, string] = ["terms", t.background.terms, termsSection];
  const problemEntry: [string, string, string] = ["problem", t.problem.title, problemSection];
  const fixEntry: [string, string, string] = ["fix", t.fix.title, fixSection];
  const codeChangesEntry: [string, string, string] = ["codeChanges", t.codeChanges.title, codeChangesSection];
  const evidenceEntry: [string, string, string] = ["evidence", t.evidence.title, evidenceSection];
  const plainEntry: [string, string, string] =
    ["plainTerms", t.plain, show("plainTerms") ? block("plainTerms", t.plain, prose(plain)) : ""];
  const behaviorEntry: [string, string, string] = ["behavior", t.behavior.title, behaviorSection];
  const endToEndEntry: [string, string, string] = ["endToEndFlows", t.endToEnd.title, endToEndSection];
  const componentsEntry: [string, string, string] = ["components", t.components.title, componentsSection];
  const codeEntries: [string, string, string][] = ([
    ["featureTree", t.features, show("featureTree") ? block("featureTree", t.features, featureTree) : ""],
    ["coverage", t.coverage.title, coverageSection],
    lensEntry("creational", t.lenses.creational, creational),
    lensEntry("structural", t.lenses.structural, structural),
    lensEntry("behavioral", t.lenses.behavioral, behavioral),
    ["graph", t.diagram, show("graph") ? block("graph", t.diagram, `<div class="lens-diagram rounded-2xl"><script class="graph-model" type="application/json">${escJson(graph)}</script></div>`) : ""],
    ["flows", t.flows, flowsSection],
  ] as [string, string, string][]).filter((entry) => Boolean(entry[2]));
  const tailEntries: [string, string, string][] = ([
    ["review", t.review.title, reviewSection],
    ["edits", t.edits, editsSection],
    ["skipped", t.skipped, skippedSection],
    ["plan", t.plan.title, planSection ?? ""],
    ["testResults", t.tests.title, testsSection],
  ] as [string, string, string][]).filter((entry) => Boolean(entry[2]));
  const codeGroup = codeEntries.length
    ? `<div class="nsx-code-readers flex flex-col gap-4 md:gap-6" data-nsx-group="code-readers">
  <h2 class="card__title text-lg font-semibold">${escHtml(t.codeReaders)}</h2>
  ${codeEntries.map(([, , html]) => html).join("\n  ")}
</div>`
    : "";
  for (const [id, title, html] of [backgroundEntry, termsEntry, problemEntry, fixEntry, codeChangesEntry, evidenceEntry, plainEntry, behaviorEntry, endToEndEntry, componentsEntry, ...codeEntries, ...tailEntries])
    if (html) nav.push({ id: `sec-${id}`, title });
  // Written last, from the sections that exist; shown right after the background.
  const howToSection = renderHowToReview(nav, lang, show("testResults") || spec?.id === "change");
  nav.splice((backgroundSection ? 1 : 0) + (termsSection ? 1 : 0), 0, { id: "sec-howToReview", title: howToTitle(lang) });
  const sections = [
    backgroundEntry[2], termsSection, howToSection, problemEntry[2], fixEntry[2], codeChangesEntry[2], evidenceEntry[2], plainEntry[2], behaviorEntry[2], endToEndEntry[2], componentsEntry[2], codeGroup,
    ...tailEntries.map(([, , html]) => html),
  ]
    .filter(Boolean)
    .join("\n  ");

  checkFeaturesOnly("oneLiner", [stripTags(manifest.oneLiner || "")], warnings);
  if (show("featureTree")) checkFeaturesOnly("featureTree", treeTexts(manifest.featureTree), warnings);
  if (show("plainTerms")) {
    checkFeaturesOnly("plainTerms", [stripTags(manifest.plainTerms || "")], warnings);
    if (/class="ref"/.test(manifest.plainTerms || ""))
      warnings.push(
        `plainTerms: .ref spans are technical naming — plain terms stay features-only; move refs to the lenses`,
      );
  }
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
  for (const detail of componentDetails) bareFields.push([detail.field, detail.html]);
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
      backgroundSection || problemSection || fixSection ? BACKGROUND_CSS + PROBLEM_FIX_CSS : "",
      problemSection || fixSection || codeChangesSection || featureTree ? VIEWS_CSS : "",
      codeChangesSection ? CODE_CHANGES_CSS : "",
      evidenceSection ? EVIDENCE_CSS : "",
      endToEndSection || componentsSection ? END_TO_END_CSS + COMPONENT_CSS : "",
      behaviorSection || featureTree || endToEndSection ? BEHAVIOR_CSS : "",
    ].filter(Boolean).join("") || undefined,
    prose: [oneLiner, problemSection, fixSection, codeChangesSection, backgroundSection, termsSection, behaviorSection, endToEndSection, componentsSection, featureTree, plain, creational, structural, behavioral, reviewSection, editsSection],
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
