// Concepts: words the user asked about. Render wraps them in prose with a click popover.

import { escAttr } from "./html.ts";

export interface Concept { term?: string; explain?: string }

// A concept span inside the feature button would be a second button. Keep the
// mark so the word still counts, and let the row button take the click.
export function inertTerms(html: string): string {
  return html.replaceAll(
    ` role="button" tabindex="0" aria-expanded="false" aria-controls="ref-popover"`,
    "",
  );
}

// A one-character term wraps ordinary prose noise ("a", "I"). Require two
// code points after normalization.
const MIN_TERM_LENGTH = 2;

const normalizeTerm = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim();
const termKey = (s: string) => normalizeTerm(s).toLowerCase();

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: "\u00a0",
  copy: "©", reg: "®", trade: "™", mdash: "—", ndash: "–", hellip: "…",
  laquo: "«", raquo: "»", times: "×", divide: "÷", deg: "°", euro: "€",
  pound: "£", yen: "¥", cent: "¢", sect: "§", para: "¶", middot: "·",
  bull: "•", larr: "←", rarr: "→", uarr: "↑", darr: "↓", harr: "↔",
};
const ENTITY_RE = /^&(?:#(\d+)|#x([0-9a-f]+)|([a-z][a-z0-9]+));/i;
// Unknown or malformed entities stay one opaque unit so wrapping cannot split them.
const OPAQUE_ENTITY = "\uFFFD";

/** Read one HTML entity at the start of `s`. A valid but unknown entity decodes to a placeholder. */
function entityAt(s: string): { text: string; length: number } | null {
  const m = ENTITY_RE.exec(s);
  if (!m) return null;
  let text: string | undefined;
  if (m[3]) text = NAMED_ENTITIES[m[3].toLowerCase()];
  else {
    const cp = m[1] ? Number.parseInt(m[1], 10) : Number.parseInt(m[2], 16);
    if (Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff) {
      try { text = String.fromCodePoint(cp); } catch { text = undefined; }
    }
  }
  return { text: (text ?? OPAQUE_ENTITY).normalize("NFC"), length: m[0].length };
}

function decodeEntities(s: string): string {
  let out = "";
  for (let i = 0; i < s.length;) {
    if (s[i] === "&") {
      const ent = entityAt(s.slice(i));
      if (ent) {
        out += ent.text === OPAQUE_ENTITY ? "\uFFFD" : ent.text;
        i += ent.length;
        continue;
      }
    }
    const ch = String.fromCodePoint(s.codePointAt(i)!);
    out += ch;
    i += ch.length;
  }
  return out;
}

// Whole word, case-insensitive, including letters and combining marks outside
// ASCII. Longer terms are tried first so "page size" wins over "page".
function conceptPattern(concepts: Concept[]): RegExp | null {
  const terms = [...new Set(
    concepts
      .map((c) => normalizeTerm(c.term ?? ""))
      .filter((term) => [...term].length >= MIN_TERM_LENGTH),
  )].sort((a, b) => [...b].length - [...a].length || a.localeCompare(b));
  if (!terms.length) return null;
  const alts = terms.map((term) => term.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"));
  return new RegExp(
    `(?<![\\p{L}\\p{N}\\p{M}_])(?:${alts.join("|")})(?![\\p{L}\\p{N}\\p{M}_])`,
    "giu",
  );
}

export function normalizeConcepts(raw: unknown, warnings: string[]): Concept[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) {
    warnings.push("concepts: expected a list of {term, explain}");
    return [];
  }
  const seen = new Set<string>();
  const out: Concept[] = [];
  for (const item of raw as Concept[]) {
    const term = normalizeTerm(String(item?.term ?? ""));
    const explain = String(item?.explain ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
    if (!term || !explain) {
      warnings.push(`concepts: "${term || "?"}" needs both term and a plain explanation`);
      continue;
    }
    if ([...term].length < MIN_TERM_LENGTH) {
      warnings.push(`concepts: "${term}" is too short — use at least ${MIN_TERM_LENGTH} characters`);
      continue;
    }
    const key = term.toLowerCase();
    if (seen.has(key)) {
      warnings.push(`concepts: "${term}" is listed twice — the first explanation is kept`);
      continue;
    }
    seen.add(key);
    out.push({ term, explain });
  }
  return out;
}

const VOID_TAGS: Record<string, true> = {
  area: true, base: true, br: true, col: true, embed: true, hr: true, img: true,
  input: true, link: true, meta: true, source: true, track: true, wbr: true,
};

// Text inside these elements is not wrapped: code samples, and interactive
// controls that must not hold a nested role=button span.
const SKIP_TAGS: Record<string, true> = {
  a: true, button: true, code: true, datalist: true, label: true, menuitem: true,
  optgroup: true, option: true, pre: true, script: true, select: true, style: true,
  summary: true, textarea: true,
};
const INTERACTIVE_ROLES: Record<string, true> = {
  button: true, checkbox: true, combobox: true, link: true, listbox: true,
  menuitem: true, option: true, radio: true, searchbox: true, slider: true,
  spinbutton: true, switch: true, tab: true, textbox: true,
};

// Quote-aware. A `>` inside data-desc="Promise<boolean>" stays inside the tag.
export function splitTags(html: string): string[] {
  const parts: string[] = [];
  let i = 0;
  while (i < html.length) {
    if (html.startsWith("<!--", i)) {
      const end = html.indexOf("-->", i + 4);
      const j = end === -1 ? html.length : end + 3;
      parts.push(html.slice(i, j));
      i = j;
      continue;
    }
    if (html[i] === "<" && /^<\/?[a-zA-Z!]/.test(html.slice(i))) {
      let j = i + 1;
      let quote = "";
      while (j < html.length) {
        const ch = html[j];
        if (quote) {
          if (ch === quote) quote = "";
        } else if (ch === "\"" || ch === "'") quote = ch;
        else if (ch === ">") { j++; break; }
        j++;
      }
      parts.push(html.slice(i, j));
      i = j;
      continue;
    }
    const next = html.indexOf("<", i + (html[i] === "<" ? 1 : 0));
    const end = next === -1 ? html.length : next;
    parts.push(html.slice(i, end));
    i = end;
  }
  return parts;
}

function isSkipElement(name: string, tag: string): boolean {
  if (SKIP_TAGS[name]) return true;
  const role = /\brole\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1]?.trim().toLowerCase();
  if (role && INTERACTIVE_ROLES[role]) return true;
  if (name !== "span") return false;
  const cls = /\bclass\s*=\s*["']([^"']*)["']/.exec(tag)?.[1] ?? "";
  const tokens = cls.split(/\s+/);
  return tokens.includes("term") || tokens.includes("ref");
}

interface MatchUnit {
  norm: string;
  rawStart: number;
  rawEnd: number;
}

/**
 * Split a text segment into units the regex can match without touching HTML
 * entities. Entities decode to one unit, whitespace runs collapse to one
 * space, and a base character keeps its combining marks in one unit.
 */
function segmentUnits(raw: string): MatchUnit[] {
  const units: MatchUnit[] = [];
  let i = 0;
  while (i < raw.length) {
    if (raw[i] === "&") {
      const ent = entityAt(raw.slice(i));
      if (ent) {
        units.push({ norm: /^\s$/u.test(ent.text) ? " " : ent.text, rawStart: i, rawEnd: i + ent.length });
        i += ent.length;
        continue;
      }
    }
    const ch = String.fromCodePoint(raw.codePointAt(i)!);
    const width = ch.length;
    if (/\s/u.test(ch)) {
      let j = i + width;
      while (j < raw.length) {
        if (raw[j] === "&") {
          const ent = entityAt(raw.slice(j));
          if (ent && /^\s$/u.test(ent.text)) { j += ent.length; continue; }
        }
        const next = String.fromCodePoint(raw.codePointAt(j)!);
        if (!/\s/u.test(next)) break;
        j += next.length;
      }
      units.push({ norm: " ", rawStart: i, rawEnd: j });
      i = j;
      continue;
    }
    let cluster = ch;
    let j = i + width;
    while (j < raw.length) {
      if (raw[j] === "&") {
        const ent = entityAt(raw.slice(j));
        if (ent && /^\p{M}$/u.test(ent.text)) { cluster += ent.text; j += ent.length; continue; }
        break;
      }
      const next = String.fromCodePoint(raw.codePointAt(j)!);
      if (!/\p{M}/u.test(next)) break;
      cluster += next;
      j += next.length;
    }
    units.push({ norm: cluster.normalize("NFC"), rawStart: i, rawEnd: j });
    i = j;
  }
  return units;
}

function wrapSegment(raw: string, re: RegExp, byTerm: Map<string, string>): string {
  if (!raw) return raw;
  const units = segmentUnits(raw);
  if (!units.length) return raw;
  const norm = units.map((u) => u.norm).join("");
  // Unit index for each UTF-16 offset in `norm`.
  const starts: number[] = [];
  let offset = 0;
  for (const u of units) {
    starts.push(offset);
    offset += u.norm.length;
  }
  const unitAt = (pos: number): number => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= pos) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  let out = "";
  let lastRaw = 0;
  let changed = false;
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(norm))) {
    const term = byTerm.get(termKey(m[0]));
    if (!term) continue;
    const start = unitAt(m.index);
    const end = unitAt(m.index + m[0].length - 1);
    const rawStart = units[start].rawStart;
    const rawEnd = units[end].rawEnd;
    if (rawStart < lastRaw) continue;
    out += raw.slice(lastRaw, rawStart);
    out += `<span class="term" role="button" tabindex="0" aria-expanded="false" aria-controls="ref-popover" data-term="${escAttr(term)}">${raw.slice(rawStart, rawEnd)}</span>`;
    lastRaw = rawEnd;
    changed = true;
  }
  if (!changed) return raw;
  return out + raw.slice(lastRaw);
}

