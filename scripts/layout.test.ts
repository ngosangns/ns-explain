// Opens a rendered page in a real browser at phone and desktop widths and reports what spills sideways.
// Skipped when no Chrome or Chromium is installed (set CHROME_PATH to point at one). Run with `bun test`.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const CLI = join(import.meta.dir, "ns-explain.ts");
const CHROME = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].find((path) => path && existsSync(path));
const WIDTHS = [390, 1280];

/** Runs in the page: every tab, then every change dialog. A diff and a code block may scroll; nothing else may. */
const MEASURE = `(async () => {
  const found = new Set();
  const frame = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  const name = (el) => el.tagName.toLowerCase() + (typeof el.className === "string" && el.className ? "." + el.className.trim().split(/\\s+/)[0] : "");
  const spills = (root, edge, where) => {
    for (const el of root.querySelectorAll("*")) {
      const box = el.getBoundingClientRect();
      if (!box.width || box.right <= edge + 1) continue;
      let up = el.parentElement;
      while (up && up !== root && getComputedStyle(up).overflowX === "visible") up = up.parentElement;
      if (!up || up === root) found.add(where + " " + name(el));
    }
  };
  const page = (where) => {
    const width = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > width) found.add(where + " page");
    spills(document.body, width, where);
  };
  const tabs = [...document.querySelectorAll('[role="tab"]')].filter((tab) => !tab.closest("dialog"));
  for (const fold of document.querySelectorAll("details")) fold.open = true;
  page("start");
  for (const [i, tab] of tabs.entries()) {
    tab.click();
    await frame();
    page("tab " + i);
  }
  for (const [i, dialog] of [...document.querySelectorAll("dialog.ft-changes")].entries()) {
    dialog.showModal();
    await frame();
    const body = dialog.querySelector(".nsx-dlg-body") ?? dialog;
    if (body.scrollWidth > body.clientWidth) found.add("dialog " + i + " body");
    spills(body, body.getBoundingClientRect().right, "dialog " + i);
    dialog.close();
  }
  const dialogs = document.querySelectorAll("dialog.ft-changes").length;
  return { spills: [...found], tabs: tabs.length, dialogs };
})()`;

let work = "";
let browser: ReturnType<typeof Bun.spawn> | undefined;
let socket: WebSocket | undefined;
let lastId = 0;
const waiting = new Map<number, (message: { result?: any; error?: { message: string } }) => void>();

function send(method: string, params: object = {}, sessionId?: string): Promise<any> {
  const id = ++lastId;
  socket!.send(JSON.stringify({ id, method, params, sessionId }));
  return new Promise((done, fail) =>
    waiting.set(id, (m) => (m.error ? fail(new Error(`${method}: ${m.error.message}`)) : done(m.result))));
}

beforeAll(async () => {
  if (!CHROME) return;
  work = mkdtempSync(join(tmpdir(), "nsx-layout-"));
  const profile = join(work, "profile");
  browser = Bun.spawn(
    [CHROME, "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
      "--no-first-run", "--no-sandbox", "--disable-gpu", "about:blank"],
    { stdout: "ignore", stderr: "ignore" },
  );
  // Chrome writes the port it chose and the socket path here once it listens.
  const portFile = join(profile, "DevToolsActivePort");
  let lines: string[] = [];
  for (let i = 0; i < 200 && lines.length < 2; i++) {
    await Bun.sleep(100);
    if (existsSync(portFile)) lines = readFileSync(portFile, "utf8").trim().split("\n");
  }
  if (lines.length < 2) throw new Error("the browser did not start");
  socket = new WebSocket(`ws://127.0.0.1:${lines[0]}${lines[1]}`);
  socket.onmessage = (event) => {
    const message = JSON.parse(String(event.data));
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
  };
  await new Promise((done, fail) => {
    socket!.onopen = done;
    socket!.onerror = fail;
  });
}, 30_000);

afterAll(async () => {
  socket?.close();
  browser?.kill();
  await browser?.exited;
  if (work) rmSync(work, { recursive: true, force: true, maxRetries: 5 });
});

