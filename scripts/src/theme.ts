// The dark mode switch in the top bar. The script in the head applies and remembers the choice; this one wires
// the switch and keeps its name in the language on screen. A choice that matches the device is stored as
// "follow the device", so the page keeps following it.
import { readUi } from "./lang.ts";

export function mountTheme(): void {
  const toggle = document.querySelector<HTMLButtonElement>(".nsx-theme");
  if (!toggle) return;
  const device = matchMedia("(prefers-color-scheme: dark)");
  const show = (): void => toggle.setAttribute("aria-checked", String(document.documentElement.dataset.theme === "dark"));
  const choose = (dark: boolean): void => {
    const choice = dark === device.matches ? "system" : dark ? "dark" : "light";
    document.dispatchEvent(new CustomEvent("ns:theme", { detail: choice }));
    show();
  };
  toggle.addEventListener("click", () => choose(toggle.getAttribute("aria-checked") !== "true"));
  toggle.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    choose(event.key === "ArrowRight");
  });
  // The head script hears the device change first, and this reads what it set.
  device.addEventListener("change", show);
  document.addEventListener("ns:lang", (event) => {
    const name = readUi<{ byLang?: Record<string, { theme?: { dark: string } }> }>().byLang?.[(event as CustomEvent<{ lang: string }>).detail.lang]?.theme?.dark;
    if (!name) return;
    toggle.setAttribute("aria-label", name);
    toggle.title = name;
  });
  toggle.hidden = false;
  show();
}
