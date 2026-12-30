// Section toggles: which sections start open, which stay shut, and which have no toggle.
import { describe, expect, test } from "bun:test";
import { sectionCard } from "./core/ui.ts";
import { renderHowToReview } from "./templates/reviewer/how-to.ts";

const stateOf = (html: string) =>
  /<details class="disclosure nsx-fold" open>/.test(html) ? "open" : /<details class="disclosure nsx-fold">/.test(html) ? "shut" : "plain";

describe("section toggle", () => {
  test("plain summary and action sections have no toggle", () => {
    for (const id of ["background", "problem", "fix", "codeChanges", "plainTerms", "request", "questions", "verdict"])
      expect(stateOf(sectionCard(id, "T", "<p>x</p>"))).toBe("plain");
  });

  test("long and code-reader sections start shut, the plain story starts open", () => {
    for (const id of ["evidence", "featureTree", "graph", "research"])
      expect(stateOf(sectionCard(id, "T", "<p>x</p>"))).toBe("shut");
    for (const id of ["behavior", "endToEndFlows", "review"])
      expect(stateOf(sectionCard(id, "T", "<p>x</p>"))).toBe("open");
  });

  test("the heading is inside the summary and the content inside the body", () => {
    const html = sectionCard("graph", "Diagram", "<p>x</p>");
    expect(html).toMatch(/<summary[^>]*><h2 class="card__title text-lg">Diagram<\/h2><svg[^>]*disclosure__indicator[\s\S]*<\/summary>\s*<div[^>]*nsx-fold-body"><p>x<\/p><\/div>/);
  });

  test("a caller can drop the toggle", () => {
    expect(stateOf(sectionCard("evidence", "T", "", "", "", null))).toBe("plain");
  });

  test("a caller can override the default", () => {
    expect(stateOf(sectionCard("testResults", "T", "", "", "", true))).toBe("open");
  });
});

describe("how to review", () => {
  const page = [{ id: "sec-background", title: "Background" }, { id: "sec-behavior", title: "Behaviour" }, { id: "sec-testResults", title: "Tests" }];

  test("starts shut and names only the sections of the page", () => {
    const html = renderHowToReview(page, "en", true);
    expect(stateOf(html)).toBe("shut");
    expect(html).toContain('href="#sec-behavior"');
    expect(html).toContain('href="#sec-testResults"');
    expect(html).not.toContain("#sec-codeChanges");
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
