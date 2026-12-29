// The version of the code that a page explains. Without a `target` a page reads the working
// tree. With one, every file comes from the named commit, so a branch that is not checked out
// is explained with its own files.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";

export type ChangeStatus = "added" | "modified" | "deleted" | "renamed";

export interface ChangedFile {
  path: string;
  /** The earlier path of a moved file. */
  from?: string;
  status?: ChangeStatus;
}

/** The lines that a change adds to and removes from one file. */
export interface LineChange {
  added: string[];
  removed: string[];
}

/** One real unified-diff hunk of the change, kept with its file and line ranges. */
export interface DiffHunk {
  path: string;
  from?: string;
  status: ChangeStatus;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  added: string[];
  removed: string[];
  /** A changed file with no line changes (pure rename, empty file, binary). */
  fileOnly?: boolean;
}

export interface CodeVersion {
  /** Text of the file as the page shows it. A file that the change deletes gives its last text. */
  read(path: string): string | null;
  /** Text before the change, or null when there is no earlier version. */
  readBefore(path: string): string | null;
  /** Null when the manifest names no target. */
  target: Target | null;
}

export type Forge = "github" | "gitlab";
export interface RemoteCommit {
  sha: string;
  onRemote: boolean;
  url?: string;
}
export interface RemoteBranch {
  name: string;
  local: boolean;
  onRemote: boolean;
  url?: string;
}
export interface RemoteRequest {
  kind: "pr" | "mr";
  number: number;
  url?: string;
}
export interface TargetRemote {
  /** Remote name in this repository, when one exists. */
  remote: string | null;
  /** Host after stripping credentials and credentials-like userinfo. */
  host: string | null;
  project: string | null;
  forge: Forge | null;
  webUrl: string | null;
  base: RemoteCommit;
  /** Null when the change ends in the working tree (uncommitted). */
  head: RemoteCommit | null;
  branch: RemoteBranch | null;
  compareUrl: string | null;
  request: RemoteRequest | null;
}

