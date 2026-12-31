// Styles for the changed-files section: the file lists render as folder trees
// (guide lines come from the shared .ftree rules in page.css).

export const COVERAGE_CSS = `
.nsx-cov-tree { margin: .25rem 0 0; }
.nsx-cov-item { align-items: center; gap: .3rem; flex-wrap: wrap; overflow-wrap: anywhere; padding: .15rem 0; }
.nsx-cov-folder { color: var(--foreground); font-weight: 600; padding: .15rem .35rem; }
.nsx-cov-rename { font-family: var(--font-mono, ui-monospace, monospace); font-size: .78rem; color: var(--muted); overflow-wrap: anywhere; }
.nsx-cov-reason { color: var(--muted); }
`;
