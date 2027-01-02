// The two languages of a page. The manifest is written once in `lang`; `translations.<other>` repeats only the
// text, in the same shape, so diffs, paths, lines and ids are never written twice.

/** Keys whose strings are prose a reader sees. A list of strings takes the key of the list. */
const PROSE = new Set([
  "title", "oneLiner", "plainTerms", "product", "users", "area", "problem", "what", "who", "when", "cause", "why",
  "role", "user", "technical", "cost", "readFirst", "ask", "answer", "choices", "explain", "label", "text", "old", "new", "trigger", "before", "after", "untraced",
  "plain", "detail", "receives", "handsOn", "claim", "proof", "scenario", "fix", "evidence", "rule", "scopeNote", "gaps", "check", "expect",
  "notRun", "desc", "behavior", "decides", "note", "beforeMerge", "creational", "structural", "behavioral", "alt",
]);

type Path = (string | number)[];

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const show = (path: Path) => path.map((p, i) => (typeof p === "number" ? `[${p}]` : i ? `.${p}` : p)).join("");

/** `required`: a translation must repeat it. `optional`: it may. `fixed`: it is data and cannot be translated. */
function kindOf(path: Path): "required" | "optional" | "fixed" {
  const keys = path.filter((p): p is string => typeof p === "string");
  const key = keys[keys.length - 1] ?? "";
  const root = keys[0];
  if (root === "edits") return key === "rule" ? "required" : "fixed"; // The old and new words are the subject.
  if (root === "evidence") return key === "title" || key === "alt" ? "required" : key === "source" ? "optional" : "fixed";
  if (root === "graph" && key === "label") return keys.includes("nodes") ? "optional" : "required";
  if (key === "name") return root === "components" ? "required" : "fixed"; // Else a file or a test name.
  if (root === "pseudocode" && key === "code") return "required";
  if (key === "term") return "optional"; // Often the same word in both languages.
  return PROSE.has(key) ? "required" : "fixed";
}

/** Manifest keys that hold no prose at any depth. */
const SKIPPED_ROOTS = new Set([
  "template", "name", "lang", "theme", "extraHead", "target", "case", "files", "plan", "translations",
]);

/**
 * `base` with the strings of `overlay` in place of its own. Lists merge by position. Warns for text that the
 * overlay leaves untranslated, and for overlay entries that match nothing or that are not prose.
 */
export function translate(
  base: Record<string, unknown>, overlay: unknown, lang: string, warnings: string[],
): Record<string, unknown> {
  const where = `translations.${lang}`;
  const missing: string[] = [];
  const need = (value: unknown, path: Path): void => {
    if (typeof value === "string") {
      if (value.trim() && kindOf(path) === "required") missing.push(show(path));
    } else if (Array.isArray(value)) value.forEach((v, i) => need(v, [...path, i]));
    else if (isObject(value)) for (const [k, v] of Object.entries(value)) need(v, [...path, k]);
  };
  const merge = (value: unknown, over: unknown, path: Path): unknown => {
    if (over == null || (isObject(over) && !Object.keys(over).length)) {
      need(value, path);
      return value;
    }
    if (typeof value === "string" && typeof over === "string") {
      if (kindOf(path) !== "fixed") return over;
      if (over !== value) warnings.push(`${where}.${show(path)}: not text that can be translated — left as it is`);
      return value;
    }
    if (Array.isArray(value) && Array.isArray(over)) {
      if (over.length > value.length) warnings.push(`${where}.${show(path)}: has more entries than the manifest`);
      return value.map((v, i) => merge(v, over[i], [...path, i]));
    }
    if (isObject(value) && isObject(over)) {
      for (const key of Object.keys(over))
        if (!(key in value)) warnings.push(`${where}.${show([...path, key])}: the manifest has no such field`);
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, merge(v, over[k], [...path, k])]));
    }
    warnings.push(`${where}.${show(path)}: does not have the shape of the manifest field`);
    need(value, path);
    return value;
  };

  const over = isObject(overlay) ? overlay : {};
  if (overlay != null && !isObject(overlay)) warnings.push(`${where}: expected an object shaped like the manifest`);
  const out = Object.fromEntries(Object.entries(base).map(([key, value]) =>
    [key, SKIPPED_ROOTS.has(key) ? value : merge(value, over[key], [key])]));
  delete out.translations;
  out.lang = lang;
  for (const key of Object.keys(over))
    if (!(key in base)) warnings.push(`${where}.${key}: the manifest has no such field`);
  if (missing.length) {
    const shown = missing.slice(0, 8).join(", ") + (missing.length > 8 ? `, and ${missing.length - 8} more` : "");
    warnings.push(`${where}: ${missing.length} text(s) not translated, shown in the original language: ${shown}`);
  }
  return out;
}

/** Give every id in `html` a prefix, and repoint the references to those ids, so two copies can share a page. */
export function prefixIds(html: string, prefix: string): string {
  const ids = new Set([...html.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]));
  return html.replace(
    /(\s(?:id|popovertarget|aria-controls|aria-labelledby|for)="|\shref="#)([^"]*)"/g,
    (all, attr: string, value: string) => (ids.has(value) ? `${attr}${prefix}${value}"` : all),
  );
}
