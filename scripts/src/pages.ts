// The page tabs. Without this script, and on paper, every page shows one under the other.

const pagesOf = (tab: Element): HTMLElement[] =>
  [...(tab.closest('[role="tablist"]')?.querySelectorAll('[role="tab"]') ?? [])]
    .map((other) => document.getElementById(other.getAttribute("aria-controls") ?? ""))
    .filter((page): page is HTMLElement => page != null);

const tabOf = (page: Element): HTMLElement | null =>
  document.querySelector<HTMLElement>(`.nsx-pagebar [aria-controls="${page.id}"]`);

/** Show the page `page`. No effect on a page block without a tab. */
export function selectPage(page: Element): void {
  const tab = tabOf(page);
  if (!tab) return;
  for (const other of pagesOf(tab)) other.classList.toggle("is-active", other === page);
  for (const other of tab.closest('[role="tablist"]')!.querySelectorAll<HTMLElement>('[role="tab"]')) {
    const on = other === tab;
    other.setAttribute("aria-selected", String(on));
    other.dataset.selected = String(on);
    other.tabIndex = on ? 0 : -1;
  }
  // Keep the chosen tab in view in a narrow bar, without moving the page.
  const bar = tab.closest<HTMLElement>(".nsx-pagebar");
  if (bar) {
    const box = bar.getBoundingClientRect();
    const own = tab.getBoundingClientRect();
    if (own.left < box.left) bar.scrollLeft -= box.left - own.left;
    else if (own.right > box.right) bar.scrollLeft += own.right - box.right;
  }
}

export function mountPages(): void {
  for (const bar of document.querySelectorAll<HTMLElement>(".nsx-pagebar")) {
    const list = bar.querySelector<HTMLElement>('[role="tablist"]');
    if (!list) continue;
    const tabs = [...list.querySelectorAll<HTMLElement>('[role="tab"]')];
    const pages = pagesOf(tabs[0]!);
    for (const page of pages) {
      page.setAttribute("role", "tabpanel");
      page.setAttribute("aria-labelledby", tabOf(page)?.id ?? "");
      page.tabIndex = -1;
    }
    pages[0]?.parentElement?.classList.add("is-paged");
    list.hidden = false;
    if (pages[0]) selectPage(pages[0]);
    const show = (tab: HTMLElement): void => {
      const page = document.getElementById(tab.getAttribute("aria-controls") ?? "");
      if (!page) return;
      selectPage(page);
      // A reader far down starts the new page from its top.
      const top = page.getBoundingClientRect().top + scrollY - (document.querySelector(".nsx-topbar")?.getBoundingClientRect().height ?? 0) - 16;
      if (scrollY > top) scrollTo(0, Math.max(0, top));
    };
    tabs.forEach((tab, i) => {
      tab.addEventListener("click", () => show(tab));
      tab.addEventListener("keydown", (event) => {
        const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
        const to = step ? (i + step + tabs.length) % tabs.length : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : -1;
        if (to < 0) return;
        event.preventDefault();
        tabs[to]!.focus();
        show(tabs[to]!);
      });
    });
  }
}