export interface Target {
  /** Full commit id where the change starts, or the empty tree for a first commit. */
  base: string;
  /** Full commit id. Null when the change ends in the working tree. */
  head: string | null;
  /** The name a person uses: a branch or a pull request. */
  ref?: string;
  files: ChangedFile[];
  /** Every real diff hunk, including pure renames and empty added/deleted files. */
  hunks: DiffHunk[];
  lines(path: string): LineChange;
  /** Remote links for what is explained, verified against this repository. */
  remote: TargetRemote;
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

const encodeRef = (ref: string) => ref.split("/").map((part) => encodeURIComponent(part)).join("/");

/** Parse a git remote URL into a web project URL, dropping credentials and SSH transport details. */
export function parseRemoteUrl(raw: string): {
  host: string; project: string; webUrl: string | null; forge: Forge | null;
} | null {
  const value = raw.trim();
  if (!value) return null;
  let hostname = "";
  let port = "";
  let path = "";
  let http = false;
  let httpScheme = "https";
  const url = /^([a-z][a-z0-9+.-]*):\/\/([^/]+)\/(.*)$/i.exec(value);
  if (url) {
    const scheme = url[1].toLowerCase();
    http = scheme === "http" || scheme === "https";
    if (scheme === "http") httpScheme = "http";
    const authority = url[2];
    const at = authority.lastIndexOf("@");
    const bare = at >= 0 ? authority.slice(at + 1) : authority;
    const hp = /^([^:]+)(?::(\d+))?$/.exec(bare);
    if (!hp) return null;
    hostname = hp[1];
    port = hp[2] ?? "";
    path = url[3].replace(/[?#].*$/, "");
  } else {
    // scp-like form: [user[:pass]@]host:path — drop any credentials before the host.
    const at = value.lastIndexOf("@");
    const bare = at >= 0 ? value.slice(at + 1) : value;
    const colon = bare.indexOf(":");
    if (colon <= 0) return null;
    hostname = bare.slice(0, colon);
    path = bare.slice(colon + 1);
  }
  if (!hostname || !path || hostname.startsWith("-")) return null;
  path = path.replace(/^\/+|\/+$/g, "");
  if (path.endsWith(".git")) path = path.slice(0, -4);
  if (!path) return null;
  const lower = hostname.toLowerCase();
  const forge: Forge | null = lower === "github.com" || lower.includes("github")
    ? "github"
    : lower === "gitlab.com" || lower.includes("gitlab")
      ? "gitlab"
      : null;
  const shownHost = http && port ? `${hostname}:${port}` : hostname;
  const encodedPath = path.split("/").map((part) => encodeURIComponent(part)).join("/");
  const webUrl = forge ? `${httpScheme}://${shownHost}/${encodedPath}` : null;
  return { host: shownHost, project: path, webUrl, forge };
}

function remoteNameFor(branch?: string): string | null {
  const remotes = (git(["remote"]) ?? "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (branch && !branch.startsWith("-")) {
    const configured = (git(["config", "--get", `branch.${branch}.remote`]) ?? "").trim();
    if (configured && configured !== "." && remotes.includes(configured)) return configured;
  }
  if (remotes.includes("origin")) return "origin";
  return remotes[0] ?? null;
}

function requestField(raw: Record<string, unknown>, ref?: string): RemoteRequest | null {
  for (const field of ["pr", "mr"] as const) {
    const value = raw[field];
    if (value == null || value === "") continue;
    if (typeof value === "number" && Number.isInteger(value) && value > 0)
      return { kind: field, number: value };
    if (typeof value === "string") {
      const digits = value.trim().replace(/^[#!]/, "");
      if (/^\d+$/.test(digits) && Number(digits) > 0) return { kind: field, number: Number(digits) };
    }
    throw new TargetError(`target.${field} must be a request number`);
  }
  if (ref) {
    const text = ref.trim();
    const pr = /^PR\s*#?\s*(\d+)$/i.exec(text);
    if (pr && Number(pr[1]) > 0) return { kind: "pr", number: Number(pr[1]) };
    const mr = /^MR\s*!?\s*(\d+)$/i.exec(text);
    if (mr && Number(mr[1]) > 0) return { kind: "mr", number: Number(mr[1]) };
    const bareMr = /^!(\d+)$/.exec(text);
    if (bareMr && Number(bareMr[1]) > 0) return { kind: "mr", number: Number(bareMr[1]) };
  }
  return null;
}

function remoteTarget(base: string, head: string | null, branchName: string | undefined, request: RemoteRequest | null): TargetRemote {
  const remote = remoteNameFor(branchName);
  const rawUrl = remote ? (git(["remote", "get-url", remote]) ?? "").trim() : "";
  const parsed = rawUrl ? parseRemoteUrl(rawUrl) : null;
  const forge = parsed?.forge ?? null;
  const webUrl = parsed?.webUrl ?? null;
  const contains = (sha: string) => {
    if (!remote || !/^[0-9a-f]{7,64}$/i.test(sha)) return false;
    const refs = git(["for-each-ref", "--contains", sha, "--format=%(refname)", `refs/remotes/${remote}`]);
    return Boolean(refs && refs.trim());
  };
  const commitUrl = (sha: string, onRemote: boolean): string | undefined => {
    if (!onRemote || !webUrl || !forge) return undefined;
    return forge === "github" ? `${webUrl}/commit/${sha}` : `${webUrl}/-/commit/${sha}`;
  };
  const baseOn = contains(base);
  const headOn = head ? contains(head) : false;
  const baseInfo: RemoteCommit = { sha: base, onRemote: baseOn, ...(commitUrl(base, baseOn) ? { url: commitUrl(base, baseOn) } : {}) };
  const headInfo: RemoteCommit | null = head
    ? { sha: head, onRemote: headOn, ...(commitUrl(head, headOn) ? { url: commitUrl(head, headOn) } : {}) }
    : null;
  let branch: RemoteBranch | null = null;
  if (branchName) {
    const local = git(["show-ref", "--verify", "--quiet", `refs/heads/${branchName}`]) !== null;
    const onRemote = Boolean(remote && git(["show-ref", "--verify", "--quiet", `refs/remotes/${remote}/${branchName}`]) !== null);
    const url = onRemote && webUrl && forge
      ? (forge === "github" ? `${webUrl}/tree/${encodeRef(branchName)}` : `${webUrl}/-/tree/${encodeRef(branchName)}`)
      : undefined;
    branch = { name: branchName, local, onRemote, ...(url ? { url } : {}) };
  }
  const requestInfo: RemoteRequest | null = request
    ? {
      ...request,
      ...(request && webUrl && forge
        ? { url: forge === "github" ? `${webUrl}/pull/${request.number}` : `${webUrl}/-/merge_requests/${request.number}` }
        : {}),
    }
    : null;
  const compareUrl = webUrl && forge && baseOn && head && headOn
    ? (forge === "github" ? `${webUrl}/compare/${base}...${head}` : `${webUrl}/-/compare/${base}...${head}`)
    : null;
  return {
    remote,
    host: parsed?.host ?? null,
    project: parsed?.project ?? null,
    forge,
    webUrl,
    base: baseInfo,
    head: headInfo,
    branch,
    compareUrl,
    request: requestInfo,
  };
}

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
    const status = parts[i++] ?? "";
    const letter = status[0] ?? "M";
    const kind: ChangeStatus = /^[RC]/.test(status) ? "renamed" : letter === "A" ? "added" : letter === "D" ? "deleted" : "modified";
    if (/^[RC]/.test(status)) files.push({ from: here(parts[i++]), path: here(parts[i++]), status: kind });
    else files.push({ path: here(parts[i++]), status: kind });
  }
  if (workingTree) for (const path of untracked()) files.push({ path, status: "added" });
  return files;
}

function gitPath(raw: string): string {
  const value = raw.trim();
  return value.startsWith("\"") && value.endsWith("\"") ? value.slice(1, -1).replace(/\\"/g, "\"") : value;
}

const stripDiffPrefix = (raw: string, prefix: "a/" | "b/") => {
  const path = gitPath(raw);
  return path.startsWith(prefix) ? path.slice(2) : path;
};

interface ParsedFileDiff {
  oldPath?: string;
  newPath?: string;
  from?: string;
  to?: string;
  status?: ChangeStatus;
  oldNull?: boolean;
  newNull?: boolean;
  hunks: Omit<DiffHunk, "path" | "from" | "status">[];
}

/** Parse the real `git diff -U0 -M` hunks, keeping deleted, added, and renamed files. */
export function parseDiffHunks(diff: string, prefix = ""): DiffHunk[] {
  const here = fromHere(prefix);
  const out: DiffHunk[] = [];
  let file: ParsedFileDiff | null = null;
  let hunk: Omit<DiffHunk, "path" | "from" | "status"> | null = null;

  const flush = () => {
    if (!file) return;
    const oldPath = file.oldPath ?? file.from;
    const newPath = file.newPath ?? file.to;
    const renamed = file.status === "renamed" || Boolean(file.from && file.to);
    const status: ChangeStatus = file.status ?? (renamed ? "renamed" : file.oldNull ? "added" : file.newNull ? "deleted" : "modified");
    const chosen = status === "deleted" ? oldPath : newPath ?? oldPath;
    if (chosen) {
      const path = here(slashes(chosen));
      const from = renamed && file.from ? here(slashes(file.from)) : undefined;
      if (file.hunks.length) {
        for (const h of file.hunks) out.push({ ...h, path, ...(from ? { from } : {}), status });
      } else {
        out.push({ path, ...(from ? { from } : {}), status, oldStart: 0, oldLines: 0, newStart: 0, newLines: 0, added: [], removed: [], fileOnly: true });
      }
    }
    file = null;
    hunk = null;
  };

  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) {
      flush();
      file = { hunks: [] };
      const rest = line.slice("diff --git ".length);
      const m = /^a\/(.+?) b\/(.+)$/.exec(rest);
      if (m) {
        file.oldPath = gitPath(m[1]);
        file.newPath = gitPath(m[2]);
      }
      continue;
    }
    if (!file) continue;
    if (line.startsWith("rename from ")) { file.from = gitPath(line.slice("rename from ".length)); file.status = "renamed"; continue; }
    if (line.startsWith("rename to ")) { file.to = gitPath(line.slice("rename to ".length)); file.status = "renamed"; continue; }
    if (line.startsWith("new file mode ")) { file.oldNull = true; file.status = "added"; continue; }
    if (line.startsWith("deleted file mode ")) { file.newNull = true; file.status = "deleted"; continue; }
    if (line.startsWith("--- ")) {
      const raw = line.slice(4).trim();
      if (raw === "/dev/null") file.oldNull = true;
      else file.oldPath = stripDiffPrefix(raw, "a/");
      continue;
    }
    if (line.startsWith("+++ ")) {
      const raw = line.slice(4).trim();
      if (raw === "/dev/null") file.newNull = true;
      else file.newPath = stripDiffPrefix(raw, "b/");
      continue;
    }
    const header = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (header) {
      hunk = {
        oldStart: Number(header[1]),
        oldLines: header[2] === undefined ? 1 : Number(header[2]),
        newStart: Number(header[3]),
        newLines: header[4] === undefined ? 1 : Number(header[4]),
        added: [],
        removed: [],
      };
      file.hunks.push(hunk);
      continue;
    }
    if (!hunk) continue;
    if (line.startsWith("+") && !line.startsWith("+++")) hunk.added.push(line.slice(1));
    else if (line.startsWith("-") && !line.startsWith("---")) hunk.removed.push(line.slice(1));
  }
  flush();
  return out;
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
  const request = requestField(rec as Record<string, unknown>, ref);
  const branchName = request && ref && /^(?:PR\s*#?\s*\d+|MR\s*!?\s*\d+|!\d+)$/i.test(ref.trim()) ? undefined : ref;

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
  const added = new Set(head ? [] : untracked());
  const prefix = (git(["rev-parse", "--show-prefix"]) ?? "").trim();
  const hunks = parseDiffHunks(
    git(["diff", "-U0", "-M", "--no-color", "--no-ext-diff", "--no-textconv", ...range]) ?? "",
    prefix,
  );
  if (!head) {
    for (const path of added) {
      if (hunks.some((h) => slashes(h.path) === slashes(path))) continue;
      const body = onDisk(path) ?? "";
      const lines = body.split(/\r?\n/);
      if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
      hunks.push({
        path,
        status: "added",
        oldStart: 0, oldLines: 0, newStart: 1, newLines: lines.length,
        added: lines, removed: [], ...(lines.length === 0 ? { fileOnly: true } : {}),
      });
    }
  }
  const linesByPath = new Map<string, { added: string[]; removed: string[] }>();
  for (const h of hunks) {
    for (const key of [h.path, h.from].filter((v): v is string => Boolean(v))) {
      const keyNorm = slashes(key);
      const cur = linesByPath.get(keyNorm) ?? { added: [], removed: [] };
      cur.added.push(...h.added);
      cur.removed.push(...h.removed);
      linesByPath.set(keyNorm, cur);
    }
  }
  const lines = (path: string) => linesByPath.get(slashes(path)) ?? { added: [], removed: [] };
  const readBefore = cached((path) => atCommit(base, path));
  const now = head ? (path: string) => atCommit(head, path) : onDisk;
  // Only a file of the change may fall back: any other missing file is a mistake in the manifest.
  const gone = new Set(files.flatMap((f) => (f.from ? [f.path, f.from] : [f.path])));
  const read = cached((path) => now(path) ?? (gone.has(path) ? readBefore(path) : null));
  return {
    read,
    readBefore,
    target: { base, head, ref, files, hunks, lines, remote: remoteTarget(base, head, branchName, request) },
  };
}
