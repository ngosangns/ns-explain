// Review comments for the exported page. Hover a block, or select text, to get a
// comment icon. That works on the page itself and inside the boxes it opens: the
// diff popover behind a feature, the popover behind a dotted/dashed underline or a
// diagram element, the full-screen diagram, and the "View file" dialog.
//
// Notes persist in localStorage under `nsx:<report>:comments` (and answers plus
// the decision under `nsx:<report>:inputs`) so unsent and sent notes survive a
// reload. When the page is served by ns-explain's own review server, the server
// injects a loopback-only token meta tag; `Send to agent` posts queued prompts to
// `/api/send`, the agent's `poll` waits on `/api/poll`, and `poll --agent-reply`
// posts to `/api/reply`. The page polls `/api/state` for replies and for the
// server's file version, then reloads itself when `render` writes a new HTML file.
// A standalone or exported copy has no token meta, so the send button stays hidden
// and Copy comments works as before.
//
// Reference for this feature (written reference, not a runtime dependency):
// Lavish Editor - https://github.com/kunchenguid/lavish-axi - MIT licence,
// Copyright (c) 2026 Kun Chen. Version studied: lavish-axi 0.1.66, tag
// lavish-axi-v0.1.66, commit 9bba09e2adb9b00fd2e8e60cf2c197584d789f29.
// Mapping to Lavish: this file's bridge replaces the injected `window.lavish`
// queuePrompt/sendQueuedPrompts SDK and the Conversation panel in Lavish's
// `dist/chrome-client.js`; `/api/send`, `/api/poll`, `/api/reply`, `/api/state`
// and the injected review token in `scripts/serve.ts` replace Lavish's local
// session server (`dist/cli.mjs`, `/api/send`, `/api/poll`, `/api/end`, event
// WebSocket); `comments-report.ts` prompt payloads replace Lavish prompt/tag/data
// queue payloads; localStorage persistence replaces Lavish sessionStorage for
// unsent annotation text and queued prompts. Our precise comment targets remain
// ns-explain's own layer; Lavish's annotation layer is not used.
// Deliberately left out: sandboxed wrapper/chrome page, open-time layout gate,
// Mermaid/Excalidraw whiteboards, image attachments, multi-session shared server
// with upgrade banners/idle timeout, end-session controls, hooks/plugins/skills,
// sharing/publish/export, TOON output, explore/annotate mode shortcuts, and the
// unsent annotation card recovery UI when its element disappears. No Lavish code
// is copied; if future work adapts any of it, keep Lavish's MIT notice.
import { ICONS } from "../core/icons.ts";
import { copy } from "../vendor/ui-libs.js";
import { place } from "./place.ts";
import { createInputs } from "./comments-inputs.ts";
import {
  buildCommentPrompt,
  buildReportPrompt,
  buildReportText,
  hasDecision,
  nonEmptyAnswers,
} from "./comments-report.ts";
import type { ReportInput } from "./comments-report.ts";
import { createTargets, cut, squash } from "./comments-targets.ts";
import { DEFAULT_STRINGS, type Anchor, type AnchorKind, type CommentStrings, type StoredAnchor, type Target } from "./comments-types.ts";

interface CommentUi {
  name?: string;
  title?: string;
  comments?: Partial<CommentStrings>;
  byLang?: Record<string, { comments?: Partial<CommentStrings> }>;
}

interface ReviewComment {
  id: number;
  anchor: Anchor;
  /** Selected text the comment was made on; empty for a whole-block comment. */
  quote: string;
  text: string;
  /** Increments on edit so an edited comment can be sent again without resending others. */
  revision: number;
  /** Last revision handed to the review server. */
  sentRevision?: number;
}

interface ReviewReply {
  id: number;
  text: string;
  at?: string;
}

interface ReviewState {
  version: number;
  replies: ReviewReply[];
}

interface StoredComment {
  id: number;
  quote: string;
  text: string;
  revision: number;
  sentRevision?: number;
  anchor: StoredAnchor;
}

interface StoredComments {
  version: 1;
  comments: StoredComment[];
  sentExtra?: string;
}

const ANCHOR_KINDS = new Set<AnchorKind>(["block", "hunk", "ref", "file"]);

/** The token meta tag injected by the loopback review server; empty on a standalone copy. */
function readReviewToken(): string {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="nsx-review-token"]');
  const token = meta?.content?.trim() ?? "";
  return token && (location.protocol === "http:" || location.protocol === "https:") ? token : "";
}

interface Draft {
  target: Target;
  anchor: Anchor;
  quote: string;
}

interface PendingSelection {
  target: Target;
  quote: string;
}

const QUOTE_LIMIT = 500;
const HIDE_DELAY_MS = 180;
const ICON_SIZE = 36;
const CLEAR_ARM_MS = 3000;
const NARROW_PX = 640;

