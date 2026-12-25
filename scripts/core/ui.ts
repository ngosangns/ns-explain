// HeroUI class names used by more than one template.

import { escHtml } from "./html.ts";

export type Color = "success" | "warning" | "danger" | "accent" | "default";

export function chipClass(color: Color): string {
  return `chip chip--sm chip--soft chip--${color}`;
}

export function chipSpan(cls: string, text: string): string {
  return `<span class="${cls}"><span class="chip__label">${escHtml(text)}</span></span>`;
}

/** One page section: a HeroUI card with its heading. `title` is HTML, escaped by the caller. */
export function sectionCard(id: string, title: string, inner: string, extra = "", cls = ""): string {
  return `<section id="sec-${id}" class="card card--default scroll-mt-20${cls ? ` ${cls}` : ""}"${extra}>
    <h2 class="card__title text-lg">${title}</h2>
    ${inner}
  </section>`;
}
