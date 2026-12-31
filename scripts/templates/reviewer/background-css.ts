// Styles for the few terms to know and the line about the product.

export const BACKGROUND_CSS = `
.nsx-about { margin: 0; font-size: .9rem; line-height: 1.5; color: var(--muted); overflow-wrap: anywhere; }
.nsx-bg-term-list { margin: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: .35rem .9rem; min-inline-size: 0; }
@media (min-width: 40rem) {
  .nsx-bg-term-list { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
.nsx-bg-term { display: flex; flex-direction: column; min-inline-size: 0; }
.nsx-bg-term dt { font-size: .82rem; font-weight: 600; line-height: 1.35; color: var(--foreground); overflow-wrap: anywhere; }
.nsx-bg-term dd { margin: 0; font-size: .82rem; line-height: 1.45; color: var(--muted); overflow-wrap: anywhere; }
@media print {
  .nsx-bg-term { break-inside: avoid; }
}
`;