/** A page with the content most likely to spill: a long path, a long code line, a wide table, a long word. */
function samplePage(): string {
  const dir = join(work, "sample");
  mkdirSync(join(dir, ".ns-explain"), { recursive: true });
  const path = `packages/${"a-very-long-package-name/".repeat(5)}src/${"LongComponentName".repeat(4)}.ts`;
  const line = `const value = ${"callSomething(anotherThing) + ".repeat(20)}0;`;
  const head = Array.from({ length: 9 }, (_, i) => `<th>Column number ${i}</th>`).join("");
  const cells = Array.from({ length: 9 }, (_, i) => `<td><code>some_long_identifier_${i}</code></td>`).join("");
  const manifest = {
    title: "A change to the list of orders on the orders page",
    oneLiner: `The page reads ${"pageSize".repeat(12)} now.`,
    lang: "en",
    graph: { nodes: [], edges: [], flows: [] },
    background: {
      product: `<p>The orders page.</p><table><tr>${head}</tr><tr>${cells}</tr></table>`,
      users: "Staff who handle orders use it.", area: path, problem: line,
    },
    featureTree: [{
      label: "Orders",
      children: [{
        label: "Page size",
        changes: [{
          kind: "modified", old: "Ten rows.", new: "Fifty rows.",
          behavior: { cases: [{ trigger: "Open the page.", beforeState: "unknown", after: line }] },
          hunks: [{
            path, line: 1, diff: `@@ -1 +1 @@\n-const value = 0;\n+${line}`, explain: line,
            notes: [{ line: 1, text: line }],
          }],
        }],
      }],
    }],
    lenses: {
      behavioral: {
        nodes: [
          { id: "a", label: "LongComponentName".repeat(6), note: line, kind: "added", path, line: 1 },
          ...["b", "c", "d"].map((id) => ({ id, label: `Step ${id}`, note: line })),
        ],
        edges: ["b", "c", "d"].map((to) => ({ from: "a", to, label: "pageSize".repeat(12) })),
        text: `<p>${line}</p>`,
      },
    },
    quiz: [{ ask: line, choices: [line, "pageSize".repeat(30)], correct: 0, why: line, chapter: 0 }],
  };
  writeFileSync(join(dir, ".ns-explain", "r.json"), JSON.stringify(manifest));
  const run = Bun.spawnSync(["bun", CLI, "render", ".ns-explain/r.json"], { cwd: dir, stdout: "pipe", stderr: "pipe" });
  if (run.exitCode !== 0) throw new Error(run.stderr.toString());
  return readFileSync(join(dir, ".ns-explain", "r.html"), "utf8");
}

async function measure(html: string, width: number): Promise<{ spills: string[]; tabs: number; dialogs: number }> {
  const file = join(work, `page-${++lastId}.html`);
  writeFileSync(file, html);
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);
  await send("Page.navigate", { url: pathToFileURL(file).href }, sessionId);
  const evaluate = async (expression: string) =>
    (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId)).result.value;
  for (let i = 0; i < 100 && (await evaluate("document.readyState + location.protocol")) !== "completefile:"; i++)
    await Bun.sleep(100);
  const measured = await evaluate(MEASURE);
  await send("Target.closeTarget", { targetId });
  return measured;
}

describe.skipIf(!CHROME)("a page fits the window", () => {
  for (const width of WIDTHS) {
    test(`nothing spills sideways at ${width}px`, async () => {
      const { spills, tabs, dialogs } = await measure(samplePage(), width);
      // Nothing was measured if the page's own scripts did not draw its tabs and dialogs.
      expect(tabs).toBeGreaterThan(1);
      expect(dialogs).toBeGreaterThan(0);
      expect(spills).toEqual([]);
    }, 60_000);
  }

  test("a block that is too wide is reported", async () => {
    const wide = samplePage().replace("</main>", '<div class="too-wide" style="width:2000px">x</div></main>');
    expect((await measure(wide, 390)).spills.join("\n")).toContain("div.too-wide");
  }, 60_000);
});
