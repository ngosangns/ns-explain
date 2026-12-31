// The floating diff dialogs of the change trees, and the user / technical view tabs. Both work without this
// script: a dialog is a native popover, and every view shows under its own heading.

const triggerOf = (dialog: HTMLElement): HTMLElement | null =>
  document.querySelector<HTMLElement>(`.nsx-dlg-trigger[popovertarget="${dialog.id}"]`);

export function openDiffDialog(dialog: HTMLDialogElement): void {
  if (dialog.open) return;
  if (dialog.matches(":popover-open")) dialog.hidePopover();
  dialog.showModal();
}

export function mountDiffDialogs(): void {
  for (const dialog of document.querySelectorAll<HTMLDialogElement>("dialog.ft-changes")) {
    const trigger = triggerOf(dialog);
    trigger?.addEventListener("click", (event) => {
      // Modal instead of the popover: focus stays inside, and Escape closes it.
      event.preventDefault();
      openDiffDialog(dialog);
    });
    dialog.querySelector(".nsx-dlg-close")?.addEventListener("click", (event) => {
      event.preventDefault();
      dialog.close();
    });
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
    // Not every browser gives focus to a button it clicks, so the dialog cannot always restore it.
    dialog.addEventListener("close", () => trigger?.focus({ preventScroll: true }));
  }
}

/** Show one view of a tab set. */
export function selectView(panel: Element): void {
  const set = panel.parentElement;
  if (!set?.classList.contains("is-tabbed")) return;
  for (const view of set.querySelectorAll(":scope > .nsx-view")) view.classList.toggle("is-active", view === panel);
  for (const tab of set.querySelectorAll<HTMLElement>(':scope > .nsx-tablist [role="tab"]')) {
    const on = tab.getAttribute("aria-controls") === panel.id;
    tab.setAttribute("aria-selected", String(on));
    tab.dataset.selected = String(on);
    tab.tabIndex = on ? 0 : -1;
  }
}

export function mountViewTabs(): void {
  for (const set of document.querySelectorAll(".nsx-views")) {
    const list = set.querySelector<HTMLElement>(":scope > .nsx-tablist");
    if (!list) continue;
    const tabs = [...list.querySelectorAll<HTMLElement>('[role="tab"]')];
    const show = (tab: HTMLElement): void => {
      const panel = document.getElementById(tab.getAttribute("aria-controls") ?? "");
      if (panel) selectView(panel);
    };
    list.hidden = false;
    set.classList.add("is-tabbed");
    show(tabs[0]!);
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
