// Tests for the lens-diagram DSL checks. Run with `bun test`.
import { describe, expect, test } from "bun:test";
import { validateGraph } from "./core/graph.ts";
import type { GraphModel } from "./src/types.ts";

const base = (): GraphModel => ({
  nodes: [
    { id: "pkg", label: "orders", kind: "package", path: "orders/filter.ts", line: 1 },
    { id: "a", label: "A", parent: "pkg", path: "orders/filter.ts", line: 3 },
    { id: "b", label: "B", parent: "pkg", path: "orders/filter.ts", line: 5 },
  ],
  edges: [
    { id: "e1", source: "a", target: "b", label: "calls", path: "orders/filter.ts", line: 4 },
  ],
  flows: [{ id: "f", title: "Flow", steps: [{ target: "e1", note: "first" }] }],
});

describe("validateGraph", () => {
  test("a complete graph gives no warnings", () => {
    expect(validateGraph(base())).toEqual([]);
  });

  test("a missing graph warns", () => {
    expect(validateGraph(undefined)).toEqual(["graph is missing"]);
  });

  test("a package container needs path but not line; a child node needs both", () => {
    const g = base();
    const warnings = validateGraph({
      ...g,
      nodes: [
        { id: "pkg", label: "orders", kind: "package", path: "orders/filter.ts" },
        { id: "a", label: "A", parent: "pkg", path: "orders/filter.ts" },
        { id: "b", label: "B", path: "orders/filter.ts", line: 5 },
      ],
    });
    expect(warnings.some((w) => w.includes('node "pkg"'))).toBe(false);
    expect(warnings.some((w) => w.includes('node "a"') && w.includes("missing line"))).toBe(true);
  });

  test("missing path and missing line warn for nodes and edges", () => {
    const warnings = validateGraph({
      nodes: [{ id: "a", label: "A" }],
      edges: [{ id: "e1", source: "a", target: "a" }],
      flows: [],
    });
    const text = warnings.join("\n");
    expect(text).toContain('node "a": missing path');
    expect(text).toContain('node "a": missing line');
    expect(text).toContain('edge "e1": missing path');
    expect(text).toContain('edge "e1": missing line');
  });

  test("duplicate node ids and edge ids that collide with node ids warn", () => {
    const warnings = validateGraph({
      nodes: [
        { id: "a", label: "A", path: "x.ts", line: 1 },
        { id: "a", label: "A2", path: "x.ts", line: 2 },
      ],
      edges: [{ id: "a", source: "a", target: "a", path: "x.ts", line: 1 }],
      flows: [],
    });
    expect(warnings.some((w) => w.includes('duplicate node id "a"'))).toBe(true);
    expect(warnings.some((w) => w.includes('duplicate element id "a"'))).toBe(true);
  });

  test("a node without an id warns", () => {
    const warnings = validateGraph({
      nodes: [{ id: "", label: "A", path: "x.ts", line: 1 }],
      edges: [],
      flows: [],
    });
    expect(warnings).toContain("node without id");
  });

  test("edges that point at a missing node and flow targets that do not exist warn", () => {
    const g = base();
    const warnings = validateGraph({
      ...g,
      edges: [{ id: "e1", source: "a", target: "ghost", path: "x.ts", line: 1 }],
      flows: [
        { id: "f1", title: "Empty", steps: [] },
        { id: "f2", title: "Bad", steps: [{ target: "nope", note: "x" }] },
      ],
    });
    const text = warnings.join("\n");
    expect(text).toContain('edge "e1" target "ghost" is not a node');
    expect(text).toContain('flow "f1": no steps');
    expect(text).toContain('flow "f2" step target "nope" not found');
  });
});
