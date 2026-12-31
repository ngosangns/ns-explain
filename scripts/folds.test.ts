// Page sections, the page tabs, and the "How to review" list.
import { describe, expect, test } from "bun:test";
import { pageTabs, sectionCard } from "./core/ui.ts";
import { renderHowToReview } from "./templates/reviewer/how-to.ts";
import { L10N } from "./templates/reviewer/l10n.ts";

describe("page sections", () => {
  test("no section has a toggle", () => {
    for (const id of ["terms", "evidence", "graph", "research", "endToEndFlows", "testResults", "goals", "plan"]) {
      const html = sectionCard(id, "Title", "<p>x</p>");
      expect(html).not.toContain("<details");
      expect(html).toContain('<h2 class="card__title text-lg">Title</h2>');
    }
  });
});

describe("how to review", () => {
  const render = (raw: unknown, warnings: string[] = []) => renderHowToReview(raw, {
    t: L10N.en, lang: "en", warnings, flows: [], hunkRefs: [{ path: "a.ts", line: 3 }], hasProblem: true, hasFix: true,
    sections: '<section id="sec-evidence"></section>',
  });

  test("lists what the manifest says to check, each with its result and place", () => {
    const warnings: string[] = [];
    const html = render([
      { check: "Open a list of 60 orders.", expect: "50 rows and a next button.", at: "hunk:a.ts:3" },
      { check: "Read the two run results.", expect: "All pass.", at: "evidence" },
    ], warnings);
    expect(warnings).toEqual([]);
    expect(html).toContain("Open a list of 60 orders.");
    expect(html).toContain("50 rows and a next button.");
    expect(html).toContain('href="#nsx-hunk-a-ts-3"');
    expect(html).toContain('href="#sec-evidence"');
  });

  test("adds nothing of its own, and warns about an item that points nowhere or says no result", () => {
    expect(render(undefined)).toBe("");
    const warnings: string[] = [];
    render([{ check: "Look.", at: "testResults" }], warnings);
    expect(warnings.join("\n")).toContain("howToReview[0]: missing expect");
    expect(warnings.join("\n")).toContain('at "testResults" names no place on this page');
  });
});

describe("page tabs", () => {
  test("wraps each non-empty tab in a page block and lists it", () => {
    const { sections, nav } = pageTabs([
      { id: "overview", title: "Overview", html: "<p>a</p>" },
      { id: "checks", title: "Checks", html: "" },
    ]);
    expect(nav).toEqual([{ id: "overview", title: "Overview" }]);
    expect(sections).toContain('id="page-overview"');
    expect(sections).not.toContain("page-checks");
  });
});
