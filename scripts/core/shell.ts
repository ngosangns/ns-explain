// The fixed page shell: head, header, file store, popovers, comment layer bundle. A template supplies only
// the sections between the header and the stores.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { escAttr, escHtml, escJson } from "./html.ts";
import { inlineSafe, library, librarySource, packedLibrary, pageStyles } from "./assets.ts";
import { ICONS } from "./icons.ts";
import { prefixIds } from "./i18n.ts";
import type { Concept } from "./concepts.ts";
import { SHARED_COPY } from "./l10n.ts";
import type { Lang } from "./template.ts";

const CORE_DIR = dirname(fileURLToPath(import.meta.url)); // scripts/core/

const BRAND_SVG = readFileSync(join(CORE_DIR, "brand-icon.svg"), "utf8").trim();
const BRAND_FAVICON = `data:image/svg+xml,${encodeURIComponent(
  BRAND_SVG.replace(/\s*\n\s*/g, " ").replace(/>\s+</g, "><"),
)}`;

/** Inline copy of the original ns-explain icon: braces around plain lines. */
function brandIcon(size: number, cls: string): string {
  return BRAND_SVG
    .replace(/width="32" height="32"/, `width="${size}" height="${size}"`)
    .replace(/role="img" aria-label="ns-explain"/, 'aria-hidden="true"')
    .replace("<svg ", `<svg class="${cls}" `);
}

// `theme` used to take a daisyUI theme name. The dark ones stay dark, every other name is light.
const DARK_THEMES = new Set([
  "dark", "abyss", "aqua", "black", "business", "coffee", "dim", "dracula", "forest", "halloween", "luxury",
  "night", "sunset", "synthwave",
]);

/**
 * Sets the colour theme before the body paints, from the reader's stored choice, else the manifest's. The
 * switcher in the top bar (src/theme.ts) sends `ns:theme`; a choice of `system` follows the device.
 */
const themeScript = (fallback: "system" | "light" | "dark") => `
(() => {
  const query = matchMedia("(prefers-color-scheme: dark)");
  const root = document.documentElement;
  let choice = "${fallback}";
  try {
    const stored = localStorage.getItem("nsx:theme");
    if (stored === "system" || stored === "light" || stored === "dark") choice = stored;
  } catch {}
  const apply = () => {
    const dark = choice === "dark" || (choice === "system" && query.matches);
    root.dataset.theme = dark ? "dark" : "light";
    root.dataset.themeChoice = choice;
    root.classList.toggle("dark", dark);
  };
  apply();
  query.addEventListener("change", apply);
  document.addEventListener("ns:theme", (event) => {
    choice = event.detail;
    try { localStorage.setItem("nsx:theme", choice); } catch {}
    apply();
  });
})();
`;

/**
 * The page loads nothing remote, and runs only the scripts that the renderer wrote: each one is named by its
 * hash, so a script or an event handler inside a manifest's HTML does not run and cannot read the review
 * token. A manifest with its own `extraHead` may load its own fonts, styles and images. `connect-src 'self'`
 * lets a page served by ns-explain's own review server talk to that server only.
 */
