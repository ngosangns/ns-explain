// The language switch of a bilingual page. Everything language-dependent in the runtime listens to `ns:lang`.
import { selectPage } from "./pages.ts";

interface LangUi {
  title?: string;
  close?: string;
}

const panels = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>("[data-nsx-panel]")];
const langSwitch = (): HTMLButtonElement | null => document.querySelector<HTMLButtonElement>(".nsx-lang-switch");

export function readUi<T>(): T {
  try {
    return JSON.parse(document.getElementById("nsx-ui")?.textContent ?? "{}") as T;
  } catch {
    return {} as T;
  }
}

const storeKey = (): string => `nsx:${readUi<{ name?: string }>().name ?? location.pathname}:lang`;

/** Show one language. No effect on a page without that language, or when it is already shown. */
export function activate(lang: string | undefined): void {
  const next = panels().find((p) => p.dataset.nsxPanel === lang);
  if (!lang || !next || !next.hidden) return;
  for (const panel of panels()) panel.hidden = panel !== next;
  for (const menu of document.querySelectorAll<HTMLElement>("[data-nsx-only]")) menu.hidden = menu.dataset.nsxOnly !== lang;
  const toggle = langSwitch();
  toggle?.setAttribute("aria-checked", String(toggle.dataset.nsxLangs?.split(" ")[1] === lang));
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

/** Switch from the language switch, and stay on the same page tab. */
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
  const toggle = langSwitch();
  const langs = toggle?.dataset.nsxLangs?.split(" ") ?? [];
  if (!toggle || langs.length < 2) return;
  toggle.addEventListener("click", () => choose(langs[toggle.getAttribute("aria-checked") === "true" ? 0 : 1]));
  toggle.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    choose(langs[event.key === "ArrowRight" ? 1 : 0]);
  });
  try {
    activate(localStorage.getItem(storeKey()) ?? undefined);
  } catch {
    // Storage blocked: the page opens in its own language.
  }
}
