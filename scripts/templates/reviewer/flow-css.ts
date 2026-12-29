// Styles for the end-to-end flow section. Kept with the reviewer template so the
// page gets one small <style> block without rebuilding the shared stylesheet.

export const END_TO_END_CSS = `
.nsx-journey { display: flex; flex-direction: column; gap: 1.25rem; min-inline-size: 0; }
.nsx-j-flow { display: flex; flex-direction: column; gap: .65rem; min-inline-size: 0; }
.nsx-j-flow + .nsx-j-flow { border-block-start: 1px solid var(--border); padding-block-start: 1.25rem; }
.nsx-j-title { margin: 0; font-size: .9375rem; font-weight: 600; line-height: 1.4; overflow-wrap: anywhere; }
.nsx-j-steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .35rem; min-inline-size: 0; }
.nsx-j-step { position: relative; display: grid; grid-template-columns: 1.75rem minmax(0, 1fr); column-gap: .75rem; align-items: start; min-inline-size: 0; }
.nsx-j-step::before { content: ""; position: absolute; inset-block-start: 1.75rem; inset-block-end: -.35rem; inset-inline-start: .8125rem; inline-size: 1px; background: var(--border); }
.nsx-j-step:last-child::before { display: none; }
.nsx-j-num { position: relative; z-index: 1; display: inline-flex; align-items: center; justify-content: center; inline-size: 1.75rem; block-size: 1.75rem; margin-block-start: .35rem; border-radius: 9999px; border: 1px solid var(--border); background: var(--surface); color: var(--muted); font-size: .72rem; font-weight: 600; font-variant-numeric: tabular-nums; }
.nsx-j-step--added .nsx-j-num { border-color: var(--success); color: var(--text-color-success, var(--success)); }
.nsx-j-step--modified .nsx-j-num { border-color: var(--warning-text); color: var(--warning-text); }
.nsx-j-step--removed .nsx-j-num { border-color: var(--danger); color: var(--text-color-danger, var(--danger)); }
.nsx-j-body { display: flex; flex-direction: column; gap: .45rem; min-inline-size: 0; padding: .55rem .7rem .6rem; border: 1px solid transparent; border-radius: .85rem; }
.nsx-j-step--added .nsx-j-body { background: color-mix(in oklab, var(--success) 8%, var(--surface)); border-color: color-mix(in oklab, var(--success) 28%, var(--border)); }
.nsx-j-step--modified .nsx-j-body { background: color-mix(in oklab, var(--warning) 10%, var(--surface)); border-color: color-mix(in oklab, var(--warning-text) 28%, var(--border)); }
.nsx-j-step--removed .nsx-j-body { background: color-mix(in oklab, var(--danger) 7%, var(--surface)); border-color: color-mix(in oklab, var(--danger) 28%, var(--border)); }
.nsx-j-meta { display: flex; flex-wrap: wrap; align-items: center; gap: .35rem; }
.nsx-j-tag { display: inline-flex; align-items: center; min-block-size: 1.35rem; padding: 0 .5rem; border-radius: 9999px; border: 1px solid var(--border); background: var(--surface-secondary); color: var(--muted); font-size: .7rem; font-weight: 600; line-height: 1.25; white-space: nowrap; }
.nsx-j-tag--added { border-color: color-mix(in oklab, var(--success) 38%, var(--border)); background: color-mix(in oklab, var(--success) 12%, var(--surface)); color: var(--text-color-success, var(--success)); }
.nsx-j-tag--modified { border-color: color-mix(in oklab, var(--warning-text) 38%, var(--border)); background: color-mix(in oklab, var(--warning) 18%, var(--surface)); color: var(--warning-text); }
.nsx-j-tag--removed { border-color: color-mix(in oklab, var(--danger) 38%, var(--border)); background: color-mix(in oklab, var(--danger) 10%, var(--surface)); color: var(--text-color-danger, var(--danger)); }
.nsx-j-tag--error { border-color: color-mix(in oklab, var(--danger) 38%, var(--border)); background: color-mix(in oklab, var(--danger) 9%, var(--surface)); color: var(--text-color-danger, var(--danger)); }
.nsx-j-tag--wait { border-color: color-mix(in oklab, var(--warning-text) 38%, var(--border)); background: color-mix(in oklab, var(--warning) 16%, var(--surface)); color: var(--warning-text); }
.nsx-j-tag--retry { border-color: color-mix(in oklab, var(--accent) 38%, var(--border)); background: color-mix(in oklab, var(--accent) 9%, var(--surface)); color: var(--accent-text); }
.nsx-j-plain { margin: 0; font-size: .9375rem; line-height: 1.55; color: var(--foreground); overflow-wrap: anywhere; }
.nsx-j-before { margin: 0; font-size: .8375rem; line-height: 1.5; color: var(--muted); overflow-wrap: anywhere; }
.nsx-j-before-k { font-weight: 600; color: var(--foreground); }
.nsx-j-detail { min-inline-size: 0; border: 1px solid var(--border); border-radius: .7rem; background: var(--surface-secondary); color: var(--foreground); }
.nsx-j-detail-summary { list-style: none; display: flex; align-items: center; gap: .45rem; min-block-size: 2.5rem; padding: .45rem .7rem; cursor: pointer; font-size: .8rem; font-weight: 600; color: var(--accent-text); }
.nsx-j-detail-summary::-webkit-details-marker { display: none; }
.nsx-j-detail-summary::before { content: "▸"; flex: none; font-size: .85em; transition: transform .15s ease; }
.nsx-j-detail[open] .nsx-j-detail-summary::before { transform: rotate(90deg); }
.nsx-j-detail-summary:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: .6rem; }
.nsx-j-detail-body { display: flex; flex-direction: column; gap: .65rem; padding: .65rem .7rem .75rem; border-block-start: 1px solid var(--border); min-inline-size: 0; }
.nsx-j-detail-prose { font-size: .875rem; line-height: 1.55; overflow-wrap: anywhere; }
.nsx-j-detail-prose > * + * { margin-block-start: .45rem; }
.nsx-j-detail-prose p { margin: 0; }
.nsx-j-terms-head { margin: 0; font-size: .72rem; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
.nsx-j-terms { margin: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: .4rem; }
.nsx-j-term { display: flex; flex-direction: column; gap: .1rem; min-inline-size: 0; padding: .45rem .55rem; border: 1px solid var(--border); border-radius: .5rem; background: var(--surface); }
.nsx-j-term dt { font-size: .75rem; font-weight: 600; line-height: 1.35; color: var(--foreground); overflow-wrap: anywhere; }
.nsx-j-term dd { margin: 0; font-size: .8rem; line-height: 1.45; color: var(--muted); overflow-wrap: anywhere; }
.nsx-j-untraced { margin: .15rem 0 0; padding: .55rem .7rem; border: 1px dashed var(--border); border-radius: .7rem; font-size: .8375rem; line-height: 1.5; color: var(--muted); overflow-wrap: anywhere; }
.nsx-j-untraced-k { font-weight: 600; color: var(--foreground); }
.nsx-j-untraced ul { margin: .25rem 0 0; padding-inline-start: 1.1rem; list-style: disc; }
.nsx-j-untraced li + li { margin-block-start: .15rem; }
@media (min-width: 40rem) {
  .nsx-j-terms { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (prefers-reduced-motion: reduce) {
  .nsx-j-detail-summary::before { transition: none; }
}
@media print {
  .nsx-j-step { break-inside: avoid; }
  .nsx-j-detail { break-inside: avoid; }
}
`;