// Wrap concept words in prose. Skip code, pre, interactive controls, and
// existing .ref / .term spans so a component name is not wrapped a second time.
export function wrapConcepts(html: string, concepts: Concept[]): string {
  const re = conceptPattern(concepts);
  if (!re || !html) return html;
  const byTerm = new Map<string, string>();
  for (const c of concepts) {
    const term = normalizeTerm(c.term ?? "");
    if ([...term].length < MIN_TERM_LENGTH) continue;
    const key = term.toLowerCase();
    if (!byTerm.has(key)) byTerm.set(key, term);
  }
  if (!byTerm.size) return html;
  let skip = 0;
  return splitTags(html).map((part) => {
    if (part.startsWith("<") || part.startsWith("<!--")) {
      const named = /^<\s*(\/?)\s*([a-zA-Z][\w:-]*)/.exec(part);
      if (!named) return part;
      const closing = named[1] === "/";
      const name = named[2].toLowerCase();
      const selfClose = /\/>\s*$/.test(part) || !!VOID_TAGS[name];
      if (closing) {
        if (skip > 0) skip--;
      } else if (!selfClose && (skip > 0 || isSkipElement(name, part))) {
        skip++;
      }
      return part;
    }
    if (skip > 0) return part;
    return wrapSegment(part, re, byTerm);
  }).join("");
}

// A term is present when render wrapped it, or a .ref / diagram label is exactly
// that word (those popovers gain the explanation without a second span).
export function conceptIsPresent(term: string, wrapped: string[], labels: string[]): boolean {
  const norm = normalizeTerm(term);
  if (!norm) return false;
  const attr = `data-term="${escAttr(norm)}"`;
  if (wrapped.some((html) => html.includes(attr))) return true;
  const key = norm.toLowerCase();
  return labels.some((label) => termKey(decodeEntities(label.replace(/<[^>]+>/g, ""))) === key);
}
