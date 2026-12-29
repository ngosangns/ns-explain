// The version of the code that a page explains. Without a `target` a page reads the working
// tree. With one, every file comes from the named commit, so a branch that is not checked out
// is explained with its own files.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";

export interface ChangedFile {
  path: string;
  /** The earlier path of a moved file. */
  from?: string;
}

/** The lines that a change adds to and removes from one file. */
export interface LineChange {
  added: string[];
  removed: string[];
}

export interface CodeVersion {
  /** Text of the file as the page shows it. A file that the change deletes gives its last text. */
  read(path: string): string | null;
  /** Text before the change, or null when there is no earlier version. */
  readBefore(path: string): string | null;
  /** Null when the manifest names no target. */
  target: Target | null;
}

export interface Target {
  /** Full commit id where the change starts, or the empty tree for a first commit. */
  base: string;
  /** Full commit id. Null when the change ends in the working tree. */
  head: string | null;
  /** The name a person uses: a branch or a pull request. */
  ref?: string;
  files: ChangedFile[];
  lines(path: string): LineChange;
}

/** A target that cannot be used. The page would show the wrong code, so `render` stops. */
export class TargetError extends Error {}

const MAX_OUTPUT = 256 * 1024 * 1024;
/** A commit id, or a parent of one. It names the same commit on every render. */
const FIXED = /^[0-9a-f]{7,64}(?:[~^]\d*)*$/i;

function git(args: string[]): string | null {
  const run = spawnSync("git", args, { encoding: "utf8", maxBuffer: MAX_OUTPUT });
  return run.status === 0 ? run.stdout : null;
}

const slashes = (path: string) => path.replace(/\\/g, "/").replace(/^(?:\.\/)+/, "");
const short = (id: string) => id.slice(0, 10);

function onDisk(path: string): string | null {
  try {
    return readFileSync(resolve(path), "utf8");
  } catch {
    return null;
  }
}

function atCommit(commit: string, path: string): string | null {
  return git(["cat-file", "blob", `${commit}:./${slashes(path)}`]);
}

function cached<T>(load: (path: string) => T): (path: string) => T {
  const seen = new Map<string, T>();
  return (path) => {
    const key = slashes(path);
    const known = seen.get(key);
    if (known !== undefined || seen.has(key)) return known as T;
    const value = load(key);
    seen.set(key, value);
    return value;
  };
}

function commitOf(field: string, name: string): string {
  // A name that starts with "-" would be read as an option.
  const id = name.startsWith("-") ? null : git(["rev-parse", "--verify", "--quiet", `${name}^{commit}`]);
  if (!id) throw new TargetError(`target.${field} "${name}" is not a commit in this repository — fetch it first`);
  return id.trim();
}

function emptyTree(): string {
  const id = git(["hash-object", "-t", "tree", "--stdin"]);
  if (!id) throw new TargetError("target: git cannot read this repository");
  return id.trim();
}

/** Paths in git output start at the repository root. A manifest writes them from the current directory. */
function fromHere(prefix: string): (path: string) => string {
  const up = "../".repeat(prefix.split("/").length - 1);
  return (path) => (path.startsWith(prefix) ? path.slice(prefix.length) : up + path);
}

function changedFiles(range: string[], workingTree: boolean): ChangedFile[] {
  const raw = git(["diff", "--name-status", "-z", "-M", "--no-ext-diff", ...range]);
  if (raw == null) throw new TargetError("target: git cannot compare the two versions");
  const here = fromHere((git(["rev-parse", "--show-prefix"]) ?? "").trim());
  const parts = raw.split("\0");
  const files: ChangedFile[] = [];
  for (let i = 0; i + 1 < parts.length;) {
    const status = parts[i++];
    if (/^[RC]/.test(status)) files.push({ from: here(parts[i++]), path: here(parts[i++]) });
    else files.push({ path: here(parts[i++]) });
  }
  if (workingTree) for (const path of untracked()) files.push({ path });
  return files;
}

