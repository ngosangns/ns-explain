// Styles for the problem and fix sections near the top of the page.

export const PROBLEM_FIX_CSS = `
.nsx-pf { display: flex; flex-direction: column; gap: .75rem; min-inline-size: 0; }
.nsx-pf-grid { margin: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: .55rem .9rem; min-inline-size: 0; }
@media (min-width: 40rem) {
  .nsx-pf-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
.nsx-pf-field { display: flex; flex-direction: column; gap: .12rem; min-inline-size: 0; }
.nsx-pf-field dt { font-size: .7rem; font-weight: 600; line-height: 1.3; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
.nsx-pf-field dd { margin: 0; font-size: .9rem; line-height: 1.5; color: var(--foreground); overflow-wrap: anywhere; }
.nsx-pf-field--wide { grid-column: 1 / -1; }
.nsx-pf-field--wide dd { border-top: 1px solid var(--border); padding-top: .45rem; }
.nsx-pf-cause-unknown { color: var(--muted); }
@media print {
  .nsx-pf-field { break-inside: avoid; }
}
`;
