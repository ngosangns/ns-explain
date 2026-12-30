// Styles for the change tree of the main source files: feature, file, then each diff beside its explanation.
// The `.nsx-views` rules are shared with the problem and fix sections.

export const VIEWS_CSS = `
.nsx-views { display: grid; grid-template-columns: minmax(0, 1fr); gap: .6rem; min-inline-size: 0; }
@media (min-width: 48rem) {
  .nsx-views { grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; }
}
.nsx-view { display: flex; flex-direction: column; gap: .45rem; min-inline-size: 0; padding: .65rem .75rem; border: 1px solid var(--border); border-radius: .8rem; }
.nsx-view--technical { background: color-mix(in oklab, var(--accent) 5%, var(--surface)); }
.nsx-view-head { margin: 0; font-size: .78rem; font-weight: 700; line-height: 1.3; }
.nsx-view .nsx-pf-grid, .nsx-view .nsx-cc-meta { grid-template-columns: minmax(0, 1fr); }
.nsx-view .nsx-prose { font-size: .86rem; }
`;

export const CODE_CHANGES_CSS = `
.nsx-cc { display: flex; flex-direction: column; gap: .75rem; min-inline-size: 0; }
.nsx-cc-tree { display: flex; flex-direction: column; gap: .5rem; margin: 0; padding: 0; list-style: none; min-inline-size: 0; }
.nsx-cc-tree .nsx-cc-tree { margin-block-start: .4rem; margin-inline-start: .3rem; padding-inline-start: .7rem; border-inline-start: 1px solid var(--border); }
.nsx-cc-node { min-inline-size: 0; }
@media (max-width: 40rem) { .nsx-cc-tree .nsx-cc-tree { margin-inline-start: 0; padding-inline-start: .4rem; } }
.nsx-cc-feature { margin: 0; font-size: .9rem; font-weight: 600; line-height: 1.45; overflow-wrap: anywhere; }
.nsx-cc-file { min-inline-size: 0; border: 1px solid var(--border); border-radius: .9rem; background: var(--surface); }
.nsx-cc-head { display: flex; flex-direction: column; align-items: stretch; gap: .25rem; min-inline-size: 0; min-block-size: 2.75rem; padding: .6rem .75rem; border-radius: .9rem; list-style: none; text-align: start; }
.nsx-cc-head::-webkit-details-marker { display: none; }
.nsx-cc-headline { display: flex; align-items: center; gap: .4rem; min-inline-size: 0; }
.nsx-cc-headline > .chip { flex: none; }
.nsx-cc-headline > .disclosure__indicator { flex: none; margin-inline-start: 0; }
.nsx-cc-file[open] > .nsx-cc-head .disclosure__indicator { rotate: 180deg; }
.nsx-cc-path { display: flex; gap: .35rem; min-inline-size: 0; font-size: .8rem; font-weight: 600; }
.nsx-cc-from { display: flex; gap: .35rem; min-inline-size: 0; color: var(--muted); }
.nsx-cc-summary { font-size: .84rem; font-weight: 400; line-height: 1.45; color: var(--muted); overflow-wrap: anywhere; }
.nsx-cc-body { display: flex; flex-direction: column; gap: .6rem; min-inline-size: 0; padding: 0 .75rem .75rem; }
.nsx-cc-fullpath { margin: 0; font-size: .74rem; color: var(--muted); overflow-wrap: anywhere; }
.nsx-cc-meta { margin: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: .35rem .9rem; min-inline-size: 0; }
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
  .nsx-cc-hunk { break-inside: avoid; }
}
`;
