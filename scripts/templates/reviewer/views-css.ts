// Styles for the user and technical view tabs.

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
.nsx-view .nsx-pf-grid { grid-template-columns: minmax(0, 1fr); }
.nsx-view .nsx-prose { font-size: .86rem; }
@media screen {
  .nsx-views.is-tabbed > .nsx-view:not(.is-active) { display: none; }
  .nsx-views.is-tabbed > .nsx-view > .nsx-view-head { position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
}
@media print { .nsx-views .nsx-tablist { display: none; } }
`;
