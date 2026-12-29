// Styles for the per-file code changes section with real diffs beside explanations.

export const CODE_CHANGES_CSS = `
.nsx-cc { display: flex; flex-direction: column; gap: .75rem; min-inline-size: 0; }
.nsx-cc-file { display: flex; flex-direction: column; gap: .5rem; min-inline-size: 0; padding: .7rem .8rem .75rem; border: 1px solid var(--border); border-radius: .9rem; background: var(--surface); }
.nsx-cc-head { display: flex; flex-wrap: wrap; align-items: center; gap: .4rem; min-inline-size: 0; }
.nsx-cc-path { margin: 0; font-size: .84rem; font-weight: 600; line-height: 1.4; overflow-wrap: anywhere; }
.nsx-cc-meta { margin: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: .35rem .9rem; min-inline-size: 0; }
@media (min-width: 40rem) {
  .nsx-cc-meta { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
.nsx-cc-meta-field { display: flex; flex-direction: column; gap: .1rem; min-inline-size: 0; }
.nsx-cc-meta-field dt { font-size: .68rem; font-weight: 600; line-height: 1.3; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
.nsx-cc-meta-field dd { margin: 0; font-size: .86rem; line-height: 1.5; color: var(--foreground); overflow-wrap: anywhere; }
.nsx-cc-hunks { display: flex; flex-direction: column; gap: .5rem; min-inline-size: 0; }
.nsx-cc-hunk { display: grid; grid-template-columns: minmax(0, 1fr); gap: .45rem; min-inline-size: 0; padding: .55rem; border: 1px solid var(--border); border-radius: .75rem; background: var(--surface); }
@media (min-width: 48rem) {
  .nsx-cc-hunk { grid-template-columns: minmax(0, .9fr) minmax(0, 1.4fr); align-items: start; }
}
.nsx-cc-explain { display: flex; flex-direction: column; gap: .2rem; min-inline-size: 0; }
.nsx-cc-explain-k { font-size: .68rem; font-weight: 600; line-height: 1.3; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
.nsx-cc-explain-text { margin: 0; font-size: .86rem; line-height: 1.5; color: var(--foreground); overflow-wrap: anywhere; }
.nsx-cc-where { margin: 0; font-size: .72rem; line-height: 1.4; color: var(--muted); overflow-wrap: anywhere; }
.nsx-cc-diff { margin: 0; overflow-x: auto; overscroll-behavior-x: contain; white-space: pre; tab-size: 4; min-inline-size: 0; max-inline-size: 100%; padding: .55rem .65rem; border-radius: .65rem; background: var(--default); font-family: var(--font-mono, ui-monospace, monospace); font-size: .72rem; line-height: 1.45; color: var(--foreground); }
.nsx-cc-add { color: var(--success); }
.nsx-cc-del { color: var(--danger); }
.nsx-cc-hunk-line { color: var(--muted); }
@media print {
  .nsx-cc-file { break-inside: avoid; }
}
`;