function contentPolicy(scripts: string[], ownHead: boolean): string {
  const hashes = scripts.map((text) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`).join(" ");
  const remote = ownHead ? " https:" : "";
  return `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src 'self'; script-src ${hashes}; ` +
    `style-src 'unsafe-inline'${remote}; font-src data:${remote}; img-src 'self' data: blob:${remote}; media-src 'self' data: blob:; ` +
    `base-uri 'none'; form-action 'none'">\n`;
}

/** The text between the tags of one `<script>…</script>` that the renderer wrote. */
const scriptText = (tag: string) => tag.slice(tag.indexOf(">") + 1, tag.lastIndexOf("</script>"));

// Same words as diagram.ts LABELS, drawn in the skeleton so the graph box has its
// final height while the libraries are still loading (the canvas fills 26rem).
const DIAGRAM_LEGEND: Record<"vi" | "en", string[]> = {
  vi: ["Thêm", "Sửa", "Xóa", "Giữ nguyên"],
  en: ["Added", "Modified", "Removed", "Unchanged"],
};
const LEGEND_KINDS = ["added", "modified", "removed", "same"];

/** A static canvas + legend placeholder inside each diagram container; mount() swaps it out. */
function withDiagramSkeleton(sections: string, lang: "vi" | "en"): string {
  if (!sections.includes('class="graph-model"')) return sections;
  const chips = LEGEND_KINDS.map((kind, i) =>
    `<span class="chip chip--sm chip--default items-center gap-1.5"><i data-k="${kind}"></i>${DIAGRAM_LEGEND[lang][i]}</span>`,
  ).join("");
  const skeleton = `<div class="cy-skeleton" aria-hidden="true"><div class="cy-canvas"></div><div class="cy-legend flex flex-wrap gap-2 border-t border-border bg-surface px-3 py-2">${chips}</div></div>`;
  return sections.replace(/(<div class="lens-diagram[^"]*">)(<script class="graph-model")/g, `$1${skeleton}$2`);
}

export interface NavItem { id: string; title: string }

const LANG_NAME: Record<Lang, string> = { vi: "Tiếng Việt", en: "English" };

const flag = (body: string) => `<svg class="nsx-flag" viewBox="0 0 30 20" aria-hidden="true">${body}</svg>`;
const FLAG: Record<Lang, string> = {
  vi: flag('<path fill="#da251d" d="M0 0h30v20H0z"/><path fill="#ff0" d="m15 4 1.35 4.15h4.36l-3.53 2.56 1.35 4.14L15 12.29l-3.53 2.56 1.35-4.14-3.53-2.56h4.36z"/>'),
  en: flag('<path fill="#012169" d="M0 0h30v20H0z"/><path stroke="#fff" stroke-width="4" d="m0 0 30 20M30 0 0 20"/><path stroke="#c8102e" stroke-width="1.6" d="m0 0 30 20M30 0 0 20"/><path stroke="#fff" stroke-width="6.6" d="M15 0v20M0 10h30"/><path stroke="#c8102e" stroke-width="4" d="M15 0v20M0 10h30"/>'),
};

/** A switch between two named sides. The side in use is marked, so the state is visible without the thumb. */
function switchButton(cls: string, name: string, checked: boolean, off: string, on: string, extra = ""): string {
  return `<button type="button" role="switch" class="nsx-switch ${cls}" aria-checked="${checked}" aria-label="${escAttr(name)}" title="${escAttr(name)}"${extra}>` +
    `<span class="nsx-switch-off" aria-hidden="true">${off}</span><span class="nsx-switch-track" aria-hidden="true"><span></span></span><span class="nsx-switch-on" aria-hidden="true">${on}</span></button>`;
}

/** Dark mode, on or off. Hidden until the script that makes it work has run. */
function themeSwitch(lang: Lang): string {
  return switchButton("nsx-theme", SHARED_COPY[lang].theme.dark, false, ICONS.sun, ICONS.moon, " hidden");
}

/** The page's own language on the left, the other on the right. Checked means the other one is shown. */
function languageSwitch(panels: Panel[]): string {
  const [first, second] = panels as [Panel, Panel];
  const side = (lang: Lang) => `${FLAG[lang]}${lang.toUpperCase()}`;
  return switchButton("nsx-lang-switch", LANG_NAME[second.lang], false, side(first.lang), side(second.lang), ` data-nsx-langs="${first.lang} ${second.lang}"`);
}

/** One language of the page: its menu, header and sections, already with their own ids. */
interface Panel extends PageInput { prefix: string }

/**
 * The top bar: brand, language tabs on a two-language page, and the page tabs of each language. It stays on
 * screen. The page tabs start hidden: without script every page shows, one under the other.
 */
function topbar(panels: Panel[]): string {
  const bilingual = panels.length > 1;
  const brand = `<div class="nsx-brand flex items-center gap-2 text-lg font-semibold whitespace-nowrap">${brandIcon(24, "nsx-brand-icon size-6 shrink-0")}<span>ns-explain</span></div>`;
  const languages = bilingual ? languageSwitch(panels) : "";
  const pages = panels.map((panel, i) => {
    if (panel.nav.length < 2) return "";
    const only = bilingual ? ` data-nsx-only="${panel.lang}" lang="${panel.lang}"${i ? " hidden" : ""}` : "";
    const buttons = panel.nav.map((item, n) =>
      `<button type="button" role="tab" class="tabs__tab" id="${escAttr(`${panel.prefix}tab-${item.id}`)}" aria-controls="${escAttr(`${panel.prefix}page-${item.id}`)}" aria-selected="${!n}" tabindex="${n ? -1 : 0}">${escHtml(item.title)}</button>`,
    ).join("");
    return `<div class="nsx-pagebar"${only}><div class="tabs__list" role="tablist" data-orientation="horizontal" aria-label="${escAttr(SHARED_COPY[panel.lang].sections)}" hidden>${buttons}</div></div>`;
  }).join("");
  return `<header class="nsx-topbar sticky top-0 z-30 border-b border-border bg-surface">
      <div class="mx-auto flex w-full max-w-4xl flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2 md:px-8">${brand}<div class="flex flex-wrap items-center gap-2">${themeSwitch(panels[0]!.lang)}${languages}</div></div>
      <div class="mx-auto w-full max-w-4xl px-4 md:px-8">${pages}</div>
    </header>`;
}

function pageBody(panel: Panel): string {
  const note = panel.note ? `\n          <p class="text-sm wrap-anywhere text-muted" data-nsx-field="target">${panel.note}</p>` : "";
  return `<header class="nsx-head flex flex-col gap-1">
          <h1 class="text-2xl font-semibold tracking-tight wrap-anywhere md:text-3xl">${escHtml(panel.title)}</h1>
          <p class="text-base wrap-anywhere text-muted" data-nsx-field="oneLiner">${panel.oneLiner}</p>${note}
        </header>
        ${withDiagramSkeleton(panel.sections, panel.lang)}`;
}

export interface PageInput {
  lang: Lang;
  title: string;
  /** Concept-wrapped HTML for the header summary. */
  oneLiner: string;
  /** HTML under the summary: which version of the code the page explains. */
  note?: string;
  /** Every page block after the header. */
  sections: string;
  /** The page tabs, in order. `sections` holds one `page-<id>` block for each. */
  nav: NavItem[];
  concepts: Concept[];
  /** Extra CSS, put in a <style> after the base styles. */
  css?: string;
  /** Merged into the #nsx-ui JSON. name, title and comments always come from the shell; `comments` is merged over the shared strings. */
  ui?: Record<string, unknown>;
}

export interface ShellInput {
  /** Report name, used by the comment layer in the copied report. */
  name: string;
  /** One entry per language. The first one is the manifest's own and opens first. */
  pages: PageInput[];
  /** Repo-relative path -> file body. */
  store: Record<string, string>;
  theme?: string;
  extraHead?: string;
}

// Build src/main.ts (diagram viewer + page runtime) to one IIFE and make it
// safe to drop inside <script>.
export async function clientBundle(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "nsx-"));
  const outfile = join(dir, "viewer.js");
  const built = spawnSync("bun", [
    "build",
    join(CORE_DIR, "..", "src/main.ts"),
    "--format=iife",
    "--target=browser",
    "--minify-whitespace",
    "--minify-syntax",
    `--outfile=${outfile}`,
  ], { encoding: "utf8" });
  if (built.status !== 0) {
    const detail = (built.stderr || built.stdout || "bun build failed").trim();
    throw new Error(`could not build the viewer (bun is required): ${detail}`);
  }
  try {
    const js = await readFile(outfile, "utf8");
    return inlineSafe(js);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** The finished HTML document: shell + sections + stores + bundle. */
export async function renderShell(input: ShellInput): Promise<string> {
  const bilingual = input.pages.length > 1;
  const panels: Panel[] = input.pages.map((page, i) => {
    const prefix = i ? `${page.lang}-` : "";
    return { ...page, prefix, sections: prefix ? prefixIds(page.sections, prefix) : page.sections };
  });
  const [first] = panels;
  const fixedTheme = input.theme && input.theme !== "system" ? input.theme : "";
  const dark = DARK_THEMES.has(fixedTheme);
  const body = bilingual
    ? panels.map((panel, i) =>
      `<div id="nsx-panel-${panel.lang}" lang="${panel.lang}" data-nsx-panel="${panel.lang}" data-nsx-prefix="${panel.prefix}" class="flex flex-col gap-4 md:gap-6"${i ? " hidden" : ""}>
        ${pageBody(panel)}
        </div>`).join("\n        ")
    : pageBody(first);
  const sections = panels.map((panel) => panel.sections).join("");
  // Diagram and highlighting code goes in only when the page has something for it.
  const libs: string[] = [];
  if (sections.includes('class="graph-model"')) {
    libs.push(await packedLibrary("cytoscape.min.js"), await packedLibrary("dagre.min.js"), await packedLibrary("cytoscape-dagre.js"));
  }
  if (Object.keys(input.store).length || sections.includes("language-")) libs.push(await library("highlight.min.js"));
  const concepts = panels.flatMap((panel) => panel.concepts.map((concept) => ({ ...concept, lang: panel.lang })));
  const theme = themeScript(!fixedTheme ? "system" : DARK_THEMES.has(fixedTheme) ? "dark" : "light");
  const bundle = await clientBundle();
  const scripts = [theme, `\n${bundle}\n`];
  for (const lib of libs) {
    // A packed library runs later, as the unpacked text of its file.
    const packed = /data-nsx-lib="([^"]+)"/.exec(lib)?.[1];
    scripts.push(packed ? await librarySource(packed) : scriptText(lib));
  }
  const styles = await pageStyles(
    body + panels.map((panel) => panel.title).join("") + JSON.stringify([input.store, concepts]),
  );
  const css = [...new Set(panels.map((panel) => panel.css).filter(Boolean))].join("\n");
  const uiOf = (panel: Panel) => {
    const shared = SHARED_COPY[panel.lang];
    return {
      viewFile: shared.viewFile,
      sections: shared.sections,
      close: shared.close,
      theme: shared.theme,
      chat: shared.chat,
      lightbox: shared.lightbox,
      path: shared.path,
      noCode: shared.noCode,
      baseVersion: shared.baseVersion,
      ...panel.ui,
      title: panel.title,
      comments: { ...shared.comments, ...(panel.ui?.comments as Record<string, string> | undefined) },
    };
  };
  const map: Record<string, string> = {
    LANG: first.lang,
    TITLE: escHtml(first.title),
    BODY: body,
    BODY_CLASS: bilingual ? " nsx-bilingual" : "",
    TOPBAR: topbar(panels),
    THEME_ATTR: fixedTheme ? ` data-theme="${dark ? "dark" : "light"}"${dark ? ' class="dark"' : ""}` : "",
    THEME_SCRIPT: `<script>${theme}</script>`,
    EXTRA_HEAD: input.extraHead || "",
    CSS: css ? `\n<style>\n${css}\n</style>` : "",
    CSP: contentPolicy(scripts, Boolean(input.extraHead)),
    STYLES: styles,
    CLOSE: escAttr(SHARED_COPY[first.lang].close),
    ICON_X: ICONS.x,
    LIBS: libs.length ? libs.join("\n") + "\n" : "",
    FILE_STORE: escJson(input.store),
    CONCEPTS: escJson(concepts),
    FAVICON: BRAND_FAVICON,
    UI: escJson({
      ...uiOf(first),
      name: input.name,
      ...(bilingual ? { byLang: Object.fromEntries(panels.map((panel) => [panel.lang, uiOf(panel)])) } : {}),
    }),
  };

  // Split the raw shell at the bundle marker first. An embedded file (the renderer's own source, say) can
  // carry the same marker text, so a later search for it could hit the file store instead of this spot.
  // The bundle is joined in last, so a minified `@@` or `$&` inside it is never read as a token or pattern.
  const raw = await readFile(join(CORE_DIR, "shell.html"), "utf8");
  const at = raw.indexOf("@@NSX_BUNDLE@@");
  if (at < 0) throw new Error("shell.html has no @@NSX_BUNDLE@@ marker");
  const fill = (part: string) =>
    part.replace(/@@NSX_([A-Z_]+)@@/g, (_token: string, k: string) => map[k] ?? "");
  return fill(raw.slice(0, at)) + `<script>\n${bundle}\n</script>` + fill(raw.slice(at + "@@NSX_BUNDLE@@".length));
}
