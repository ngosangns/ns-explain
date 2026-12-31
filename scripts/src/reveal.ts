// Keeps content behind a toggle (`<details>`) or in the other language tab reachable: in-page links, the
// address bar, saved comments and printing open what they need.
import { openDiffDialog, selectView } from "./dialogs.ts";
import { activate } from "./lang.ts";
import { selectPage } from "./pages.ts";

/** Open the page tab, every toggle, view tab and diff dialog around `el`, and the section's own toggle when `el` is a section. */
export function reveal(el: Element): void {
  activate(el.closest<HTMLElement>("[data-nsx-panel][hidden]")?.dataset.nsxPanel);
  const page = el.closest(".nsx-page");
  if (page) selectPage(page);
  const own = el.matches("section") ? el.querySelector<HTMLDetailsElement>(":scope > details.nsx-fold") : null;
  if (own) own.open = true;
  for (let box = el.closest("details"); box; box = box.parentElement?.closest("details") ?? null) box.open = true;
  for (let view = el.closest(".nsx-view"); view; view = view.parentElement?.closest(".nsx-view") ?? null) selectView(view);
  // Last: a dialog inside a shut toggle is not drawn.
  const dialog = el.closest<HTMLDialogElement>("dialog.ft-changes");
  if (dialog) openDiffDialog(dialog);
}

function targetOf(hash: string): HTMLElement | null {
  const id = hash.slice(1);
  if (!id) return null;
  try {
    return document.getElementById(decodeURIComponent(id));
  } catch {
    return document.getElementById(id);
  }
}

export function mountFolds(): void {
  // Before the browser follows the link, so it scrolls to the right place. `hashchange` alone would miss
  // a second click on the link for the current hash.
  document.addEventListener("click", (event) => {
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href^="#"]') : null;
    const el = link ? targetOf(link.hash) : null;
    if (el) reveal(el);
  }, true);
  const followHash = (): void => {
    const el = targetOf(location.hash);
    if (!el) return;
    reveal(el);
    el.scrollIntoView();
  };
  addEventListener("hashchange", followHash);
  followHash();

  // Paper has no toggles: print everything, then put the page back.
  let shut: HTMLDetailsElement[] = [];
  addEventListener("beforeprint", () => {
    shut = [...document.querySelectorAll<HTMLDetailsElement>("details:not([open])")];
    for (const box of shut) box.open = true;
  });
  addEventListener("afterprint", () => {
    for (const box of shut) box.open = false;
    shut = [];
  });
}
