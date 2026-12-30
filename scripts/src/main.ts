import { mountComments } from "./comments.ts";
import { mountDiagrams } from "./diagram.ts";
import { mountPage } from "./page.ts";
import { mountFolds } from "./reveal.ts";

function boot(): void {
  mountPage();
  mountDiagrams();
  mountComments();
  mountFolds();
  document.addEventListener("click", (event) => {
    const target = event.target;
    const evidence = target instanceof Element ? target.closest<HTMLElement>("[data-nsx-open-path]") : null;
    if (evidence) {
      const path = evidence.dataset.nsxOpenPath ?? "";
      const line = Number(evidence.dataset.nsxOpenLine);
      if (path) {
        document.dispatchEvent(new CustomEvent("ns:open-file", { detail: { path, line: Number.isFinite(line) && line > 0 ? line : undefined } }));
      }
      return;
    }
    const link = target instanceof Element ? target.closest<HTMLElement>("[data-graph-node]") : null;
    const id = link?.dataset.graphNode;
    if (!link || !id) return;
    document.dispatchEvent(new CustomEvent("ns:hover-el", { detail: { id } }));
    window.setTimeout(() => document.dispatchEvent(new CustomEvent("ns:unhover-el")), 1800);
  });
}

if (document.readyState === "loading")
  document.addEventListener("DOMContentLoaded", boot);
else boot();
