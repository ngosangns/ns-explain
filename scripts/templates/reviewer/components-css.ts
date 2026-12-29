// Styles for the components section. Reuses the end-to-end flow detail box styles.

export const COMPONENT_CSS = `
.nsx-components { display: flex; flex-direction: column; gap: .75rem; min-inline-size: 0; }
.nsx-comp { display: flex; flex-direction: column; gap: .5rem; min-inline-size: 0; padding: .7rem .8rem .75rem; border: 1px solid var(--border); border-radius: .9rem; background: var(--surface); scroll-margin-top: 5rem; }
.nsx-comp--added { background: color-mix(in oklab, var(--success) 7%, var(--surface)); border-color: color-mix(in oklab, var(--success) 28%, var(--border)); }
.nsx-comp--modified { background: color-mix(in oklab, var(--warning) 8%, var(--surface)); border-color: color-mix(in oklab, var(--warning-text) 28%, var(--border)); }
.nsx-comp--removed { background: color-mix(in oklab, var(--danger) 6%, var(--surface)); border-color: color-mix(in oklab, var(--danger) 28%, var(--border)); }
.nsx-comp-head { display: flex; flex-wrap: wrap; align-items: center; gap: .4rem; min-inline-size: 0; }
.nsx-comp-name { margin: 0; font-size: .9375rem; font-weight: 600; line-height: 1.4; overflow-wrap: anywhere; }
.nsx-comp-what { margin: 0; font-size: .9rem; line-height: 1.5; color: var(--foreground); overflow-wrap: anywhere; }
.nsx-comp-what-k { font-weight: 600; color: var(--muted); }
.nsx-comp-grid { margin: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: .4rem .75rem; min-inline-size: 0; }
@media (min-width: 40rem) {
  .nsx-comp-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
.nsx-comp-field { display: flex; flex-direction: column; gap: .1rem; min-inline-size: 0; }
.nsx-comp-field dt { font-size: .7rem; font-weight: 600; line-height: 1.3; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
.nsx-comp-field dd { margin: 0; font-size: .85rem; line-height: 1.45; color: var(--foreground); overflow-wrap: anywhere; }
.nsx-comp-links { display: flex; flex-wrap: wrap; align-items: center; gap: .3rem .55rem; margin: 0; font-size: .8rem; line-height: 1.45; color: var(--muted); overflow-wrap: anywhere; }
.nsx-comp-links-k { font-weight: 600; color: var(--foreground); }
.nsx-comp-link { color: var(--accent-text); text-decoration: underline; text-underline-offset: .15em; }
.nsx-comp-link:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: .25rem; }
.nsx-comp-before { margin: 0; font-size: .8375rem; line-height: 1.5; color: var(--muted); overflow-wrap: anywhere; }
.nsx-comp-before-k { font-weight: 600; color: var(--foreground); }
.nsx-comp-untraced { margin: 0; font-size: .8375rem; line-height: 1.5; color: var(--muted); overflow-wrap: anywhere; }
.nsx-comp-untraced-k { font-weight: 600; color: var(--foreground); }
.nsx-j-tag--external { border-color: color-mix(in oklab, var(--accent) 38%, var(--border)); background: color-mix(in oklab, var(--accent) 8%, var(--surface)); color: var(--accent-text); }
.nsx-j-step-components { display: flex; flex-wrap: wrap; align-items: center; gap: .3rem .5rem; margin: 0; font-size: .78rem; line-height: 1.4; color: var(--muted); overflow-wrap: anywhere; }
.nsx-j-step-components-k { font-weight: 600; color: var(--foreground); }
.nsx-j-step:target { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: .85rem; }
.nsx-cov-list { margin: 0; }
.nsx-cov-item { overflow-wrap: anywhere; }
.nsx-cov-reason { color: var(--muted); }
@media print {
  .nsx-comp { break-inside: avoid; }
}
`;
