/** A part of "how the code works" for tests: a two-box diagram, with `text` under it. */
export const lens = (text: string) => ({
  nodes: [{ id: "a", label: "Button" }, { id: "b", label: "Store" }],
  edges: [{ from: "a", to: "b" }],
  text,
});
