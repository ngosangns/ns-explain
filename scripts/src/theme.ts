// The theme switcher in the top bar. The script in the head applies and remembers the choice; this one wires
// the buttons and keeps their names in the language on screen.
import { readUi } from "./lang.ts";

type Names = Record<"label" | "system" | "light" | "dark", string>;

export function mountTheme(): void {
  const group = document.querySelector<HTMLElement>(".nsx-theme");
  if (!group) return;
  const buttons = [...group.querySelectorAll<HTMLButtonElement>("[data-nsx-theme]")];
  const show = (): void => {
    const choice = document.documentElement.dataset.themeChoice;
    for (const button of buttons) {
      const on = button.dataset.nsxTheme === choice;
      button.setAttribute("aria-checked", String(on));
      button.tabIndex = on ? 0 : -1;
      button.classList.toggle("button--secondary", on);
      button.classList.toggle("button--ghost", !on);
    }
  };
  const choose = (button: HTMLButtonElement): void => {
    document.dispatchEvent(new CustomEvent("ns:theme", { detail: button.dataset.nsxTheme }));
    show();
  };
  buttons.forEach((button, i) => {
    button.addEventListener("click", () => choose(button));
    button.addEventListener("keydown", (event) => {
      const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
      if (!step) return;
      event.preventDefault();
      const next = buttons[(i + step + buttons.length) % buttons.length]!;
      next.focus();
      choose(next);
    });
  });
  document.addEventListener("ns:lang", (event) => {
    const names = readUi<{ byLang?: Record<string, { theme?: Names }> }>().byLang?.[(event as CustomEvent<{ lang: string }>).detail.lang]?.theme;
    if (!names) return;
    group.setAttribute("aria-label", names.label);
    for (const button of buttons) {
      const name = names[button.dataset.nsxTheme as "system" | "light" | "dark"];
      button.setAttribute("aria-label", name);
      button.title = name;
    }
  });
  group.hidden = false;
  show();
}
