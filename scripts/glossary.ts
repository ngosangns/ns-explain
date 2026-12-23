// Terms the agent must keep untranslated. Two layers, merged:
//   user  ~/.ns-explain/glossary.json   every repo on this machine
//   repo  <repo root>/.ns-explain/glossary.json   the git root, or the nearest
//         parent folder that holds .ns-explain (so the cwd can be a subfolder)
// Each file is {"keep": ["toolbar", "word document"]}. The layers are added together; a
// repeat (any letter case) keeps the spelling of the first file that has it.
import { existsSync, realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

export type GlossaryLayer = "user" | "repo";

export interface GlossarySource {
  layer: GlossaryLayer;
  path: string;
  /** Terms the file lists, before repeats across layers are dropped. */
  count: number;
}

export interface Glossary {
  terms: string[];
  /** Files that exist and were read. */
  sources: GlossarySource[];
  warnings: string[];
  /** Where each layer lives whether or not the file exists, so an empty glossary can say where to create one. */
  paths: Record<GlossaryLayer, string>;
}

const FILE = "glossary.json";

function isMissing(e: unknown): boolean {
  return e instanceof Error && "code" in e && e.code === "ENOENT";
}

const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

function parseTerms(raw: string, path: string, warnings: string[]): string[] {
  let data: unknown;
  try {
    // A byte order mark is common in files saved by Windows editors and breaks JSON.parse.
    data = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch (e) {
    warnings.push(`${path}: not valid JSON (${reason(e)})`);
    return [];
  }
  if (!data || typeof data !== "object" || !("keep" in data) || !Array.isArray(data.keep)) {
    warnings.push(`${path}: expected {"keep": ["term", ...]}`);
    return [];
  }
  const items: unknown[] = data.keep;
  const terms: string[] = [];
  for (const item of items) {
    const term = typeof item === "string"
      ? item.normalize("NFC").trim().replace(/\s+/g, " ")
      : "";
    if (term) terms.push(term);
    else warnings.push(`${path}: "keep" holds an entry that is not a non-empty string`);
  }
  return terms;
}

function canonical(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    try {
      return join(realpathSync(dirname(path)), basename(path));
    } catch {
      return resolve(path);
    }
  }
}

/** Git root of `cwd`, else the nearest folder with `.ns-explain` or `.git`, else `cwd`. */
export function findRepoRoot(cwd: string): string {
  const start = resolve(cwd);
  const git = spawnSync("git", ["-C", start, "rev-parse", "--show-toplevel"], { encoding: "utf8" });
  if (git.status === 0) {
    const top = (git.stdout || "").trim();
    if (top) return resolve(top);
  }
  let dir = start;
  for (;;) {
    if (existsSync(join(dir, ".ns-explain")) || existsSync(join(dir, ".git"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return start;
    dir = parent;
  }
}

export async function loadGlossary(): Promise<Glossary> {
  const cwd = process.cwd();
  const root = findRepoRoot(cwd);
  const paths: Record<GlossaryLayer, string> = {
    user: join(homedir(), ".ns-explain", FILE),
    repo: join(root, ".ns-explain", FILE),
  };
  // Run from the home directory, both layers are one file: read it once. Resolve
  // symlinks first: on macOS cwd can be /private/var/... while HOME is /var/...
  const userPath = canonical(paths.user);
  const repoPath = canonical(paths.repo);
  const same = process.platform === "win32"
    ? userPath.toLowerCase() === repoPath.toLowerCase()
    : userPath === repoPath;
  const layers: GlossaryLayer[] = same ? ["user"] : ["user", "repo"];

  const warnings: string[] = [];
  const sources: GlossarySource[] = [];
  const seen = new Map<string, string>();
  for (const layer of layers) {
    const path = paths[layer];
    let raw: string;
    try {
      raw = await readFile(path, "utf8");
    } catch (e) {
      if (!isMissing(e)) warnings.push(`${path}: cannot read (${reason(e)})`);
      continue;
    }
    const terms = parseTerms(raw, path, warnings);
    sources.push({ layer, path, count: terms.length });
    for (const term of terms) {
      const key = term.toLowerCase();
      if (!seen.has(key)) seen.set(key, term);
    }
  }
  return { terms: [...seen.values()], sources, warnings, paths };
}

/**
 * Warn when a manifest writes a pinned term with different letter case. Whole
 * words only, so an identifier that contains the term is not a match.
 */
export function checkGlossary(manifest: unknown, glossary: Glossary, warnings: string[]): void {
  if (!glossary.terms.length) return;
  const byKey = new Map<string, string>();
  for (const term of glossary.terms) {
    const norm = term.normalize("NFC");
    const key = norm.toLowerCase();
    if (!byKey.has(key)) byKey.set(key, norm);
  }
  const terms = [...byKey.values()].sort((a, b) => b.length - a.length);
  const alts = terms.map((term) => term.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"));
  const re = new RegExp(
    `(?<![\\p{L}\\p{N}\\p{M}_])(?:${alts.join("|")})(?![\\p{L}\\p{N}\\p{M}_])`,
    "giu",
  );
  const warned = new Set<string>();
  const scan = (value: unknown): void => {
    if (typeof value === "string") {
      re.lastIndex = 0;
      for (const m of value.normalize("NFC").matchAll(re)) {
        const found = m[0];
        const canonicalTerm = byKey.get(found.toLowerCase());
        if (!canonicalTerm || found === canonicalTerm) continue;
        const key = `${found}\0${canonicalTerm}`;
        if (warned.has(key)) continue;
        warned.add(key);
        warnings.push(`glossary: "${found}" should be written "${canonicalTerm}" — pinned term`);
      }
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) scan(item);
      return;
    }
    if (value && typeof value === "object") {
      for (const item of Object.values(value)) scan(item);
    }
  };
  scan(manifest);
}

export function formatGlossary(g: Glossary): string {
  if (g.terms.length === 0) {
    return [
      "Glossary: empty. No term is pinned.",
      "To keep terms untranslated, add them to one of these files:",
      `  ${g.paths.repo}    (this repo)`,
      `  ${g.paths.user}    (every repo)`,
      'Format: {"keep": ["term", "multi word term"]}',
      "",
    ].join("\n");
  }
  return [
    "Glossary: keep these terms exactly as written. Never translate them, in the chat reply or in the manifest (titles, prose, labels, notes).",
    ...g.terms.map((t) => `- ${t}`),
    `From: ${g.sources.map((s) => `${s.layer} ${s.path} (${s.count})`).join(", ")}`,
    "",
  ].join("\n");
}
