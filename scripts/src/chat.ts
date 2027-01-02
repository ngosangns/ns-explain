// The chat with the agent: a button that floats with the comment buttons, and a box with the messages. On a
// page served by ns-explain's own review server, a message goes to `/api/chat`, the agent's `poll` receives
// it, and `poll --agent-reply` puts the answer in the box. A page opened from a file or a static host has no
// agent: there the box only copies the message. Every message is drawn with `textContent`.
import { ICONS } from "../core/icons.ts";
import { copy } from "../vendor/ui-libs.js";
import { readUi } from "./lang.ts";

/** What the chat needs from the comment layer. */
export interface CommentBridge {
  dock: HTMLElement;
  /** Put a floating box under the care of the comment layer, so it stays above open dialogs. */
  adopt(node: HTMLElement): void;
  /** Comments, answers and a decision that the server has not had yet. */
  pending(): number;
  sendPending(): Promise<void>;
  /** Everything written on the page, as the copied report. Empty when there is nothing. */
  report(): string;
  closeList(): void;
  /** Called when the reader opens the comment list, so the chat can close. */
  onList(callback: () => void): void;
  onChange(callback: () => void): void;
  token: string;
  api<T>(path: string, init?: RequestInit): Promise<T>;
}

interface Message { key: string; from: "reader" | "agent"; text: string; standIn?: boolean; streaming?: boolean }

interface State {
  version: number;
  session: string;
  listening: boolean;
  working: boolean;
  standIn: boolean;
  answering: boolean;
  messages: { id: number; from: "reader" | "agent"; text: string; standIn?: boolean; streaming?: boolean }[];
}

type Strings = Record<string, string>;
const KEPT = 200;
const MAX_TEXT = 4000;

