// Styles for the change tree of the main source files, and for the user and technical view tabs.

export const VIEWS_CSS = `
.nsx-views { display: flex; flex-direction: column; gap: .5rem; min-inline-size: 0; }
.nsx-views .tabs__list-container { align-self: flex-start; max-inline-size: 100%; background: var(--default); }
.nsx-views .tabs__tab { width: auto; min-block-size: 2rem; block-size: auto; }
.nsx-views .tabs__tab[aria-selected="true"] { background: var(--segment); color: var(--segment-foreground); box-shadow: var(--surface-shadow); }
.nsx-views .tabs__tab:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
@media (pointer: coarse) { .nsx-views .tabs__tab { min-block-size: 2.75rem; } }
.nsx-view { display: flex; flex-direction: column; gap: .45rem; min-inline-size: 0; padding: .65rem .75rem; border: 1px solid var(--border); border-radius: .8rem; }
.nsx-view--technical { background: color-mix(in oklab, var(--accent) 5%, var(--surface)); }
.nsx-view-head { margin: 0; font-size: .78rem; font-weight: 700; line-height: 1.3; }
.nsx-view .nsx-pf-grid, .nsx-view .nsx-cc-meta { grid-template-columns: minmax(0, 1fr); }
.nsx-view .nsx-prose { font-size: .86rem; }
@media screen {
  .nsx-views.is-tabbed > .nsx-view:not(.is-active) { display: none; }
  .nsx-views.is-tabbed > .nsx-view > .nsx-view-head { position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
}
@media print { .nsx-views .nsx-tablist { display: none; } }
`;

export const CODE_CHANGES_CSS = `
.nsx-cc { display: flex; flex-direction: column; gap: .75rem; min-inline-size: 0; }
.nsx-cc-tree { display: flex; flex-direction: column; gap: .5rem; margin: 0; padding: 0; list-style: none; min-inline-size: 0; }
.nsx-cc-tree .nsx-cc-tree { margin-block-start: .4rem; margin-inline-start: .3rem; padding-inline-start: .7rem; border-inline-start: 1px solid var(--border); }
.nsx-cc-node { min-inline-size: 0; }
@media (max-width: 40rem) { .nsx-cc-tree .nsx-cc-tree { margin-inline-start: 0; padding-inline-start: .4rem; } }
.nsx-cc-feature { margin: 0; font-size: .9rem; font-weight: 600; line-height: 1.45; overflow-wrap: anywhere; }
.nsx-cc-file { display: flex; flex-direction: column; align-items: stretch; gap: .25rem; inline-size: 100%; min-inline-size: 0; min-block-size: 2.75rem; padding: .6rem .75rem; border: 1px solid var(--border); border-radius: .9rem; background: var(--surface); color: var(--foreground); text-align: start; cursor: pointer; }
.nsx-cc-file:hover { background: var(--surface-hover); }
.nsx-cc-file:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.nsx-cc-headline { display: flex; align-items: center; gap: .4rem; min-inline-size: 0; }
.nsx-cc-headline > .chip { flex: none; }
.nsx-cc-path { display: flex; gap: .35rem; min-inline-size: 0; font-size: .8rem; font-weight: 600; }
.nsx-cc-from { display: flex; gap: .35rem; min-inline-size: 0; color: var(--muted); }
.nsx-cc-summary { font-size: .84rem; font-weight: 400; line-height: 1.45; color: var(--muted); overflow-wrap: anywhere; }
.nsx-cc-meta { margin: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: .35rem .9rem; min-inline-size: 0; }
.nsx-cc-meta-field { display: flex; flex-direction: column; gap: .1rem; min-inline-size: 0; }
.nsx-cc-meta-field dt { font-size: .68rem; font-weight: 600; line-height: 1.3; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
.nsx-cc-meta-field dd { margin: 0; font-size: .86rem; line-height: 1.5; color: var(--foreground); overflow-wrap: anywhere; }
.nsx-cc-hunks { display: flex; flex-direction: column; gap: .75rem; margin: 0; padding: 0; list-style: none; min-inline-size: 0; }
.nsx-cc-hunk { padding: .55rem; border: 1px solid var(--border); border-radius: .75rem; background: var(--surface); }
.nsx-cc-explain-text { margin: 0; font-size: .86rem; line-height: 1.5; color: var(--foreground); overflow-wrap: anywhere; }
@media print {
  .nsx-cc-hunk { break-inside: avoid; }
}
`;
