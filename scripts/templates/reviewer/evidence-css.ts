// Styles for the evidence section: items tied to the problem, fix, step, or hunk.

export const EVIDENCE_CSS = `
.nsx-ev { display: flex; flex-direction: column; gap: .75rem; min-inline-size: 0; }
.nsx-ev-none { margin: 0; font-size: .9rem; line-height: 1.5; color: var(--muted); }
.nsx-ev-item { display: flex; flex-direction: column; gap: .55rem; min-inline-size: 0; padding: .7rem .8rem .75rem; border: 1px solid var(--border); border-radius: .9rem; background: var(--surface); }
.nsx-ev-head { display: flex; flex-wrap: wrap; align-items: center; gap: .4rem; min-inline-size: 0; }
.nsx-ev-title { margin: 0; font-size: .92rem; font-weight: 600; line-height: 1.4; overflow-wrap: anywhere; }
.nsx-ev-meta { margin: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: .35rem .9rem; min-inline-size: 0; }
@media (min-width: 40rem) {
  .nsx-ev-meta { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
.nsx-ev-field { display: flex; flex-direction: column; gap: .1rem; min-inline-size: 0; }
.nsx-ev-field dt { font-size: .68rem; font-weight: 600; line-height: 1.3; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
.nsx-ev-field dd { margin: 0; font-size: .84rem; line-height: 1.45; color: var(--foreground); overflow-wrap: anywhere; }
.nsx-ev-note { margin: 0; font-size: .78rem; line-height: 1.45; color: var(--muted); overflow-wrap: anywhere; }
.nsx-ev-note--leftout { color: var(--danger); }
.nsx-ev-media { display: block; max-inline-size: 100%; min-inline-size: 0; }
.nsx-ev-media img, .nsx-ev-media video { display: block; max-inline-size: 100%; max-block-size: 32rem; border-radius: .65rem; border: 1px solid var(--border); background: var(--default); }
.nsx-ev-pre { margin: 0; overflow-x: auto; overscroll-behavior-x: contain; white-space: pre-wrap; overflow-wrap: anywhere; min-inline-size: 0; max-inline-size: 100%; max-block-size: 24rem; padding: .55rem .65rem; border-radius: .65rem; background: var(--default); font-family: var(--font-mono, ui-monospace, monospace); font-size: .72rem; line-height: 1.45; color: var(--foreground); }
.nsx-ev-link { font-size: .82rem; line-height: 1.45; overflow-wrap: anywhere; word-break: break-word; }
.nsx-ev-chip-stage { font-size: .7rem; padding: .08rem .45rem; border-radius: 999px; border: 1px solid var(--border); color: var(--muted); }
/* Before reads red, after reads green, like a diff. */
.nsx-ev-chip-stage--before { color: var(--danger); border-color: color-mix(in oklab, var(--danger) 40%, var(--border)); background: color-mix(in oklab, var(--danger) 8%, var(--surface)); }
.nsx-ev-chip-stage--after { color: var(--success); border-color: color-mix(in oklab, var(--success) 40%, var(--border)); background: color-mix(in oklab, var(--success) 8%, var(--surface)); }
@media print {
  .nsx-ev-item { break-inside: avoid; }
}
`;
