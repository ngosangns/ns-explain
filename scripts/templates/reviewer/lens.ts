// "How the code works": each part (creational, structural, behavioral) is a diagram, with a short text only where
// the diagram needs it. The manifest gives boxes and arrows; the page draws them with HTML and CSS, top to
// bottom, so it needs no script and wraps on a narrow screen.

import { escAttr, escHtml, stripTags } from "../../core/html.ts";
import { refSpan } from "../../core/refs.ts";
import type { Copy } from "./l10n.ts";

export const LENS_KEYS = ["creational", "structural", "behavioral"] as const;
export type LensKey = (typeof LENS_KEYS)[number];

/** Above this many visible characters the text is doing the diagram's work. */
const MAX_TEXT = 300;

const KINDS = ["added", "modified", "removed", "same"] as const;

interface Node { id: string; label: string; note: string; kind: (typeof KINDS)[number]; path: string; line?: number; index: number }
interface Edge { from: string; to: string; label: string }

const flat = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");
const record = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {});

/** True when the manifest says anything about this part. */
export function lensPresent(value: unknown): boolean {
  return typeof value === "string" ? value.trim() !== "" : value != null;
}

const SHAPE = "{nodes: [{id, label, note?, kind?, path?, line?}], edges: [{from, to, label?}], text?}";

/** The HTML of one part, or why it has no diagram. */
export function renderLens(key: LensKey, raw: unknown, t: Copy, warnings: string[]): { html: string; paths: string[] } | { error: string } {
  const field = `lenses.${key}`;
  const none = (why: string) => ({ error: `${field}: no diagram — ${why}. Write ${field} as ${SHAPE}` });
  if (typeof raw === "string") return none("it is text only");
  const rec = record(raw);
  const nodes: Node[] = [];
  for (const [index, entry] of (Array.isArray(rec.nodes) ? rec.nodes : []).entries()) {
    const n = record(entry);
    const id = flat(n.id);
    const label = flat(n.label);
    if (!id || !label) return none(`nodes[${index}] needs id and label`);
    if (nodes.some((other) => other.id === id)) return none(`two nodes have the id "${id}"`);
    const kind = KINDS.find((k) => k === n.kind) ?? "same";
    if (n.kind != null && n.kind !== kind) warnings.push(`${field}.nodes[${index}].kind is ${KINDS.join(", ")}`);
    nodes.push({ id, label, note: flat(n.note), kind, path: flat(n.path), ...(typeof n.line === "number" ? { line: n.line } : {}), index });
  }
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const edges: Edge[] = [];
  for (const [index, entry] of (Array.isArray(rec.edges) ? rec.edges : []).entries()) {
    const e = record(entry);
    const from = flat(e.from);
    const to = flat(e.to);
    if (!byId.has(from) || !byId.has(to)) return none(`edges[${index}] joins an id that no node has`);
    edges.push({ from, to, label: flat(e.label) });
  }
  if (nodes.length < 2 || !edges.length) return none("it needs at least two nodes and one edge");
  const alone = nodes.find((node) => !edges.some((e) => e.from !== e.to && (e.from === node.id || e.to === node.id)));
  if (alone) return none(`no edge joins "${alone.id}" to another node`);

  const kindName = { added: t.coverage.statuses.added, modified: t.coverage.statuses.modified, removed: t.coverage.statuses.deleted, same: "" };
  const box = (node: Node) => {
    const name = node.path ? refSpan(node.path, node.line, node.note || node.label, node.label) : escHtml(node.label);
    const kind = kindName[node.kind] ? `<span class="nsx-node-kind">${escHtml(kindName[node.kind])}</span>` : "";
    return `<div class="nsx-node nsx-node--${node.kind}" data-nsx-field="${field}.nodes[${node.index}]">${kind}<p class="nsx-node-label">${name}</p>` +
      (node.note ? `<p class="nsx-node-note">${escHtml(node.note)}</p>` : "") + `</div>`;
  };
  const drawn = new Set<string>();
  const arrow = (label: string) => `<p class="nsx-arrow"><span aria-hidden="true">↓</span> ${escHtml(label)}</p>`;
  const again = (node: Node) => `<div class="nsx-node nsx-node--again"><p class="nsx-node-label"><span aria-hidden="true">↺</span> ${escHtml(node.label)}</p></div>`;
  const draw = (node: Node): string => {
    if (drawn.has(node.id)) return again(node);
    drawn.add(node.id);
    const out = edges.filter((e) => e.from === node.id);
    const next = out.map((e) => `<li>${arrow(e.label)}${draw(byId.get(e.to)!)}</li>`).join("");
    return box(node) + (out.length ? `<ul class="${out.length > 1 ? "nsx-branches" : "nsx-next"}">${next}</ul>` : "");
  };
  const roots = nodes.filter((node) => !edges.some((e) => e.to === node.id && e.from !== node.id));
  const trees = roots.map((node) => `<li>${draw(node)}</li>`);
  // A ring has no first box: start at the first one not drawn yet.
  for (const node of nodes) if (!drawn.has(node.id)) trees.push(`<li>${draw(node)}</li>`);

  const text = typeof rec.text === "string" ? rec.text.trim() : "";
  if (stripTags(text).length > MAX_TEXT)
    warnings.push(`${field}.text is longer than ${MAX_TEXT} characters — move the facts into the diagram`);
  const html = `<div class="nsx-flow" role="group" aria-label="${escAttr(t.lenses[key])}"><ul class="${trees.length > 1 ? "nsx-branches nsx-roots" : "nsx-next"}">${trees.join("")}</ul></div>` +
    (text ? `<div class="typography-prose nsx-prose">${text}</div>` : "");
  return { html, paths: nodes.map((node) => node.path).filter(Boolean) };
}
