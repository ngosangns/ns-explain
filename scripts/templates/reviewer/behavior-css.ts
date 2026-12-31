// Styles for the before/after behaviour comparison at the whole-change, feature-change,
// and flow-step levels.

export const BEHAVIOR_CSS = `
.nsx-ba-list { display: flex; flex-direction: column; gap: .65rem; min-inline-size: 0; }
.nsx-ba-case { display: flex; flex-direction: column; gap: .45rem; min-inline-size: 0; padding: .65rem .75rem; border: 1px solid var(--border); border-radius: .8rem; background: var(--surface); }
.nsx-ba-head { display: flex; flex-wrap: wrap; align-items: center; gap: .35rem .5rem; min-inline-size: 0; }
.nsx-ba-trigger-k { font-size: .7rem; font-weight: 600; line-height: 1.3; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
.nsx-ba-trigger { font-size: .9rem; line-height: 1.45; font-weight: 600; color: var(--foreground); overflow-wrap: anywhere; }
.nsx-ba-sides { display: grid; grid-template-columns: minmax(0, 1fr); gap: .45rem; min-inline-size: 0; }
@media (min-width: 40rem) {
  .nsx-ba-sides { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
.nsx-ba-side { display: flex; flex-direction: column; gap: .3rem; min-inline-size: 0; padding: .55rem .65rem; border: 1px solid var(--border); border-radius: .7rem; }
.nsx-ba-side--before { background: color-mix(in oklab, var(--danger) 4%, var(--surface)); border-color: color-mix(in oklab, var(--danger) 22%, var(--border)); }
.nsx-ba-side--after { background: color-mix(in oklab, var(--success) 4%, var(--surface)); border-color: color-mix(in oklab, var(--success) 22%, var(--border)); }
.nsx-ba-side--none, .nsx-ba-side--unknown { background: color-mix(in oklab, var(--muted) 4%, var(--surface)); border-color: var(--border); }
.nsx-ba-side-h { display: flex; align-items: center; gap: .35rem; font-size: .72rem; font-weight: 700; line-height: 1.3; text-transform: uppercase; letter-spacing: .04em; }
.nsx-ba-side--before .nsx-ba-side-h { color: var(--danger); }
.nsx-ba-side--after .nsx-ba-side-h { color: var(--success); }
.nsx-ba-side--none .nsx-ba-side-h, .nsx-ba-side--unknown .nsx-ba-side-h { color: var(--muted); }
.nsx-ba-text { margin: 0; font-size: .88rem; line-height: 1.5; color: var(--foreground); overflow-wrap: anywhere; }
.nsx-ba-text--fallback { color: var(--muted); }
/* What changed: the old wording reads struck out in red, the new one in green. */
.nsx-ba-side--before .nsx-ba-text:not(.nsx-ba-text--fallback) { color: var(--danger); text-decoration: line-through; text-decoration-thickness: 1px; }
.nsx-ba-side--after .nsx-ba-text:not(.nsx-ba-text--fallback) { color: var(--success); }
.nsx-ba-evidence { display: flex; flex-direction: column; gap: .25rem; margin: 0; padding: 0; list-style: none; min-inline-size: 0; }
.nsx-ba-evidence-head { margin: .1rem 0 0; font-size: .68rem; font-weight: 600; line-height: 1.3; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
/* Evidence reads like a diff line: minus red for before, plus green for after. */
.nsx-ba-ev { display: flex; flex-wrap: wrap; align-items: baseline; gap: .25rem .4rem; min-inline-size: 0; font-size: .78rem; line-height: 1.4; color: var(--foreground); overflow-wrap: anywhere; }
.nsx-ba-ev-sign { flex: none; font-family: var(--font-mono, ui-monospace, monospace); font-weight: 700; }
.nsx-ba-ev--before .nsx-ba-ev-sign { color: var(--danger); }
.nsx-ba-ev--after .nsx-ba-ev-sign { color: var(--success); }
.nsx-ba-file { font-family: var(--font-mono, ui-monospace, monospace); font-size: .72rem; line-height: 1.3; }
.nsx-ba-quote { font-family: var(--font-mono, ui-monospace, monospace); font-size: .72rem; line-height: 1.4; padding: .15rem .3rem; border-radius: .35rem; background: var(--default); color: var(--foreground); white-space: pre-wrap; overflow-wrap: anywhere; }
.nsx-ba-ev--before .nsx-ba-quote { color: var(--danger); }
.nsx-ba-ev--after .nsx-ba-quote { color: var(--success); }
.nsx-ba-note { color: var(--muted); overflow-wrap: anywhere; }
.nsx-ba-untraced { margin: .1rem 0 0; font-size: .78rem; line-height: 1.45; color: var(--muted); overflow-wrap: anywhere; }
.nsx-ba-untraced-k { font-weight: 600; color: var(--foreground); }
.nsx-ba--mini .nsx-ba-case { padding: .5rem .55rem; }
.nsx-ba--mini .nsx-ba-trigger { font-size: .84rem; }
.nsx-ba--mini .nsx-ba-text { font-size: .82rem; }
.ft-behavior { margin-block-end: .75rem; }
.nsx-j-step .nsx-ba-list { margin-block-start: .4rem; }
@media print {
  .nsx-ba-case { break-inside: avoid; }
}
`;