/** New files that git does not follow yet. The exports of this skill are not part of a change. */
function untracked(): string[] {
  const raw = git(["ls-files", "--others", "--exclude-standard", "-z"]) ?? "";
  return raw.split("\0").filter((path) => path && !/(?:^|\/)\.ns-explain\//.test(path));
}

/** Added and removed lines in the output of `git diff -U0` for one file. */
export function parseLines(diff: string): LineChange {
  const out: LineChange = { added: [], removed: [] };
  let inHunk = false;
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) inHunk = false;
    else if (line.startsWith("@@")) inHunk = true;
    else if (inHunk && line.startsWith("+")) out.added.push(line.slice(1));
    else if (inHunk && line.startsWith("-")) out.removed.push(line.slice(1));
  }
  return out;
}

export const workingTree: CodeVersion = { read: onDisk, readBefore: () => null, target: null };

/**
 * Read `target` of a manifest: `{base, head, ref}`.
 * - `head` is the commit to explain. Without it the change ends in the working tree.
 * - `base` is where the change starts. Without it the page explains the one commit `head`.
 * - `ref` is the branch or pull request that `head` came from.
 */
export function openVersion(raw: unknown, warnings: string[]): CodeVersion {
  if (raw == null) return workingTree;
  if (typeof raw !== "object" || Array.isArray(raw)) throw new TargetError("target must be an object with base and head");
  const rec = raw as Record<string, unknown>;
  const text = (field: "base" | "head" | "ref"): string | undefined => {
    const value = rec[field];
    if (value == null) return undefined;
    if (typeof value !== "string" || !value.trim()) throw new TargetError(`target.${field} must be text`);
    return value.trim();
  };
  const [baseName, headName, ref] = [text("base"), text("head"), text("ref")];
  if (!baseName && !headName) throw new TargetError("target needs head, or base for uncommitted changes");

  const head = headName ? commitOf("head", headName) : null;
  const tip = head ?? commitOf("head", "HEAD");
  let base: string;
  if (baseName) {
    const named = commitOf("base", baseName);
    base = git(["merge-base", named, tip])?.trim() || named;
  } else {
    base = git(["rev-parse", "--verify", "--quiet", `${tip}^`])?.trim() || emptyTree();
  }

  for (const [field, name, id] of [["head", headName, head], ["base", baseName, base]] as const)
    if (name && id && !FIXED.test(name))
      warnings.push(`target.${field}: "${name}" can move to another commit — write "${id}"${field === "head" ? " and put the name in target.ref" : ""}`);
  if (head && ref && !ref.startsWith("-")) {
    const now = git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`])?.trim();
    if (now && now !== head)
      warnings.push(`target: ${ref} is now at ${short(now)}, but this page explains ${short(head)} — read the new commits, then update target.head`);
  }

  const range = head ? [base, head] : [base];
  const files = changedFiles(range, !head);
  if (!files.length) warnings.push("target: nothing changed between base and head — check the two values");
  const added = new Set(head ? [] : untracked());
  const lines = cached((path) => {
    if (added.has(path)) return { added: (onDisk(path) ?? "").split("\n"), removed: [] };
    return parseLines(git([
      "--literal-pathspecs", "diff", "-U0", "--no-renames", "--no-ext-diff", "--no-textconv", "--no-color",
      ...range, "--", path,
    ]) ?? "");
  });
  const readBefore = cached((path) => atCommit(base, path));
  const now = head ? (path: string) => atCommit(head, path) : onDisk;
  // Only a file of the change may fall back: any other missing file is a mistake in the manifest.
  const gone = new Set(files.flatMap((f) => (f.from ? [f.path, f.from] : [f.path])));
  const read = cached((path) => now(path) ?? (gone.has(path) ? readBefore(path) : null));
  return { read, readBefore, target: { base, head, ref, files, lines } };
}
