// A lightbox for the pictures and videos of a page: a modal box that shows one large, with the others a step
// away. A picture opens it on a click or Enter; a video keeps its own controls and gets an "Enlarge" button.
// Without this script a picture stays a link to the file and a video plays in place.
import { ICONS } from "../core/icons.ts";
import { readUi } from "./lang.ts";

type Names = Record<"open" | "close" | "previous" | "next", string>;

export function mountLightbox(): void {
  const media = [...document.querySelectorAll<HTMLImageElement | HTMLVideoElement>("main img, main video")];
  if (!media.length) return;
  const ui = readUi<{ lightbox?: Names; byLang?: Record<string, { lightbox?: Names }> }>();
  let names: Names = ui.lightbox!;
  const enlarge: HTMLButtonElement[] = [];
  let at = 0;

  const dialog = document.createElement("dialog");
  dialog.className = "nsx-lightbox";
  const stage = document.createElement("div");
  stage.className = "nsx-lightbox-stage";
  const caption = document.createElement("p");
  caption.className = "nsx-lightbox-caption text-sm";
  const press = (cls: string, icon: string, onClick: () => void): HTMLButtonElement => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `button button--secondary button--icon-only ${cls}`;
    b.innerHTML = icon;
    b.addEventListener("click", onClick);
    return b;
  };
  const close = press("nsx-lightbox-close", ICONS.x, () => dialog.close());
  const previous = press("nsx-lightbox-previous", ICONS["chevron-left"], () => show(at - 1));
  const next = press("nsx-lightbox-next", ICONS["chevron-right"], () => show(at + 1));
  dialog.append(stage, caption, previous, next, close);
  document.body.append(dialog);

  /** Only the media of the language on screen. */
  const current = (): (HTMLImageElement | HTMLVideoElement)[] =>
    media.filter((node) => !node.closest("[data-nsx-panel][hidden]"));

  function show(index: number): void {
    const list = current();
    at = (index + list.length) % list.length;
    const source = list[at]!;
    const large = source.cloneNode() as HTMLImageElement | HTMLVideoElement;
    large.removeAttribute("class");
    large.removeAttribute("tabindex");
    large.removeAttribute("role");
    large.removeAttribute("loading");
    if (large instanceof HTMLVideoElement) large.controls = true;
    stage.replaceChildren(large);
    caption.textContent = source instanceof HTMLImageElement ? source.alt : source.closest("article")?.querySelector("h3")?.textContent ?? "";
    previous.hidden = next.hidden = list.length < 2;
  }

  function open(source: HTMLImageElement | HTMLVideoElement): void {
    if (source instanceof HTMLVideoElement) source.pause();
    close.setAttribute("aria-label", names.close);
    previous.setAttribute("aria-label", names.previous);
    next.setAttribute("aria-label", names.next);
    dialog.setAttribute("aria-label", names.open);
    show(current().indexOf(source));
    dialog.showModal();
  }

  dialog.addEventListener("close", () => stage.replaceChildren());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog || event.target === stage) dialog.close();
  });
  dialog.addEventListener("keydown", (event) => {
    if (event.target instanceof HTMLVideoElement) return;
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step || current().length < 2) return;
    event.preventDefault();
    show(at + step);
  });

  for (const node of media) {
    if (node instanceof HTMLImageElement) {
      node.tabIndex = 0;
      node.setAttribute("role", "button");
      node.classList.add("nsx-zoom");
      node.addEventListener("click", (event) => {
        event.preventDefault();
        open(node);
      });
      node.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        open(node);
      });
      // The link around a picture would be a second tab stop for the same thing.
      node.closest("a")?.setAttribute("tabindex", "-1");
    } else {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "nsx-lightbox-open button button--tertiary button--sm self-start";
      button.innerHTML = ICONS["zoom-in"];
      button.append(Object.assign(document.createElement("span"), { textContent: names.open }));
      button.addEventListener("click", () => open(node));
      node.after(button);
      enlarge.push(button);
    }
  }

  document.addEventListener("ns:lang", (event) => {
    names = ui.byLang?.[(event as CustomEvent<{ lang: string }>).detail.lang]?.lightbox ?? names;
    for (const button of enlarge) button.querySelector("span")!.textContent = names.open;
  });
}
