// Keeps content behind a toggle (`<details>`) or in the other language tab reachable: in-page links, the
// address bar, saved comments and printing open what they need.
import { activate } from "./lang.ts";

/** Open every toggle around `el`, and the section's own toggle when `el` is a section. */
export function reveal(el: Element): void {
  activate(el.closest<HTMLElement>("[data-nsx-panel][hidden]")?.dataset.nsxPanel);
  const own = el.matches("section") ? el.querySelector<HTMLDetailsElement>(":scope > details.nsx-fold") : null;
  if (own) own.open = true;
  for (let box = el.closest("details"); box; box = box.parentElement?.closest("details") ?? null) box.open = true;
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
