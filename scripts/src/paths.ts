// Copyable file paths for the exported page. The template marks every file path
// with `data-nsx-path` (the attribute holds the full path; the visible text may
// be shortened). This module gives each marked path a small copy button and
// makes the path itself clickable/tappable to copy, with a short "copied"
// outline flash on the path and a check icon on the button. Titles follow the
// language tab via `ns:lang`.
import { ICONS } from "../core/icons.ts";
import { readUi } from "./lang.ts";
import { copy } from "../vendor/ui-libs.js";

interface PathUi {
  copy?: string;
  copied?: string;
}

const FLASH_MS = 1600;
const timers = new WeakMap<Element, number>();

const ui = (): Required<PathUi> => {
  const all = readUi<{ path?: PathUi; byLang?: Record<string, { path?: PathUi }> }>();
  const lang = document.documentElement.lang;
  return { copy: "Copy path", copied: "Copied", ...all.path, ...all.byLang?.[lang]?.path };
};

/** True for markers that are themselves interactive (the copy button goes next to them, not inside). */
const inlineMarker = (el: Element): boolean => el.matches("button, a");

function makeButton(): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "nsx-path-copy button button--ghost button--icon-only";
  btn.innerHTML = ICONS.copy;
  return btn;
}

function retitle(btn: HTMLButtonElement, text: string): void {
  btn.title = text;
  btn.setAttribute("aria-label", text);
}

/** Add a copy button to every marked path in `scope` that does not have one yet. Idempotent. */
export function enhancePaths(scope: ParentNode = document): void {
  const t = ui();
  for (const marker of scope.querySelectorAll<HTMLElement>("[data-nsx-path]")) {
    const path = marker.dataset.nsxPath ?? "";
    let btn = inlineMarker(marker)
      ? marker.parentElement?.querySelector<HTMLButtonElement>(`:scope > .nsx-path-copy[data-nsx-path-for="${CSS.escape(path)}"]`)
      : marker.querySelector<HTMLButtonElement>(":scope > .nsx-path-copy");
    if (!btn) {
      btn = makeButton();
      if (inlineMarker(marker)) marker.after(btn);
      else marker.append(btn);
    }
    btn.dataset.nsxPathFor = path;
    btn.innerHTML = ICONS.copy;
    btn.classList.remove("is-copied");
    retitle(btn, t.copy);
    marker.dataset.nsxPathEnhanced = "1";
  }
}

function flash(el: Element): void {
  el.classList.remove("nsx-copied");
  // Force a reflow so a quick second copy restarts the outline animation.
  void (el instanceof HTMLElement ? el.offsetWidth : 0);
  el.classList.add("nsx-copied");
  const old = timers.get(el);
  if (old) window.clearTimeout(old);
  timers.set(el, window.setTimeout(() => el.classList.remove("nsx-copied"), FLASH_MS));
}

async function copyPath(marker: HTMLElement, btn?: HTMLButtonElement | null): Promise<void> {
  const t = ui();
  const ok = await copy(marker.dataset.nsxPath ?? "");
  flash(marker);
  if (!btn) return;
  btn.classList.add("is-copied");
  btn.innerHTML = ICONS.check;
  retitle(btn, ok ? t.copied : t.copy);
  const old = timers.get(btn);
  if (old) window.clearTimeout(old);
  timers.set(btn, window.setTimeout(() => {
    btn.classList.remove("is-copied");
    btn.innerHTML = ICONS.copy;
    retitle(btn, t.copy);
  }, FLASH_MS));
}

/** Bind the delegated click handlers and scan the page once. Safe to call twice. */
export function mountPaths(): void {
  document.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const btnHit = target.closest<HTMLButtonElement>(".nsx-path-copy");
    if (btnHit) {
      const prev = btnHit.previousElementSibling;
      const marker =
        btnHit.closest<HTMLElement>("[data-nsx-path]") ??
        (prev?.matches("[data-nsx-path]") ? (prev as HTMLElement) : null) ??
        document.querySelector<HTMLElement>(`[data-nsx-path="${CSS.escape(btnHit.dataset.nsxPathFor ?? "")}"]`);
      if (marker) void copyPath(marker, btnHit);
      return;
    }
    const marker = target.closest<HTMLElement>("[data-nsx-path]");
    if (marker) {
      // Paths that are buttons or links keep their own action (open the file);
      // the copy happens alongside it instead of replacing it.
      void copyPath(marker, marker.querySelector<HTMLButtonElement>(":scope > .nsx-path-copy"));
    }
  });
  document.addEventListener("ns:lang", () => {
    const t = ui();
    for (const btn of document.querySelectorAll<HTMLButtonElement>(".nsx-path-copy:not(.is-copied)")) retitle(btn, t.copy);
  });
  enhancePaths();
}
