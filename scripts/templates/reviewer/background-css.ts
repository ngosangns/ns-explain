// Styles for the newcomer background section at the top of the page.

export const BACKGROUND_CSS = `
.nsx-bg { display: flex; flex-direction: column; gap: .75rem; min-inline-size: 0; }
.nsx-bg-grid { margin: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: .55rem .9rem; min-inline-size: 0; }
@media (min-width: 40rem) {
  .nsx-bg-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
.nsx-bg-field { display: flex; flex-direction: column; gap: .12rem; min-inline-size: 0; }
.nsx-bg-field dt { font-size: .7rem; font-weight: 600; line-height: 1.3; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
.nsx-bg-field dd { margin: 0; font-size: .9rem; line-height: 1.5; color: var(--foreground); overflow-wrap: anywhere; }
.nsx-bg-terms { border-top: 1px solid var(--border); padding-top: .6rem; min-inline-size: 0; }
.nsx-bg-terms-head { margin: 0 0 .35rem; font-size: .7rem; font-weight: 600; line-height: 1.3; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
.nsx-bg-term-list { margin: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: .35rem .9rem; min-inline-size: 0; }
@media (min-width: 40rem) {
  .nsx-bg-term-list { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
.nsx-bg-term { display: flex; flex-direction: column; min-inline-size: 0; }
.nsx-bg-term dt { font-size: .82rem; font-weight: 600; line-height: 1.35; color: var(--foreground); overflow-wrap: anywhere; }
.nsx-bg-term dd { margin: 0; font-size: .82rem; line-height: 1.45; color: var(--muted); overflow-wrap: anywhere; }
@media print {
  .nsx-bg-field, .nsx-bg-term { break-inside: avoid; }
}
`;
