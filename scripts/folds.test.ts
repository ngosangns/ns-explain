// Section toggles: which sections start open, which stay shut, and which have no toggle.
import { describe, expect, test } from "bun:test";
import { pageTabs, sectionCard } from "./core/ui.ts";
import { renderHowToReview } from "./templates/reviewer/how-to.ts";

const stateOf = (html: string) =>
  /<details class="disclosure nsx-fold" open>/.test(html) ? "open" : /<details class="disclosure nsx-fold">/.test(html) ? "shut" : "plain";

describe("section toggle", () => {
  test("plain summary and action sections have no toggle", () => {
    for (const id of ["overview", "behavior", "featureTree", "review", "request", "questions", "verdict"])
      expect(stateOf(sectionCard(id, "T", "<p>x</p>"))).toBe("plain");
  });

  test("every section with a toggle starts shut", () => {
    for (const id of ["terms", "evidence", "graph", "research", "endToEndFlows", "testResults", "goals", "plan"])
      expect(stateOf(sectionCard(id, "T", "<p>x</p>"))).toBe("shut");
  });

  test("the heading is inside the summary and the content inside the body", () => {
    const html = sectionCard("graph", "Diagram", "<p>x</p>");
    expect(html).toMatch(/<summary[^>]*><h2 class="card__title text-lg">Diagram<\/h2><svg[^>]*disclosure__indicator[\s\S]*<\/summary>\s*<div[^>]*nsx-fold-body"><p>x<\/p><\/div>/);
  });

  test("a caller can drop the toggle", () => {
    expect(stateOf(sectionCard("evidence", "T", "", "", "", false))).toBe("plain");
  });
});

describe("how to review", () => {
  const page = [{ id: "sec-background", title: "Background" }, { id: "sec-behavior", title: "Behaviour" }, { id: "sec-testResults", title: "Tests" }];

  test("starts shut and names only the sections of the page", () => {
    const html = renderHowToReview(page, "en", true);
    expect(stateOf(html)).toBe("shut");
    expect(html).toContain('href="#sec-behavior"');
    expect(html).toContain('href="#sec-testResults"');
    expect(html).not.toContain("#sec-featureTree");
    expect(html).toContain("Send to agent");
    expect(html).not.toContain("This page has no test results");
  });

  test("follows the page language and says when tests are missing", () => {
    const html = renderHowToReview([], "vi", true);
    expect(html).toContain("Cách review");
    expect(html).toContain("Gửi cho agent");
    expect(html).toContain("Trang này không có kết quả test");
    expect(renderHowToReview([], "vi", false)).not.toContain("không có kết quả test");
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
