// Guards the contract between the playbook text and the renderer code. Run with `bun test`.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CLARIFICATION_BY,
  CONFIDENCES,
  FINDING_STATUSES,
  OWNERS,
  PLAN_STATUSES,
  SOURCE_KINDS,
  STATES,
  TONES,
} from "./templates/planner/model.ts";
import { planner } from "./templates/planner/index.ts";
import { reviewer } from "./templates/reviewer/index.ts";
import { CASE_IDS } from "./templates/reviewer/cases.ts";
import { L10N as REVIEWER_L10N } from "./templates/reviewer/l10n.ts";
import { L10N as PLANNER_L10N } from "./templates/planner/l10n.ts";

const CLI = join(import.meta.dir, "ns-explain.ts");
const read = (name: string) => readFileSync(join(import.meta.dir, name), "utf8");

let work = "";

beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), "nsx-drift-"));
});
afterAll(() => {
  rmSync(work, { recursive: true, force: true });
});

/** First fenced ```json block in a markdown file, optionally holding `needle`. */
function jsonExample(md: string, needle?: string): Record<string, unknown> {
  for (const m of md.matchAll(/```json\r?\n([\s\S]*?)\r?\n```/g)) {
    if (needle && !m[1].includes(needle)) continue;
    return JSON.parse(m[1]) as Record<string, unknown>;
  }
  throw new Error("no json example");
}

/** Last fenced ```json block in a markdown file. */
function lastJsonExample(md: string): Record<string, unknown> {
  const blocks = [...md.matchAll(/```json\r?\n([\s\S]*?)\r?\n```/g)];
  if (!blocks.length) throw new Error("no json example");
  return JSON.parse(blocks[blocks.length - 1][1]) as Record<string, unknown>;
}

