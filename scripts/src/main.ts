import { mountComments } from "./comments.ts";
import { mountDiagrams } from "./diagram.ts";
import { mountPage } from "./page.ts";

function boot(): void {
  mountPage();
  mountDiagrams();
  mountComments();
  document.addEventListener("click", (event) => {
    const target = event.target;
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