export function mountChat(bridge: CommentBridge): void {
  const ui = readUi<{ name?: string; chat?: Strings; byLang?: Record<string, { chat?: Strings }> }>();
  const t: Strings = { ...ui.chat };
  const scope = `nsx:${ui.name ?? location.pathname}:chat`;
  const live = bridge.token !== "";
  let open = false;
  let status: "listening" | "working" | "standin" | "answering" | "away" | "stopped" | "offline" = live ? "away" : "offline";
  let unread = 0;
  let version: number | null = null;
  /** Old answers that the server still holds are no news: the box opens by itself only for later ones. */
  let seen = false;
  let messages: Message[] = load();

  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string): HTMLElementTagNameMap[K] => {
    const node = document.createElement(tag);
    node.className = cls;
    return node;
  };
  const press = (cls: string, onClick: () => void): HTMLButtonElement => {
    const b = make("button", cls);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  };

  const toggle = press("nsx-chat-toggle button button--primary shadow-overlay", () => setOpen(!open));
  toggle.setAttribute("aria-haspopup", "dialog");
  const panel = make("div", "nsx-c-ui nsx-chat popover flex-col overflow-hidden text-sm");
  panel.setAttribute("role", "dialog");
  const title = make("span", "flex-1 font-semibold");
  const close = press("close-button close-button--default", () => {
    setOpen(false);
    toggle.focus();
  });
  close.innerHTML = ICONS.x;
  const head = make("div", "flex items-center gap-2 border-b border-border px-3 py-2");
  head.append(title, close);
  const statusLine = make("p", "nsx-chat-status border-b border-border px-3 py-2 text-xs text-muted");
  statusLine.setAttribute("role", "status");
  /** The message on its way to the server, and whether it failed. */
  let outgoing: { text: string; failed: boolean } | null = null;
  const log = make("div", "nsx-chat-log flex flex-col gap-2 overflow-y-auto p-3");
  log.setAttribute("role", "log");
  log.tabIndex = 0;
  const attach = press("nsx-chat-attach button button--tertiary button--sm", () => {
    void bridge.sendPending().then(poll).catch(() => fail());
  });
  const input = make("textarea", "nsx-chat-input textarea textarea--secondary");
  input.rows = 1;
  input.maxLength = MAX_TEXT;
  const send = press("nsx-chat-send button button--primary button--icon-only", () => void submit());
  const copyButton = press("nsx-chat-copy button button--secondary button--sm", () => void copyOut());
  const actions = make("div", "flex flex-wrap items-center justify-end gap-2");
  actions.append(attach, copyButton);
  const row = make("div", "flex items-end gap-2");
  row.append(input, send);
  const form = make("div", "nsx-chat-composer flex flex-col gap-2 border-t border-border p-3");
  form.append(actions, row);
  const latest = press("nsx-chat-latest button button--secondary button--sm shadow-overlay", () => toBottom());
  latest.hidden = true;
  const body = make("div", "nsx-chat-body");
  body.append(log, latest);
  panel.append(head, statusLine, body, form);
  panel.style.display = "none";
  bridge.dock.append(toggle);
  bridge.adopt(panel);

  function load(): Message[] {
    try {
      const raw = JSON.parse(localStorage.getItem(scope) ?? "[]") as unknown;
      return Array.isArray(raw)
        ? raw.filter((m): m is Message => !!m && typeof m.key === "string" && typeof m.text === "string" && (m.from === "reader" || m.from === "agent"))
        : [];
    } catch {
      return [];
    }
  }

  function keep(key: "open" | "draft", value: string): void {
    try {
      sessionStorage.setItem(`${scope}:${key}`, value);
    } catch {
      // Storage blocked: the box starts shut after a reload.
    }
  }

  function kept(key: "open" | "draft"): string {
    try {
      return sessionStorage.getItem(`${scope}:${key}`) ?? "";
    } catch {
      return "";
    }
  }

  function label(node: HTMLElement, icon: string, text: string): void {
    node.innerHTML = icon;
    const span = document.createElement("span");
    span.textContent = text;
    node.append(span);
  }

  function draw(): void {
    label(toggle, ICONS["message-circle"], unread ? `${t.open} (${unread})` : t.open!);
    toggle.setAttribute("aria-expanded", String(open));
    panel.setAttribute("aria-label", t.title!);
    title.textContent = t.title!;
    close.setAttribute("aria-label", bridge.dock.dataset.close ?? "");
    statusLine.textContent = t[status]!;
    statusLine.dataset.state = status;
    input.placeholder = t.placeholder!;
    input.setAttribute("aria-label", t.placeholder!);
    const reachable = live && status !== "stopped";
    send.innerHTML = ICONS.send;
    send.setAttribute("aria-label", t.send!);
    send.title = t.send!;
    send.hidden = !reachable;
    send.disabled = !input.value.trim();
    label(copyButton, ICONS.copy, t.copy!);
    // Sending still works when nobody listens; copying is the way to get an answer then.
    copyButton.hidden = reachable && status !== "away";
    copyButton.disabled = !input.value.trim() && !bridge.report();
    const waiting = reachable ? bridge.pending() : 0;
    attach.hidden = !waiting;
    attach.textContent = `${t.attach} (${waiting})`;
    actions.hidden = attach.hidden && copyButton.hidden;
    // The input grows with its text, up to the height the stylesheet allows.
    input.style.height = "auto";
    if (input.scrollHeight) input.style.height = `${input.scrollHeight + 2}px`;
  }

  const atBottom = (): boolean => log.scrollHeight - log.scrollTop - log.clientHeight < 48;
  function toBottom(): void {
    log.scrollTop = log.scrollHeight;
    latest.hidden = true;
  }

  /** One bubble. The reader's own sit on the right, the agent's on the left. */
  function bubble(from: Message["from"], who: string): { item: HTMLElement; text: HTMLElement; meta: HTMLElement } {
    const item = make("div", `nsx-chat-msg nsx-chat-msg--${from}`);
    const name = make("span", from === "reader" ? "sr-only" : "text-xs font-medium text-muted");
    name.textContent = who;
    const text = make("p", "nsx-chat-text");
    const meta = make("span", "nsx-chat-meta text-xs text-muted");
    item.append(name, text, meta);
    return { item, text, meta };
  }

  /** The bubbles on screen, by message, so that a growing reply changes in place. */
  const drawn = new Map<string, ReturnType<typeof bubble>>();
  function drawLog(): void {
    const follow = atBottom();
    const before = log.textContent;
    const rows: HTMLElement[] = [];
    const keys = new Set<string>();
    for (const m of messages) {
      const who = m.from !== "agent" ? t.you! : m.standIn ? t.copyAgent! : t.agent!;
      let row = drawn.get(m.key);
      if (!row) drawn.set(m.key, (row = bubble(m.from, who)));
      row.item.firstChild!.textContent = who;
      if (row.text.textContent !== m.text) row.text.textContent = m.text;
      // A screen reader reads the reply when it is complete, not piece by piece.
      row.item.setAttribute("aria-busy", String(!!m.streaming));
      row.item.classList.toggle("is-streaming", !!m.streaming);
      keys.add(m.key);
      rows.push(row.item);
    }
    for (const key of [...drawn.keys()]) if (!keys.has(key)) drawn.delete(key);
    if (outgoing) {
      const row = bubble("reader", t.you!);
      row.text.textContent = outgoing.text;
      row.meta.textContent = outgoing.failed ? t.notSent! : t.sending!;
      row.item.classList.add(outgoing.failed ? "is-failed" : "is-sending");
      rows.push(row.item);
    }
    const writing = (status === "working" || status === "answering") && messages.at(-1)?.from === "reader";
    if (writing) {
      const dots = make("div", "nsx-chat-msg nsx-chat-msg--agent nsx-chat-typing");
      const name = make("span", "sr-only");
      name.textContent = t.typing!;
      dots.append(name, make("i", ""), make("i", ""), make("i", ""));
      rows.push(dots);
    }
    if (!rows.length) {
      const none = make("p", "text-muted");
      none.textContent = t.empty!;
      rows.push(none);
    }
    // Move only what is out of place: a node that stays is not announced again.
    rows.forEach((node, i) => {
      if (log.children[i] !== node) log.insertBefore(node, log.children[i] ?? null);
    });
    while (log.children.length > rows.length) log.lastElementChild!.remove();
    // A reader who scrolled up stays there, and gets a button to the newest message.
    if (follow) toBottom();
    else if (log.textContent !== before) latest.hidden = false;
    latest.textContent = t.latest!;
  }

  function setOpen(next: boolean): void {
    open = next;
    keep("open", next ? "1" : "");
    panel.style.display = next ? "flex" : "none";
    if (next) {
      unread = 0;
      bridge.closeList();
    }
    draw();
    if (next) {
      drawLog();
      toBottom();
      draw();
      input.focus({ preventScroll: true });
    }
  }

  function fail(): void {
    statusLine.textContent = t.failed!;
  }

  async function submit(): Promise<void> {
    const text = input.value.trim();
    if (!text || send.disabled || send.hidden) return;
    outgoing = { text, failed: false };
    input.value = "";
    keep("draft", "");
    draw();
    drawLog();
    toBottom();
    try {
      await bridge.api("/api/chat", { method: "POST", body: JSON.stringify({ text }) });
      outgoing = null;
      await poll();
      toBottom();
    } catch {
      outgoing = { text, failed: true };
      // The words go back to the box, so that nothing is lost.
      if (!input.value) input.value = text;
      keep("draft", input.value);
      draw();
      drawLog();
      fail();
    }
  }

  async function copyOut(): Promise<void> {
    const ok = await copy([input.value.trim(), bridge.report()].filter(Boolean).join("\n\n"));
    label(copyButton, ICONS.copy, ok ? t.copied! : t.copyFailed!);
    window.setTimeout(draw, 1600);
  }

  function merge(state: State): void {
    const theirs: Message[] = state.messages
      .map((m) => ({ key: `${state.session}:${m.id}`, from: m.from, text: m.text, standIn: m.standIn, streaming: m.streaming }));
    const byKey = new Map(theirs.map((m) => [m.key, m]));
    const known = new Set(messages.map((m) => m.key));
    const fresh = theirs.filter((m) => !known.has(m.key));
    // A reply that was still being written grows, ends, or is withdrawn. Finished messages stay as they are.
    let changed = false;
    const kept = messages.flatMap((m) => {
      const now = byKey.get(m.key);
      if (!m.streaming) return [m];
      if (!now || now.text !== m.text || now.streaming !== m.streaming) changed = true;
      return now ? [now] : [];
    });
    const first = !seen;
    seen = true;
    if (!fresh.length && !changed) return;
    messages = [...kept, ...fresh].slice(-KEPT);
    try {
      localStorage.setItem(scope, JSON.stringify(messages));
    } catch {
      // Storage blocked: the messages live as long as the page.
    }
    const answers = fresh.filter((m) => m.from === "agent").length;
    if (answers && !open && !first) {
      unread += answers;
      setOpen(true);
    }
  }

  let timer = 0;
  let failures = 0;
  let session: string | null = null;
  async function poll(): Promise<void> {
    window.clearTimeout(timer);
    try {
      const state = await bridge.api<State>("/api/state", { method: "GET" });
      // A restarted server has a new token and refuses this page. Whoever accepts it with another session
      // is not the server that served the page.
      session ??= state.session;
      if (state.session !== session) {
        status = "stopped";
        draw();
        return;
      }
      failures = 0;
      const next = Number(state.version) || 0;
      if (version === null) version = next;
      else if (next !== version) {
        location.reload();
        return;
      }
      status = state.answering ? "answering" : state.listening ? "listening" : state.working ? "working" : state.standIn ? "standin" : "away";
      merge(state);
    } catch {
      status = "stopped";
      // Give up for good: a program that takes the port later must not get this page's requests.
      if (++failures >= 3) {
        draw();
        return;
      }
    }
    draw();
    if (open) drawLog();
    // Faster while a reply is being written, so that its words show as they come.
    const busy = status === "answering" || messages.some((m) => m.streaming);
    timer = window.setTimeout(() => void poll(), busy ? 250 : status === "working" ? 500 : 1000);
  }

  input.addEventListener("input", () => {
    keep("draft", input.value);
    draw();
  });
  log.addEventListener("scroll", () => {
    if (atBottom()) latest.hidden = true;
  }, { passive: true });
  input.addEventListener("keydown", (event) => {
    // Enter while an input method composes a letter (Vietnamese, CJK) belongs to that method.
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    void submit();
  });
  panel.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    setOpen(false);
    toggle.focus();
  });
  document.addEventListener("ns:lang", (event) => {
    const lang = (event as CustomEvent<{ lang: string }>).detail.lang;
    Object.assign(t, ui.byLang?.[lang]?.chat ?? {});
    draw();
    if (open) drawLog();
  });
  bridge.onList(() => {
    if (open) setOpen(false);
  });
  bridge.onChange(draw);

  input.value = kept("draft");
  if (kept("open")) setOpen(true);
  else draw();
  if (live) void poll();
}
