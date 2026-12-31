// Pure helpers for the unified-diff snippets rendered on the reviewer page.
// Keep this file free of node imports so the browser bundle can include it.

export interface DiffRow {
  /** Row kind: added / deleted line or context (also used for @@ and file headers). */
  kind: "add" | "del" | "ctx";
  /** Old-file line number ("" when unknown or not applicable). */
  old: string;
  /** New-file line number ("" when unknown or not applicable). */
  neu: string;
  /** Raw diff line without the trailing newline. */
  text: string;
}

const HUNK_RE = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/**
 * Split a unified diff into rows carrying old/new line numbers.
 *
 * Line numbers come from the `@@ -a,b +c,d @@` header when present; otherwise
 * both columns are seeded from `startLine` (the hunk's new-file line from the
 * manifest) or 1. File headers (`+++`/`---`) and `@@` rows render as context
 * without numbers.
 */
export function diffRows(diff: string, startLine?: number): DiffRow[] {
  const rows: DiffRow[] = [];
  let oldNo = 0;
  let neuNo = 0;
  let seeded = false;
  const seed = () => {
    if (seeded) return;
    oldNo = startLine ?? 1;
    neuNo = startLine ?? 1;
    seeded = true;
  };
  for (const line of diff.split(/\r?\n/)) {
    if (line.startsWith("@@")) {
      const m = HUNK_RE.exec(line);
      if (m) {
        oldNo = Number(m[1]);
        neuNo = Number(m[2]);
        seeded = true;
      }
      rows.push({ kind: "ctx", old: "", neu: "", text: line });
      continue;
    }
    if (line.startsWith("+++") || line.startsWith("---")) {
      rows.push({ kind: "ctx", old: "", neu: "", text: line });
      continue;
    }
    seed();
    const kind = line.startsWith("+") ? "add" : line.startsWith("-") ? "del" : "ctx";
    const row: DiffRow = { kind, old: "", neu: "", text: line };
    if (kind !== "add") row.old = String(oldNo++);
    if (kind !== "del") row.neu = String(neuNo++);
    rows.push(row);
  }
  // A diff ends with a newline; the split leaves a phantom empty last row.
  if (rows.length && rows[rows.length - 1]?.text === "") rows.pop();
  return rows;
}
