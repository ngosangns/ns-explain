// The fixed page shell: head, header, file store, popovers, comment layer bundle. A template supplies only
// the sections between the header and the stores.

import { readFileSync } from "node:fs";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { escAttr, escHtml, escJson } from "./html.ts";
import { inlineSafe, library, packedLibrary, pageStyles } from "./assets.ts";
import { ICONS } from "./icons.ts";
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

const SYSTEM_THEME_SCRIPT = `<script>
  const themeQuery = matchMedia("(prefers-color-scheme: dark)");
  const applySystemTheme = () => {
    const dark = themeQuery.matches;
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.documentElement.classList.toggle("dark", dark);
  };
  applySystemTheme();
  themeQuery.addEventListener("change", applySystemTheme);
</script>`;

// `theme` used to take a daisyUI theme name. The dark ones stay dark, every other name is light.
const DARK_THEMES = new Set([
  "dark", "abyss", "aqua", "black", "business", "coffee", "dim", "dracula", "forest", "halloween", "luxury",
  "night", "sunset", "synthwave",
]);

// The page loads nothing remote. A manifest with its own `extraHead` may load its own fonts, so it has no policy.
// `connect-src 'self'` lets a page served by ns-explain's own loopback review server poll/reply to that same origin;
// standalone copies make no request.
const CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src 'self'; script-src 'unsafe-inline' 'self'; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; base-uri 'none'; form-action 'none'">
`;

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

// The `side` layout of the shared AppShell: a section menu beside the page from 768px, a Sections button above it below that.
function navigation(items: NavItem[], label: string): { sidebar: string; phonebar: string } {
  const links = (extra: string) => items.map((i) =>
    `<a class="button button--ghost button--full-width justify-start h-auto min-h-9 py-1.5 text-start whitespace-normal ${extra}" href="#${escAttr(i.id)}">${escHtml(i.title)}</a>`,
  ).join("");
  const brand = `<div class="nsx-brand flex items-center gap-2 text-lg font-semibold whitespace-nowrap">${brandIcon(24, "nsx-brand-icon size-6 shrink-0")}<span>ns-explain</span></div>`;
  const sidebar = `<aside class="nsx-shell-nav sticky top-0 flex h-dvh w-60 shrink-0 flex-col gap-1 overflow-y-auto px-3 max-md:hidden">
    <div class="px-3 py-5">${brand}</div>
    <nav class="flex flex-col gap-1 pb-4" aria-label="${escAttr(label)}">${links("")}</nav>
  </aside>`;
  const phonebar = `<header class="nsx-shell-nav sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-border bg-surface px-4 py-2 md:hidden">
      ${brand}
      <button type="button" class="button button--ghost" popovertarget="nsx-sections">${ICONS.list}${escHtml(label)}</button>
      <div id="nsx-sections" popover="auto" class="popover fixed start-auto end-4 top-16 bottom-auto m-0 max-h-[70dvh] w-64 overflow-y-auto p-2"><nav class="flex flex-col gap-1" aria-label="${escAttr(label)}">${links("")}</nav></div>
    </header>`;
  return { sidebar, phonebar };
}

export interface ShellInput {
  lang: Lang;
  /** Report name, used by the comment layer in the copied report. */
  name: string;
  title: string;
  /** Concept-wrapped HTML for the header summary. */
  oneLiner: string;
  /** HTML under the summary: which version of the code the page explains. */
  note?: string;
  /** Every <section> after the header. */
  sections: string;
  /** Repo-relative path -> file body. */
  store: Record<string, string>;
  concepts: Concept[];
  theme?: string;
  extraHead?: string;
  /** Extra CSS, put in a <style> after the base styles. */
  css?: string;
  /** Sections the menu links to, in page order. */
  nav: NavItem[];
  /** Merged into the #nsx-ui JSON. name, title and comments always come from the shell; `comments` is merged over the shared strings. */
  ui?: Record<string, unknown>;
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
  const shared = SHARED_COPY[input.lang];
  const fixedTheme = input.theme && input.theme !== "system" ? input.theme : "";
  const dark = DARK_THEMES.has(fixedTheme);
  const { sidebar, phonebar } = navigation(input.nav, shared.sections);
  // Diagram and highlighting code goes in only when the page has something for it.
  const libs: string[] = [];
  if (input.sections.includes('class="graph-model"')) {
    libs.push(await packedLibrary("cytoscape.min.js"), await packedLibrary("dagre.min.js"), await packedLibrary("cytoscape-dagre.js"));
  }
  if (Object.keys(input.store).length || input.sections.includes("language-")) libs.push(await library("highlight.min.js"));
  const styles = await pageStyles(input.title + input.oneLiner + (input.note ?? "") + input.sections + JSON.stringify([input.store, input.concepts]));
  const map: Record<string, string> = {
    LANG: input.lang,
    TITLE: escHtml(input.title),
    ONELINER: input.oneLiner,
    NOTE: input.note ? `\n          <p class="text-sm wrap-anywhere text-muted" data-nsx-field="target">${input.note}</p>` : "",
    THEME_ATTR: fixedTheme ? ` data-theme="${dark ? "dark" : "light"}"${dark ? ' class="dark"' : ""}` : "",
    THEME_SCRIPT: fixedTheme ? "" : SYSTEM_THEME_SCRIPT,
    EXTRA_HEAD: input.extraHead || "",
    CSS: input.css ? `\n<style>\n${input.css}\n</style>` : "",
    SECTIONS: withDiagramSkeleton(input.sections, input.lang),
    CSP: input.extraHead ? "" : CSP,
    STYLES: styles,
    SIDEBAR: sidebar,
    PHONEBAR: phonebar,
    CLOSE: escAttr(shared.close),
    ICON_X: ICONS.x,
    LIBS: libs.length ? libs.join("\n") + "\n" : "",
    FILE_STORE: escJson(input.store),
    CONCEPTS: escJson(input.concepts),
    FAVICON: BRAND_FAVICON,
    UI: escJson({
      viewFile: shared.viewFile,
      ...input.ui,
      name: input.name,
      title: input.title,
      comments: { ...shared.comments, ...(input.ui?.comments as Record<string, string> | undefined) },
    }),
  };

  const bundle = await clientBundle();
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