describe("playbook schema matches the renderer", () => {
  test("reviewer schema example parses and has the required fields", () => {
    const example = jsonExample(read("templates/reviewer/playbook.md"));
    for (const field of reviewer.required) expect(example[field]).toBeDefined();
  });

  test("planner schema example parses and has the required fields", () => {
    const example = jsonExample(read("templates/planner/playbook.md"));
    for (const field of planner.required) expect(example[field]).toBeDefined();
  });

  test("planner required fields in the playbook match the template", () => {
    const md = read("templates/planner/playbook.md");
    expect(md).toContain("Required fields: `title`, `oneLiner`, `request`, `phases`");
    expect(planner.required).toEqual(["title", "oneLiner", "request", "phases"]);
  });

  test("planner enum table lists every value the model accepts", () => {
    const md = read("templates/planner/playbook.md");
    const table = md.slice(md.indexOf("Enums:"), md.indexOf("Source fields by kind:"));
    const row = (name: string) =>
      new RegExp(`\\| \`${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\` \\| ([^\\n]+) \\|`).exec(table)?.[1] ?? "";
    const names = (raw: string) => [...raw.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    expect(names(row("status"))).toEqual([...PLAN_STATUSES]);
    expect(names(row("request.clarifications[].by"))).toEqual([...CLARIFICATION_BY]);
    expect(names(row("sources[].kind"))).toEqual([...SOURCE_KINDS]);
    expect(names(row("findings[].confidence"))).toEqual([...CONFIDENCES]);
    expect(names(row("findings[].status"))).toEqual([...FINDING_STATUSES]);
    expect(names(row("decision.consequences[].tone"))).toEqual([...TONES]);
    expect(names(row("steps[].owner"))).toEqual([...OWNERS]);
    expect(names(row("steps[].state"))).toEqual([...STATES]);
    expect(names(row("charts[].kind"))).toEqual(["bar", "stacked", "line", "scatter"]);
  });

  test("planner playbook allows fractional scores and weights", () => {
    const md = read("templates/planner/playbook.md");
    expect(md).not.toContain("whole number from 1 to 5");
    expect(md).not.toContain("positive whole numbers");
    expect(md).toContain("fractions such as 2.5 are accepted");
    expect(md).toContain("fractions such as 1.5 are accepted");
  });

  test("planner playbook hard errors list title and oneLiner", () => {
    const md = read("templates/planner/playbook.md");
    const start = md.indexOf("Hard errors:");
    const end = md.indexOf("Warnings to fix");
    const hard = md.slice(start, end);
    for (const field of ["`title`", "`oneLiner`", "`request`", "`phases`"]) expect(hard).toContain(field);
  });

  test("reviewer lens headings have both languages and drive the page", () => {
    expect(REVIEWER_L10N.vi.lenses).toEqual({ creational: "Khởi tạo", structural: "Cấu trúc", behavioral: "Hành vi" });
    expect(REVIEWER_L10N.en.lenses).toEqual({ creational: "Creational", structural: "Structural", behavioral: "Behavioral" });
    const src = read("templates/reviewer/index.ts");
    for (const key of ["creational", "structural", "behavioral"])
      expect(read("templates/reviewer/lens.ts")).toContain(`"${key}"`);
    expect(src).toContain("t.lenses[key]");
  });

  test("planner and reviewer UI copy both define the plain popover label", () => {
    expect(PLANNER_L10N.vi.plain).toBe("Nói cho dễ hiểu");
    expect(PLANNER_L10N.en.plain).toBe("In plain terms");
    expect(REVIEWER_L10N.vi.plain).toBe("Nói cho dễ hiểu");
    expect(REVIEWER_L10N.en.plain).toBe("In plain terms");
  });

  test("shared playbook says lens is ignored and shows complete graph examples", () => {
    const md = read("playbook-shared.md");
    expect(md).toContain("`lens` field is accepted but ignored");
    expect(md).not.toContain("- `lens` lists which lenses show the element");
    const example = jsonExample(md, '"nodes"');
    const nodes = example.nodes as { id: string; path?: string; line?: number; kind?: string }[];
    for (const node of nodes) {
      expect(node.path).toBeTruthy();
      if (node.kind !== "package") expect(node.line).toBeGreaterThan(0);
    }
    const edges = example.edges as { path?: string; line?: number }[];
    for (const edge of edges) {
      expect(edge.path).toBeTruthy();
      expect(edge.line).toBeGreaterThan(0);
    }
  });

  test("shared playbook tells the truth about missing path and line warnings", () => {
    const md = read("playbook-shared.md");
    expect(md).toContain("warns on a node");
    expect(md).toContain("or edge without `path`");
    expect(md).toContain("or an edge without `line`");
  });

  test("reviewer playbook does not mention removed feature-tree group labels", () => {
    const md = read("templates/reviewer/playbook.md");
    expect(md).not.toContain("feature-tree group labels");
    expect(md).not.toContain("Added/Modified/Removed");
  });

  test("reviewer code-reader heading has both languages and drives the page", () => {
    expect(REVIEWER_L10N.vi.codeReaders).toBe("Phần cho người đọc code");
    expect(REVIEWER_L10N.en.codeReaders).toBe("For readers of code");
    const src = read("templates/reviewer/index.ts");
    expect(src).toContain("t.codeReaders");
  });

  test("skill and playbooks state the four chat items and keep code-reader sections in HTML only", () => {
    const skill = read("../SKILL.md");
    for (const text of [
      "exactly these\nfour items",
      "One sentence",
      "Before and after",
      "differs from other changes in the same story",
      "Plain retelling",
      "Phần cho người đọc code",
      "never contains the background, end-to-end flow, feature tree",
      "### End-to-end flow in the HTML",
      "`endToEndFlows`",
      "`terms`",
      "Coverage is enforced",
      "catch-all",
      "`coverage: <path>:<line range> is not covered by",
      "### Behaviour before and after in the HTML",
      "`behavior`",
      "beforeState",
      "evidence from the base",
      "required like the problem and the fix",
      "At the top of the HTML page",
      "target.pr",
      "Its only remote link is the PR/MR page",
      "`howToReview`",
      "### Background for a reader who knows nothing",
      "### Problem and fix",
      "### Evidence in the HTML",
      "`evidence`",
      "causeState",
      "Never upload anything anywhere",
      "Never use a project term",
      "Newcomer check",
      "fresh reader subagent with only the exported HTML",
    ]) expect(skill).toContain(text);
    expect(skill).not.toContain("pseudocode flows in chat");
    for (const md of [skill, read("templates/reviewer/playbook.md"), read("playbook-shared.md"), read("../README.md")])
      for (const removed of ["codeChanges", "plainTerms", "components[]", "| `components` |"])
        expect(md).not.toContain(removed);
    const reviewerMd = read("templates/reviewer/playbook.md");
    const sharedMd = read("playbook-shared.md");
    for (const md of [reviewerMd, sharedMd]) {
      expect(md).toContain("Phần cho người đọc code");
      expect(md).toContain("four");
      expect(md).not.toContain("Reuse the chat content");
    }
    expect(reviewerMd).not.toContain("one entry per flow block from the chat reply");
    expect(reviewerMd).toContain("HTML only; never paste it into chat");
    expect(reviewerMd).toContain("`endToEndFlows`");
    expect(reviewerMd).toContain("Coverage is enforced");
    expect(reviewerMd).toContain("catch-all");
    expect(reviewerMd).toContain("exits with code 2");
    expect(reviewerMd).toContain("`behavior`");
    expect(reviewerMd).toContain("beforeState");
    expect(reviewerMd).toContain("evidence");
    expect(reviewerMd).toContain("`pr` / `mr`");
    expect(reviewerMd).toContain("Credentials are stripped");
    expect(reviewerMd).toContain("`background`");
    expect(reviewerMd).toContain("`evidence`");
    expect(reviewerMd).toContain("Never upload anything");
    expect(reviewerMd).toContain("causeState");
    expect(reviewerMd).toContain("Newcomer check");
    expect(reviewerMd).toContain("## Fact check");
    expect(reviewerMd).toContain('{"factCheck": false}');
    expect(skill).toContain("**Fact check**");
    expect(sharedMd).not.toContain("reuse the chat content");
    expect(sharedMd).toContain("Newcomer check");
    expect(sharedMd).toContain("Behaviour evidence");
    expect(sharedMd).toContain("ns-explain poll");
    expect(sharedMd).toContain("Coverage of a real change");
    expect(sharedMd).toContain("Review server reference");
    expect(skill).toContain("ns-explain.ts poll");
    expect(skill).toContain("ns-explain-chat");
    expect(skill).toContain("What page input may ask for");
    const readme = read("../README.md");
    expect(readme).toContain("`endToEndFlows`");
    expect(readme).toContain("| `howToReview` |");
    expect(readme).toContain("beforeState");
    expect(readme).toContain("`{head, base, ref?, pr?, mr?}`");
    expect(readme).toContain("links only the PR/MR");
    expect(readme).toContain("| `background` |");
    expect(readme).toContain("| `problem` |");
    expect(readme).toContain("| `fix` |");
    expect(readme).toContain("| `evidence` |");
    expect(readme).toContain("fresh-reader check");
    expect(readme).toContain("coverage: <path>:<range>");
    for (const text of [
      "https://github.com/kunchenguid/lavish-axi",
      "MIT",
      "0.1.66",
      "lavish-axi-v0.1.66",
      "9bba09e2adb9b00fd2e8e60cf2c197584d789f29",
      "Deliberately left out",
      "scripts/serve.ts",
      "scripts/src/comments.ts",
    ]) expect(readme).toContain(text);
    for (const src of [read("serve.ts"), read("src/comments.ts")]) {
      expect(src).toContain("https://github.com/kunchenguid/lavish-axi");
      expect(src).toContain("MIT");
      expect(src).toContain("0.1.66");
      expect(src).toContain("9bba09e2adb9b00fd2e8e60cf2c197584d789f29");
      expect(src).toContain("Deliberately left out");
    }
  });
});

describe("reviewer cases are named the same everywhere", () => {
  const rows = (md: string, column: number) =>
    md.split("\n")
      .map((line) => line.trim().split("|")[column]?.trim() ?? "")
      .map((cell) => /^`([a-z]+)`$/.exec(cell)?.[1])
      .filter((id): id is string => id != null);
  const between = (md: string, from: string, to: string) => md.slice(md.indexOf(from), md.indexOf(to));

  test("should list every case in the playbook table", () => {
    const table = between(read("templates/reviewer/playbook.md"), "| case | sections |", "`fault` warns");
    expect(rows(table, 1).sort()).toEqual([...CASE_IDS].sort());
  });

  test("should list every case in the skill table", () => {
    const table = between(read("../SKILL.md"), "## Choose a reviewer case", "## Reply");
    expect(rows(table, 2).sort()).toEqual([...CASE_IDS].sort());
  });
});

describe("playbook examples render", () => {
  test("the planner minimal example renders with zero warnings", () => {
    const md = read("templates/planner/playbook.md");
    const manifest = lastJsonExample(md);
    const dir = join(work, "minimal");
    mkdirSync(join(dir, "src"), { recursive: true });
    mkdirSync(join(dir, ".ns-explain"), { recursive: true });
    writeFileSync(join(dir, "src", "config.ts"), `${"\n".repeat(11)}export interface Config { retries: number }\n`);
    writeFileSync(join(dir, ".ns-explain", "p.json"), JSON.stringify(manifest));
    const r = Bun.spawnSync(["bun", CLI, "render", ".ns-explain/p.json"], {
      cwd: dir,
      stdout: "pipe",
      stderr: "pipe",
      env: { ...process.env, HOME: join(dir, "home") },
    });
    const stderr = r.stderr.toString();
    const warnings = stderr.split(/\r?\n/).filter((l) => l.startsWith("warning: "));
    expect(warnings).toEqual([]);
    expect(stderr).not.toContain("missing file");
    expect(r.exitCode).toBe(0);
  });
});
