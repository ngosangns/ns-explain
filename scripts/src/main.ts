import { mountChat } from "./chat.ts";
import { mountComments } from "./comments.ts";
import { mountDiagrams } from "./diagram.ts";
import { mountDiffDialogs, mountViewTabs } from "./dialogs.ts";
import { mountLang } from "./lang.ts";
import { mountLightbox } from "./lightbox.ts";
import { mountPage } from "./page.ts";
import { mountPages } from "./pages.ts";
import { mountPaths } from "./paths.ts";
import { mountQuiz } from "./quiz.ts";
import { mountRead } from "./read.ts";
import { mountFolds } from "./reveal.ts";
import { mountTheme } from "./theme.ts";

function boot(): void {
  mountPage();
  mountPages();
  mountDiffDialogs();
  mountViewTabs();
  mountDiagrams();
  const comments = mountComments();
  if (comments) mountChat(comments);
  mountTheme();
  mountLightbox();
  mountRead();
  mountQuiz();
  mountLang();
  // Copyable file paths: scan after the language is applied so button titles match.
  mountPaths();
  // After the stored language: a link in the address wins over it.
  mountFolds();
  document.addEventListener("click", (event) => {
    const target = event.target;
    const evidence = target instanceof Element ? target.closest<HTMLElement>("[data-nsx-open-path]") : null;
    if (evidence) {
      const path = evidence.dataset.nsxOpenPath ?? "";
      const line = Number(evidence.dataset.nsxOpenLine);
      if (path) {
        const base = evidence.dataset.nsxOpenBase === "1";
        document.dispatchEvent(new CustomEvent("ns:open-file", { detail: { path, base, line: Number.isFinite(line) && line > 0 ? line : undefined } }));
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