function readUi(): CommentUi {
  try {
    return JSON.parse(document.getElementById("nsx-ui")?.textContent ?? "{}") as CommentUi;
  } catch {
    return {};
  }
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function button(cls: string, label: string, onClick: () => void): HTMLButtonElement {
  const b = el("button", cls, label);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

export function mountComments(): void {
  const ui = readUi();
  const t: CommentStrings = { ...DEFAULT_STRINGS, ...(ui.comments ?? {}) };
  const mainEl = document.querySelector("main");
  if (!mainEl) return;
  const main: HTMLElement = mainEl;

  const targets = createTargets(t, main);
  const scope = ui.name ?? location.pathname;
  const commentsKey = `nsx:${scope}:comments`;
  const reviewToken = readReviewToken();
  const reviewActive = reviewToken !== "";
  const comments: ReviewComment[] = [];
  const inputs = createInputs(main, scope, () => refresh());
  let nextId = 1;
  let draft: Draft | null = null;
  let editingId: number | null = null;
  let hoverTarget: Target | null = null;
  let pendingSelection: PendingSelection | null = null;
  let hideTimer = 0;
  let panelOpen = false;
  let panelEditing: number | null = null;
  let clearArmed = false;
  let clearTimer = 0;
  let sentExtraFingerprint = "";
  let replies: ReviewReply[] = [];
  let pageVersion: number | null = null;
  let stateTimer = 0;
  const blockMarks = new Set<Element>();
  const dotMarks = new Set<Element>();

  // --- floating pieces -----------------------------------------------------

  const hoverBtn = el("button", "nsx-c-ui nsx-c-icon button button--primary button--sm button--icon-only");
  hoverBtn.type = "button";
  hoverBtn.setAttribute("aria-label", t.comment);
  hoverBtn.title = t.comment;
  hoverBtn.innerHTML = ICONS["message-square"];
  const badge = el("span", "nsx-c-badge chip chip--sm chip--danger chip--primary");
  hoverBtn.appendChild(badge);

  const selBtn = el("button", "nsx-c-ui nsx-c-icon nsx-c-sel button button--primary button--sm button--icon-only");
  selBtn.type = "button";
  selBtn.setAttribute("aria-label", t.comment);
  selBtn.title = t.comment;
  selBtn.innerHTML = ICONS["message-square"];

  const composer = el("div", "nsx-c-ui nsx-c-composer popover flex-col gap-2 p-3 text-sm");
  composer.setAttribute("role", "dialog");
  composer.setAttribute("aria-label", t.comment);

  const dock = el("div", "nsx-c-ui nsx-c-dock flex flex-wrap justify-end gap-2");
  const listBtn = el("button", "nsx-c-listbtn button button--tertiary shadow-overlay");
  listBtn.type = "button";
  listBtn.setAttribute("aria-haspopup", "dialog");
  listBtn.setAttribute("aria-expanded", "false");
  const replyBtn = el("button", "nsx-c-repliesbtn button button--secondary shadow-overlay");
  replyBtn.type = "button";
  replyBtn.style.display = "none";
  const copyBtn = el("button", "nsx-c-copy button button--primary shadow-overlay");
  copyBtn.type = "button";
  const sendBtn = el("button", "nsx-c-send button button--primary shadow-overlay");
  sendBtn.type = "button";
  sendBtn.style.display = "none";
  dock.append(listBtn, replyBtn, copyBtn, sendBtn);

  const panel = el("div", "nsx-c-ui nsx-c-panel popover flex-col overflow-hidden text-sm");
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", t.list);

  document.body.append(hoverBtn, selBtn, composer, dock, panel);

  // The comment buttons speak the language of the tab on screen.
  document.addEventListener("ns:lang", (event) => {
    const lang = (event as CustomEvent<{ lang: string }>).detail.lang;
    Object.assign(t, ui.byLang?.[lang]?.comments ?? {});
    for (const button of [hoverBtn, selBtn]) {
      button.setAttribute("aria-label", t.comment);
      button.title = t.comment;
    }
    composer.setAttribute("aria-label", t.comment);
    panel.setAttribute("aria-label", t.list);
    closeComposer();
    refresh();
  });

  // --- helpers -------------------------------------------------------------

  const commentsAt = (key: string) => comments.filter((c) => c.anchor.key === key);
  const whereOf = (a: Anchor) => [a.section, a.where].filter(Boolean).join(" › ");

  const anchorSnapshot = (a: Anchor): StoredAnchor => ({
    key: a.key,
    kind: a.kind,
    locator: a.locator,
    section: a.section,
    field: a.field,
    where: a.where,
    excerpt: a.excerpt,
    files: [...a.files],
    sub: a.sub,
  });

  function saveComments(): void {
    try {
      const data: StoredComments = {
        version: 1,
        comments: comments.map((c) => ({
          id: c.id,
          quote: c.quote,
          text: c.text,
          revision: c.revision,
          ...(c.sentRevision != null ? { sentRevision: c.sentRevision } : {}),
          anchor: anchorSnapshot(c.anchor),
        })),
        ...(sentExtraFingerprint ? { sentExtra: sentExtraFingerprint } : {}),
      };
      localStorage.setItem(commentsKey, JSON.stringify(data));
    } catch {
      // Storage blocked or full: the notes still live in the page.
    }
  }

  function loadComments(): void {
    try {
      const raw = JSON.parse(localStorage.getItem(commentsKey) ?? "null") as Partial<StoredComments> | null;
      if (!raw || typeof raw !== "object" || raw.version !== 1 || !Array.isArray(raw.comments)) return;
      for (const item of raw.comments) {
        if (!item || typeof item !== "object") continue;
        const rec = item as Partial<StoredComment>;
        const id = Number(rec.id);
        const text = typeof rec.text === "string" ? rec.text.trim() : "";
        if (!Number.isInteger(id) || id < 1 || !text) continue;
        const a = rec.anchor as Partial<StoredAnchor> | undefined;
        if (!a || typeof a !== "object" || !ANCHOR_KINDS.has(a.kind as AnchorKind)) continue;
        const anchorRaw: StoredAnchor = {
          key: String(a.key ?? ""),
          kind: a.kind as AnchorKind,
          locator: String(a.locator ?? ""),
          section: String(a.section ?? ""),
          field: String(a.field ?? ""),
          where: String(a.where ?? ""),
          excerpt: String(a.excerpt ?? ""),
          files: Array.isArray(a.files) ? a.files.filter((f): f is string => typeof f === "string") : [],
          sub: Number.isInteger(a.sub) ? Number(a.sub) : 0,
        };
        const anchor = targets.restore(anchorRaw);
        const revision = Number.isInteger(rec.revision) && Number(rec.revision) >= 0 ? Number(rec.revision) : 0;
        const sentRevision = Number.isInteger(rec.sentRevision) && Number(rec.sentRevision) >= 0
          ? Number(rec.sentRevision) : undefined;
        comments.push({
          id,
          anchor,
          quote: typeof rec.quote === "string" ? rec.quote : "",
          text,
          revision,
          ...(sentRevision != null ? { sentRevision } : {}),
        });
        if (id >= nextId) nextId = id + 1;
      }
      if (typeof raw.sentExtra === "string") sentExtraFingerprint = raw.sentExtra;
    } catch {
      // Corrupt entry: start with no saved notes.
    }
  }

  async function reviewApi<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers: Record<string, string> = { "x-nsx-review-token": reviewToken };
    if (init.body != null) headers["content-type"] = "application/json";
    const res = await fetch(path, {
      ...init,
      cache: "no-store",
      headers: { ...headers, ...(init.headers as Record<string, string> | undefined) },
    });
    if (!res.ok) throw new Error(`review ${path}: ${res.status}`);
    return await res.json() as T;
  }

  /** Document order, then order inside one anchor element (hunk index, line number), then age. */
  function inOrder(): ReviewComment[] {
    return [...comments].sort((a, b) => {
      const x = a.anchor;
      const y = b.anchor;
      if (x.sortEl !== y.sortEl) {
        return x.sortEl.compareDocumentPosition(y.sortEl) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
      }
      return x.sub - y.sub || a.id - b.id;
    });
  }

  const verdictLabel = (v: string) => (v === "approve" ? t.verdictApprove : t.verdictChanges);

  /** Answers and decision as the page holds them now, and the sizes the buttons show. */
  function extras() {
    const answers = nonEmptyAnswers(inputs.answers());
    const decision = inputs.decision();
    return { answers, decision, total: comments.length + answers.length + (hasDecision(decision) ? 1 : 0) };
  }

  function reportInput(): ReportInput {
    return {
      title: ui.title ?? document.title,
      name: ui.name,
      comments: inOrder().map((c) => ({
        where: whereOf(c.anchor),
        field: c.anchor.field,
        excerpt: c.anchor.excerpt,
        quote: c.quote,
        files: c.anchor.files,
        text: c.text,
      })),
      answers: inputs.answers(),
      decision: inputs.decision(),
    };
  }

  function buildReport(): string {
    return buildReportText(reportInput()) ?? "";
  }

  function extraFingerprint(): string {
    const answers = nonEmptyAnswers(inputs.answers());
    const decision = inputs.decision();
    const extra = buildReportPrompt({
      title: ui.title ?? document.title,
      name: ui.name,
      comments: [],
      answers,
      decision,
    });
    return extra ? JSON.stringify({ answers, decision }) : "";
  }

  async function sendToAgent(): Promise<void> {
    if (!reviewActive) return;
    const title = ui.title ?? document.title;
    const name = ui.name;
    const pending = inOrder().filter((c) => c.sentRevision !== c.revision);
    const extra = buildReportPrompt({
      title,
      name,
      comments: [],
      answers: inputs.answers(),
      decision: inputs.decision(),
    });
    const extraFp = extraFingerprint();
    const sendExtra = !!extra && extraFp !== "" && extraFp !== sentExtraFingerprint;
    if (!pending.length && !sendExtra) return;
    const prompts: Record<string, unknown>[] = [];
    for (const c of pending) {
      const payload = buildCommentPrompt({ title, name }, {
        where: whereOf(c.anchor),
        field: c.anchor.field,
        excerpt: c.anchor.excerpt,
        quote: c.quote,
        files: c.anchor.files,
        text: c.text,
      });
      prompts.push({
        ...payload,
        queueKey: `nsx-comment-${c.id}-${c.revision}`,
      });
    }
    if (extra && sendExtra) prompts.push({ ...extra, queueKey: `nsx-report-${extraFp}` });
    sendBtn.disabled = true;
    sendBtn.textContent = `${t.sending} (${prompts.length})`;
    try {
      await reviewApi("/api/send", { method: "POST", body: JSON.stringify({ prompts }) });
      for (const c of pending) c.sentRevision = c.revision;
      if (extra && sendExtra) sentExtraFingerprint = extraFp;
      saveComments();
      sendBtn.textContent = `${t.sent} (${prompts.length})`;
      sendBtn.disabled = true;
      window.setTimeout(() => refresh(), 1600);
    } catch {
      sendBtn.disabled = false;
      sendBtn.textContent = t.sendFailed;
      window.setTimeout(() => refresh(), 1600);
    }
  }

  /** Viewport coordinates in, either fixed (top layer, dialogs) or page-absolute out. */
  function placeAt(node: HTMLElement, x: number, y: number, fixed: boolean): void {
    node.style.position = fixed ? "fixed" : "absolute";
    node.style.left = `${Math.round(fixed ? x : x + scrollX)}px`;
    node.style.top = `${Math.round(fixed ? y : y + scrollY)}px`;
  }

  /** A modal dialog makes the rest of the page inert and a popover sits in the top layer, so the UI lives inside the box it serves. */
  function mount(host: HTMLElement): void {
    for (const node of [hoverBtn, selBtn, composer]) {
      if (node.parentElement !== host) host.appendChild(node);
    }
  }

  function syncMarks(want: Set<Element>, have: Set<Element>, cls: string): void {
    have.forEach((n) => {
      if (want.has(n)) return;
      n.classList.remove(cls);
      have.delete(n);
    });
    want.forEach((n) => {
      n.classList.add(cls);
      have.add(n);
    });
  }

  function refresh(): void {
    const blocks = new Set<Element>();
    const triggers = new Set<Element>();
    for (const c of comments) {
      const m = c.anchor.marks();
      m.blocks.forEach((b) => blocks.add(b));
      m.triggers.forEach((b) => triggers.add(b));
    }
    syncMarks(blocks, blockMarks, "nsx-c-has");
    syncMarks(triggers, dotMarks, "nsx-c-dot");
    const total = extras().total;
    copyBtn.textContent = `${t.copy} (${total})`;
    copyBtn.disabled = total === 0;
    copyBtn.title = total === 0 ? t.copyEmpty : "";
    const pendingComments = comments.filter((c) => c.sentRevision !== c.revision).length;
    const extra = extraFingerprint();
    const extraPending = extra !== "" && extra !== sentExtraFingerprint;
    const pendingSend = pendingComments + (extraPending ? 1 : 0);
    sendBtn.style.display = reviewActive ? "" : "none";
    sendBtn.textContent = `${t.send} (${pendingSend})`;
    sendBtn.disabled = !reviewActive || pendingSend === 0;
    sendBtn.title = pendingSend === 0 ? t.copyEmpty : "";
    replyBtn.style.display = reviewActive && replies.length ? "" : "none";
    replyBtn.textContent = `${t.replies} (${replies.length})`;
    listBtn.textContent = `${t.list} (${total})`;
    if (hoverTarget) badge.textContent = String(commentsAt(hoverTarget.key).length || "");
    if (panelOpen && panelEditing === null) renderPanel();
  }

  // --- hover icon ----------------------------------------------------------

  function hideHover(): void {
    window.clearTimeout(hideTimer);
    hoverBtn.style.display = "none";
    hoverTarget = null;
  }

  function showHover(target: Target): void {
    window.clearTimeout(hideTimer);
    if (draft) return;
    const r = target.rect();
    const clip = target.clip?.();
    // A hunk or a code line scrolled out of its box has nothing to point at.
    if (clip && (r.bottom < clip.top + 4 || r.top > clip.bottom - 4)) {
      hideHover();
      return;
    }
    mount(target.host);
    hoverTarget = target;
    const edge = target.edge();
    const roomRight = target.side === "outside" && innerWidth - edge.right >= ICON_SIZE + 12;
    const x = roomRight ? edge.right + 8 : edge.right - ICON_SIZE - (target.side === "inside" ? 20 : 4);
    // The diagram keeps its full-screen button in the top corner: sit under it when the icon falls inside.
    let y = r.top + (!roomRight && target.cornerTaken ? 52 : 2);
    if (clip) y = clamp(y, clip.top + 4, clip.bottom - ICON_SIZE - 4);
    placeAt(hoverBtn, x, y, target.fixed);
    badge.textContent = String(commentsAt(target.key).length || "");
    hoverBtn.style.display = "flex";
  }

  function scheduleHide(): void {
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(hideHover, HIDE_DELAY_MS);
  }

  function onPoint(e: PointerEvent): void {
    const node = e.target;
    if (!(node instanceof Element)) return;
    if (node.closest(".nsx-c-icon, .nsx-c-composer")) {
      window.clearTimeout(hideTimer);
      return;
    }
    if (draft) return;
    const target = targets.resolve(node);
    if (target) showHover(target);
    else scheduleHide();
  }

  document.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "touch") onPoint(e);
  }, { passive: true });
  // Touch has no hover: a tap on a block brings the icon up instead.
  document.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "touch") onPoint(e);
  }, { passive: true });
  // Scrolling inside a popover or the file dialog does not bubble: listen on capture.
  document.addEventListener("scroll", () => {
    if (!draft && hoverTarget) showHover(hoverTarget);
  }, { passive: true, capture: true });
  hoverBtn.addEventListener("pointerleave", scheduleHide);

  // --- selection icon ------------------------------------------------------

  function hideSelection(): void {
    selBtn.style.display = "none";
    pendingSelection = null;
  }

  function checkSelection(): void {
    const sel = window.getSelection();
    if (draft || !sel || sel.rangeCount === 0 || sel.isCollapsed) {
      if (!draft) hideSelection();
      return;
    }
    const range = sel.getRangeAt(0);
    const target = targets.resolve(range.startContainer, range) ?? targets.resolve(range.endContainer, range);
    const quote = cut(squash(sel.toString()), QUOTE_LIMIT);
    if (!target || !quote) {
      hideSelection();
      return;
    }
    mount(target.host);
    const rects = range.getClientRects();
    const last = rects.length ? rects[rects.length - 1] : range.getBoundingClientRect();
    selBtn.style.display = "flex";
    void place(selBtn, { x: last.right - 12, y: last.top, height: last.height },
      { fixed: target.fixed, placement: "top-start", gap: 2 });
    pendingSelection = { target, quote };
  }

  document.addEventListener("selectionchange", () => {
    const sel = window.getSelection();
    if (!draft && (!sel || sel.isCollapsed)) hideSelection();
  });
  document.addEventListener("pointerup", () => window.setTimeout(checkSelection, 0));
  document.addEventListener("keyup", (e) => {
    if (e.shiftKey || e.key.startsWith("Arrow")) window.setTimeout(checkSelection, 0);
  });

  // --- composer ------------------------------------------------------------

  function closeComposer(clearSelection = false): void {
    composer.style.display = "none";
    composer.replaceChildren();
    draft = null;
    editingId = null;
    if (clearSelection) window.getSelection()?.removeAllRanges();
    hideSelection();
  }

  function renderComposer(): void {
    if (!draft) return;
    const { anchor, quote } = draft;
    composer.replaceChildren();

    const head = el("div", "nsx-c-head flex items-start gap-2");
    head.append(el("span", "nsx-c-where min-w-0 flex-1 font-medium wrap-anywhere", whereOf(anchor)));
    const x = button("nsx-c-x close-button close-button--default flex-none", "", () => closeComposer());
    x.innerHTML = ICONS.x;
    x.setAttribute("aria-label", t.cancel);
    head.appendChild(x);
    composer.appendChild(head);

    if (quote) {
      const q = el("blockquote", "nsx-c-quote rounded-md bg-default px-2 py-1 text-xs");
      q.append(el("div", "nsx-c-kicker font-medium text-muted", t.selected), el("div", undefined, quote));
      composer.appendChild(q);
    }

    const existing = commentsAt(anchor.key);
    if (existing.length) {
      const list = el("ul", "nsx-c-list flex max-h-48 flex-col gap-2 overflow-auto");
      existing.forEach((c) => {
        const li = el("li", `nsx-c-item surface surface--secondary rounded-xl p-2${c.id === editingId ? " is-editing" : ""}`);
        if (c.quote) li.appendChild(el("div", "nsx-c-itemquote border-s-2 border-border ps-2 text-xs text-muted wrap-anywhere", c.quote));
        li.appendChild(el("div", "nsx-c-text", c.text));
        const actions = el("div", "nsx-c-itemactions flex flex-wrap gap-1");
        actions.append(
          button("nsx-c-link button button--ghost button--sm", t.edit, () => {
            editingId = c.id;
            renderComposer();
          }),
          button("nsx-c-link nsx-c-danger button button--ghost button--sm text-danger", t.remove, () => {
            comments.splice(comments.indexOf(c), 1);
            saveComments();
            if (editingId === c.id) editingId = null;
            refresh();
            renderComposer();
          }),
        );
        li.appendChild(actions);
        list.appendChild(li);
      });
      composer.appendChild(list);
    }

    const ta = el("textarea", "nsx-c-input textarea textarea--secondary textarea--full-width min-h-20");
    ta.rows = 3;
    ta.placeholder = t.placeholder;
    ta.value = comments.find((c) => c.id === editingId)?.text ?? "";
    composer.appendChild(ta);

    const foot = el("div", "nsx-c-foot flex items-center gap-2");
    foot.appendChild(el("span", "nsx-c-hint flex-1 text-xs text-muted", t.hint));
    const save = button("nsx-c-btn nsx-c-primary button button--primary button--sm", t.save, () => commit());
    foot.append(button("nsx-c-btn button button--tertiary button--sm", t.cancel, () => closeComposer()), save);
    composer.appendChild(foot);

    function commit(): void {
      const text = ta.value.trim();
      if (!text || !draft) return;
      const current = comments.find((c) => c.id === editingId);
      if (current) {
        current.text = text;
        current.revision += 1;
      } else comments.push({ id: nextId++, anchor: draft.anchor, quote: draft.quote, text, revision: 0 });
      saveComments();
      const hadQuote = !!draft.quote;
      closeComposer(hadQuote);
      refresh();
    }
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeComposer();
      } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        commit();
      }
    });
    // Not yet placed on first open: a plain focus() would scroll the page to wherever the box happens to sit.
    ta.focus({ preventScroll: true });
  }

  function openComposer(next: Draft, from: DOMRect): void {
    hideHover();
    selBtn.style.display = "none";
    draft = next;
    editingId = null;
    mount(next.target.host);
    composer.style.display = "flex";
    renderComposer();
    void place(composer, from, { fixed: next.target.fixed, placement: "bottom-start", gap: 6 }).then(() => {
      if (!next.target.fixed) composer.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
  }

  hoverBtn.addEventListener("click", () => {
    if (!hoverTarget) return;
    openComposer(
      { target: hoverTarget, anchor: hoverTarget.anchor(), quote: "" },
      hoverBtn.getBoundingClientRect(),
    );
  });
  // Pressing the icon must not collapse the selection it is about to quote.
  selBtn.addEventListener("pointerdown", (e) => e.preventDefault());
  selBtn.addEventListener("click", () => {
    if (!pendingSelection) return;
    const { target, quote } = pendingSelection;
    openComposer({ target, anchor: target.anchor(), quote }, selBtn.getBoundingClientRect());
  });

  document.addEventListener("pointerdown", (e) => {
    if (!draft) return;
    const node = e.target;
    if (node instanceof Element && node.closest(".nsx-c-ui")) return;
    // A half-written comment survives a stray click; Save or Cancel ends it.
    const input = composer.querySelector<HTMLTextAreaElement>(".nsx-c-input");
    if (input && input.value.trim()) return;
    closeComposer();
  });

  // --- comment list --------------------------------------------------------

  function disarmClear(): void {
    window.clearTimeout(clearTimer);
    clearArmed = false;
  }

  function setPanel(open: boolean): void {
    panelOpen = open;
    panel.style.display = open ? "flex" : "none";
    listBtn.classList.toggle("button--secondary", open);
    listBtn.classList.toggle("button--tertiary", !open);
    listBtn.setAttribute("aria-expanded", String(open));
    if (open) renderPanel();
    else {
      panelEditing = null;
      disarmClear();
    }
  }

  function renderPanelItem(c: ReviewComment, index: number): HTMLElement {
    const item = el("div", `nsx-c-pitem surface surface--secondary rounded-xl p-2${c.id === panelEditing ? " is-editing" : ""}`);
    item.appendChild(el("div", "nsx-c-pwhere font-medium wrap-anywhere", `${index + 1}. ${whereOf(c.anchor)}`));
    item.appendChild(el("div", "nsx-c-pexcerpt mb-1 text-xs text-muted wrap-anywhere", c.quote || c.anchor.excerpt));

    if (c.id === panelEditing) {
      const ta = el("textarea", "nsx-c-input nsx-c-pedit textarea textarea--secondary textarea--full-width mt-2 min-h-20");
      ta.rows = 3;
      ta.value = c.text;
      const save = (): void => {
        const text = ta.value.trim();
        if (!text) return;
        c.text = text;
        c.revision += 1;
        panelEditing = null;
        refresh();
        renderPanel();
      };
      const cancel = (): void => {
        panelEditing = null;
        renderPanel();
      };
      ta.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          cancel();
        } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          save();
        }
      });
      const foot = el("div", "nsx-c-foot flex items-center gap-2");
      foot.append(
        el("span", "nsx-c-hint flex-1 text-xs text-muted", t.hint),
        button("nsx-c-btn button button--tertiary button--sm", t.cancel, cancel),
        button("nsx-c-btn nsx-c-primary button button--primary button--sm", t.save, save),
      );
      item.append(ta, foot);
      window.setTimeout(() => ta.focus({ preventScroll: true }), 0);
      return item;
    }

    item.appendChild(el("div", "nsx-c-text", c.text));
    const actions = el("div", "nsx-c-itemactions flex flex-wrap gap-1");
    actions.append(
      button("nsx-c-link button button--ghost button--sm", t.jump, () => {
        c.anchor.reveal();
        // On a narrow screen the list would sit on top of the place it just revealed.
        if (innerWidth < NARROW_PX) setPanel(false);
      }),
      button("nsx-c-link button button--ghost button--sm", t.edit, () => {
        panelEditing = c.id;
        renderPanel();
      }),
      button("nsx-c-link nsx-c-danger button button--ghost button--sm text-danger", t.remove, () => {
        comments.splice(comments.indexOf(c), 1);
        saveComments();
        if (panelEditing === c.id) panelEditing = null;
        if (draft) renderComposer();
        refresh();
        renderPanel();
      }),
    );
    item.appendChild(actions);
    return item;
  }

  function renderPanel(): void {
    panel.replaceChildren();
    const { answers, decision, total } = extras();

    const head = el("div", "nsx-c-phead flex items-center gap-2 border-b border-border px-3 py-2");
    head.appendChild(el("span", "nsx-c-ptitle flex-1 font-semibold", `${t.list} (${total})`));
    const clear = button("nsx-c-link nsx-c-danger button button--ghost button--sm text-danger", clearArmed ? t.clearConfirm : t.clear, () => {
      if (!clearArmed) {
        clearArmed = true;
        window.clearTimeout(clearTimer);
        clearTimer = window.setTimeout(() => {
          clearArmed = false;
          if (panelOpen) renderPanel();
        }, CLEAR_ARM_MS);
        renderPanel();
        return;
      }
      disarmClear();
      comments.length = 0;
      inputs.clear();
      sentExtraFingerprint = "";
      saveComments();
      panelEditing = null;
      if (draft) closeComposer();
      refresh();
      renderPanel();
    });
    clear.disabled = total === 0;
    const close = button("nsx-c-x close-button close-button--default", "", () => {
      setPanel(false);
      listBtn.focus();
    });
    close.innerHTML = ICONS.x;
    close.setAttribute("aria-label", t.close);
    head.append(clear, close);
    panel.appendChild(head);

    const body = el("div", "nsx-c-pbody flex flex-col gap-2 overflow-y-auto p-2");
    if (total === 0 && replies.length === 0) body.appendChild(el("div", "nsx-c-pempty p-2 text-muted", t.copyEmpty));
    if (replies.length) {
      body.appendChild(el("div", "nsx-c-psection mt-2 text-xs font-medium text-muted", `${t.replies} (${replies.length})`));
      for (const reply of replies) {
        const item = el("div", "nsx-c-pitem nsx-c-reply surface surface--secondary rounded-xl p-2");
        item.appendChild(el("div", "nsx-c-text", reply.text));
        body.appendChild(item);
      }
    }
    inOrder().forEach((c, i) => body.appendChild(renderPanelItem(c, i)));
    if (answers.length) {
      body.appendChild(el("div", "nsx-c-psection mt-2 text-xs font-medium text-muted", `${t.answers} (${answers.length})`));
      answers.forEach((a, i) => {
        const item = el("div", "nsx-c-pitem surface surface--secondary rounded-xl p-2");
        item.appendChild(el("div", "nsx-c-pwhere font-medium wrap-anywhere", `${i + 1}. ${a.label || a.field}`));
        item.appendChild(el("div", "nsx-c-text", a.value));
        const actions = el("div", "nsx-c-itemactions flex flex-wrap gap-1");
        actions.appendChild(button("nsx-c-link button button--ghost button--sm", t.jump, () => {
          inputs.reveal(a.field);
          if (innerWidth < NARROW_PX) setPanel(false);
        }));
        item.appendChild(actions);
        body.appendChild(item);
      });
    }
    if (hasDecision(decision)) {
      body.appendChild(el("div", "nsx-c-psection mt-2 text-xs font-medium text-muted", t.decision));
      const item = el("div", "nsx-c-pitem surface surface--secondary rounded-xl p-2");
      if (decision.verdict) item.appendChild(el("div", "nsx-c-pwhere font-medium wrap-anywhere", verdictLabel(decision.verdict)));
      if (decision.note.trim()) item.appendChild(el("div", "nsx-c-text", decision.note.trim()));
      const actions = el("div", "nsx-c-itemactions flex flex-wrap gap-1");
      actions.appendChild(button("nsx-c-link button button--ghost button--sm", t.jump, () => {
        inputs.reveal(null);
        if (innerWidth < NARROW_PX) setPanel(false);
      }));
      item.appendChild(actions);
      body.appendChild(item);
    }
    panel.appendChild(body);
  }

  listBtn.addEventListener("click", () => setPanel(!panelOpen));
  replyBtn.addEventListener("click", () => setPanel(!panelOpen));
  panel.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    setPanel(false);
    listBtn.focus();
  });

  // --- send button (own loopback review server) -----------------------------

  sendBtn.addEventListener("click", () => { void sendToAgent(); });

  function applyReplies(next: ReviewReply[]): void {
    const known = new Set(replies.map((r) => r.id));
    const grew = next.some((r) => !known.has(r.id));
    replies = next;
    replyBtn.style.display = reviewActive && replies.length ? "" : "none";
    replyBtn.textContent = `${t.replies} (${replies.length})`;
    if (grew) setPanel(true);
    else if (panelOpen && panelEditing === null) renderPanel();
  }

  async function pollReviewState(): Promise<void> {
    if (!reviewActive) return;
    try {
      const state = await reviewApi<ReviewState>("/api/state", { method: "GET" });
      const version = Number(state.version) || 0;
      if (pageVersion === null) pageVersion = version;
      else if (version !== pageVersion) {
        window.location.reload();
        return;
      }
      applyReplies(Array.isArray(state.replies) ? state.replies : []);
    } catch {
      // Server stopped or not reachable: the page and its saved notes still work.
    }
    window.clearTimeout(stateTimer);
    stateTimer = window.setTimeout(() => { void pollReviewState(); }, 1000);
  }

  // --- copy button ---------------------------------------------------------

  let copyTimer = 0;
  copyBtn.addEventListener("click", async () => {
    const total = extras().total;
    if (total === 0) return;
    const ok = await copy(buildReport());
    copyBtn.classList.toggle("button--danger", !ok);
    copyBtn.classList.toggle("button--primary", ok);
    copyBtn.textContent = ok ? `${t.copied} (${total})` : t.copyFailed;
    window.clearTimeout(copyTimer);
    copyTimer = window.setTimeout(() => {
      copyBtn.classList.remove("button--danger");
      copyBtn.classList.add("button--primary");
      refresh();
    }, 1600);
  });

  // --- keeping marks and floating UI in step with boxes that open and close --

  /**
   * The topmost box that hides the page: an open modal dialog (diff, file view, full-screen diagram). It
   * lives in the top layer, so a dock left on `<body>` would sit underneath it. The page itself when nothing
   * is open. The file view comes last in the document, so it wins over a diff dialog under it.
   */
  function topLayerHost(): HTMLElement {
    const modal = [...document.querySelectorAll<HTMLDialogElement>("dialog[open]")].pop();
    return modal ?? document.body;
  }

  function syncDock(): void {
    const host = topLayerHost();
    for (const node of [dock, panel]) {
      if (node.parentElement !== host) host.appendChild(node);
    }
    // Inside a box that scrolls, a fixed child still pins to the viewport, so no offset adjusting is needed.
  }

  function syncLive(): void {
    if (draft && !draft.target.alive()) closeComposer();
    if (hoverTarget && !hoverTarget.alive()) hideHover();
    if (pendingSelection && !pendingSelection.target.alive()) hideSelection();
    syncDock();
    refresh();
  }

  // Popovers and dialogs announce open/close on their own element, without bubbling.
  document.addEventListener("toggle", syncLive, true);
  document.addEventListener("close", syncLive, true);

  const live = new MutationObserver(syncLive);
  for (const dialog of document.querySelectorAll("dialog.ft-changes")) {
    live.observe(dialog, { attributes: true, attributeFilter: ["open"] });
  }
  const refPopover = document.getElementById("ref-popover");
  if (refPopover) {
    live.observe(refPopover, { attributes: true, attributeFilter: ["style", "data-key"], childList: true });
  }
  const fileDialog = document.getElementById("file-dialog");
  if (fileDialog) {
    live.observe(fileDialog, { attributes: true, attributeFilter: ["open"] });
    const code = fileDialog.querySelector("code");
    if (code) live.observe(code, { childList: true });
  }

  hideHover();
  hideSelection();
  composer.style.display = "none";
  panel.style.display = "none";
  loadComments();
  refresh();
  if (reviewActive) void pollReviewState();
}
