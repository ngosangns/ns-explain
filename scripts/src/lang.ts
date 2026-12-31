// The language tabs of a bilingual page. Everything language-dependent in the runtime listens to `ns:lang`.
import { selectPage } from "./pages.ts";

interface LangUi {
  title?: string;
  close?: string;
}

const panels = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>("[data-nsx-panel]")];
const tabList = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>("[data-nsx-tab]")];

export function readUi<T>(): T {
  try {
    return JSON.parse(document.getElementById("nsx-ui")?.textContent ?? "{}") as T;
  } catch {
    return {} as T;
  }
}

const storeKey = (): string => `nsx:${readUi<{ name?: string }>().name ?? location.pathname}:lang`;

/** Show one language. No effect on a page without that tab, or when it is already shown. */
export function activate(lang: string | undefined): void {
  const next = panels().find((p) => p.dataset.nsxPanel === lang);
  if (!lang || !next || !next.hidden) return;
  for (const panel of panels()) panel.hidden = panel !== next;
  for (const menu of document.querySelectorAll<HTMLElement>("[data-nsx-only]")) menu.hidden = menu.dataset.nsxOnly !== lang;
  for (const tab of tabList()) {
    const on = tab.dataset.nsxTab === lang;
    tab.setAttribute("aria-selected", String(on));
    tab.tabIndex = on ? 0 : -1;
    tab.classList.toggle("button--secondary", on);
    tab.classList.toggle("button--ghost", !on);
  }
  const ui = readUi<{ byLang?: Record<string, LangUi> }>().byLang?.[lang] ?? {};
  document.documentElement.lang = lang;
  if (ui.title) document.title = ui.title;
  if (ui.close) for (const button of document.querySelectorAll(".file-head .close-button")) button.setAttribute("aria-label", ui.close);
  try {
    localStorage.setItem(storeKey(), lang);
  } catch {
    // Storage blocked: the choice lasts until the next load.
  }
  document.dispatchEvent(new CustomEvent("ns:lang", { detail: { lang } }));
}

/** Switch from a language tab, and stay on the same page tab. */
function choose(lang: string | undefined): void {
  const from = panels().find((p) => !p.hidden);
  const open = from?.querySelector<HTMLElement>(".nsx-page.is-active");
  activate(lang);
  const to = panels().find((p) => !p.hidden);
  if (!open || !from || !to || from === to) return;
  const id = open.id.slice((from.dataset.nsxPrefix ?? "").length);
  const same = document.getElementById((to.dataset.nsxPrefix ?? "") + id);
  if (same) selectPage(same);
}

export function mountLang(): void {
  const tabs = tabList();
  if (!tabs.length) return;
  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => choose(tab.dataset.nsxTab));
    tab.addEventListener("keydown", (event) => {
      const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      const to = step ? (i + step + tabs.length) % tabs.length : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : -1;
      if (to < 0) return;
      event.preventDefault();
      tabs[to].focus();
      choose(tabs[to].dataset.nsxTab);
    });
  });
  try {
    activate(localStorage.getItem(storeKey()) ?? undefined);
  } catch {
    // Storage blocked: the page opens in its own language.
  }
}
