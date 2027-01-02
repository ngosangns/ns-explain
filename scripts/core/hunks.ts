// A feature-tree hunk can name its place only, and `render` takes the diff from git:
//   {"path": "a.ts", "line": 12, "explain": "…"}       the changed hunk that holds new line 12
//   {"path": "a.ts", "lines": "1-40", "explain": "…"}  the added lines 1 to 40 of the new file
//   {"path": "a.ts", "oldLines": "7-9", "explain": "…"} the removed lines 7 to 9 of the old file
//   {"path": "a.ts", "explain": "…"}                   the only hunk of a file
// A removed line goes with the part that holds the first new line of its hunk.

import type { DiffHunk, Target } from "./target.ts";

/** One part of one real hunk: which of its added and removed lines a manifest entry shows. */
export interface HunkSlice {
  hunk: DiffHunk;
  added: number[];
  removed: number[];
}

/** Set on an entry that `fillHunks` wrote, so coverage can add the parts of one hunk together. */
export const FILLED = Symbol("nsx-filled-hunk");
export interface Filled { [FILLED]?: HunkSlice[] }

const norm = (path: string) => path.replace(/\\/g, "/").replace(/^\.\//, "");

/** The real hunks of a changed file. A file with no line change (rename, empty, binary) has one stand-in hunk. */
export function fileHunks(target: Target, path: string): DiffHunk[] {
  const file = target.files.find((f) => norm(f.path) === norm(path) || (f.from != null && norm(f.from) === norm(path)));
  if (!file) return [];
  const matched = target.hunks.filter((h) =>
    norm(h.path) === norm(file.path) || (file.from != null && norm(h.path) === norm(file.from)));
  return matched.length ? matched : [{
    path: file.path, from: file.from, status: file.status ?? "modified",
    oldStart: 0, oldLines: 0, newStart: 0, newLines: 0,
    added: [], removed: [], fileOnly: true,
  }];
}

const span = (start: number, count: number) => (count <= 1 ? `${start}` : `${start}-${start + count - 1}`);

/** How to name one hunk in a message: its new lines, or its old lines when it only removes. */
export function hunkPlace(hunk: DiffHunk): string {
  if (hunk.fileOnly) return "no line changes";
  return hunk.newLines > 0 ? span(hunk.newStart, hunk.newLines) : `old ${span(hunk.oldStart, hunk.oldLines)}`;
}

function range(raw: unknown): [number, number] | null {
  const m = /^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(String(raw));
  if (!m) return null;
  const from = Number(m[1]);
  const to = Number(m[2] ?? m[1]);
  return from >= 1 && to >= from ? [from, to] : null;
}

const all = (n: number) => Array.from({ length: n }, (_, i) => i);
const whole = (hunk: DiffHunk): HunkSlice => ({ hunk, added: all(hunk.added.length), removed: all(hunk.removed.length) });
const inside = (start: number, count: number, [from, to]: [number, number]) =>
  all(count).filter((i) => start + i >= from && start + i <= to);

/** The parts of `hunks` that `entry` names, or why it names none. */
export function selectSlices(
  hunks: DiffHunk[], entry: { line?: unknown; lines?: unknown; oldLines?: unknown },
): { slices: HunkSlice[] } | { error: string } {
  const places = `changed places: ${hunks.map(hunkPlace).join(", ")}`;
  if (!hunks.length) return { error: "this file is not in the change — check the path, base, and head" };
  if (entry.lines != null || entry.oldLines != null) {
    const key = entry.lines != null ? "lines" : "oldLines";
    const wanted = range(entry[key]);
    if (!wanted) return { error: `"${key}" must look like "12" or "12-40"` };
    const slices = hunks.flatMap((hunk): HunkSlice[] => {
      if (hunk.fileOnly) return [];
      if (key === "oldLines") {
        const removed = inside(hunk.oldStart, hunk.removed.length, wanted);
        return removed.length ? [{ hunk, added: [], removed }] : [];
      }
      const added = inside(hunk.newStart, hunk.added.length, wanted);
      return added.length ? [{ hunk, added, removed: added.includes(0) ? all(hunk.removed.length) : [] }] : [];
    });
    return slices.length ? { slices } : { error: `"${key}" ${wanted.join("-")} holds no changed line — ${places}` };
  }
  if (entry.line != null && entry.line !== "") {
    const line = Number(entry.line);
    const found = hunks.find((h) => h.newLines > 0 && line >= h.newStart && line < h.newStart + h.newLines) ??
      hunks.find((h) => h.newLines === 0 && !h.fileOnly && (h.newStart === line || h.oldStart === line)) ??
      (hunks.length === 1 && hunks[0].fileOnly ? hunks[0] : undefined);
    return found ? { slices: [whole(found)] } : { error: `line ${String(entry.line)} is in no changed hunk — ${places}` };
  }
  return hunks.length === 1
    ? { slices: [whole(hunks[0])] }
    : { error: `the file has ${hunks.length} changed hunks, so name one with "line", "lines", or "oldLines" — ${places}` };
}

function fileNote(hunk: DiffHunk): string {
  if (hunk.status === "renamed" && hunk.from) return `rename from ${hunk.from}\nrename to ${hunk.path}`;
  if (hunk.status === "added") return `new empty file\n${hunk.path}`;
  if (hunk.status === "deleted") return `deleted empty file\n${hunk.path}`;
  return "no line changes";
}

/** The unified diff of a part, with an `@@` line that carries the real line numbers. */
export function sliceDiff({ hunk, added, removed }: HunkSlice): string {
  if (hunk.fileOnly) return fileNote(hunk);
  const oldStart = removed.length ? hunk.oldStart + removed[0] : hunk.oldStart;
  const newStart = added.length ? hunk.newStart + added[0] : hunk.newStart;
  return [
    `@@ -${oldStart},${removed.length} +${newStart},${added.length} @@`,
    ...removed.map((i) => `-${hunk.removed[i]}`),
    ...added.map((i) => `+${hunk.added[i]}`),
  ].join("\n");
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * A copy of the feature tree where every hunk without `diff` has the real one. `errors` names each entry
 * that points at no changed line; without a target there is no diff to take.
 */
export function fillHunks(raw: unknown, target: Target | null): { tree: unknown; errors: string[] } {
  const errors: string[] = [];
  const fill = (entry: unknown): unknown => {
    if (!isObject(entry) || entry.diff != null || !target) return entry;
    const path = String(entry.path ?? "").trim();
    if (!path) return entry;
    const found = selectSlices(fileHunks(target, path), entry);
    if ("error" in found) {
      errors.push(`featureTree: hunk of ${path}: ${found.error}`);
      return entry;
    }
    const first = found.slices[0];
    const at = first.added.length ? first.hunk.newStart + first.added[0]
      : first.removed.length ? first.hunk.oldStart + first.removed[0] : undefined;
    return {
      ...entry,
      diff: found.slices.map(sliceDiff).join("\n"),
      line: typeof entry.line === "number" ? entry.line : at,
      [FILLED]: found.slices,
    };
  };
  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(walk);
    if (!isObject(value)) return value;
    return Object.fromEntries(Object.entries(value).map(([key, child]) =>
      [key, key === "hunks" && Array.isArray(child) ? child.map(fill) : walk(child)]));
  };
  return { tree: walk(raw), errors };
}
