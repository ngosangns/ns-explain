// "I have read this piece": one tick per diff, kept in this browser, with a count of what is left.
// The two language tabs repeat every diff, so ticks are keyed by the place, not by the checkbox.

export function mountRead(): void {
  const boxes = [...document.querySelectorAll<HTMLInputElement>("input[data-nsx-read]")];
  if (!boxes.length) return;
  let name = location.pathname;
  try {
    name = JSON.parse(document.getElementById("nsx-ui")?.textContent ?? "{}").name ?? name;
  } catch {}
  const store = `nsx:${name}:read`;
  let read = new Set<string>();
  try {
    read = new Set(JSON.parse(localStorage.getItem(store) ?? "[]") as string[]);
  } catch {}
  const keys = new Set(boxes.map((box) => box.dataset.nsxRead!));

  const draw = (): void => {
    for (const box of boxes) box.checked = read.has(box.dataset.nsxRead!);
    const done = [...keys].filter((key) => read.has(key)).length;
    for (const count of document.querySelectorAll<HTMLElement>("[data-nsx-read-count]")) {
      count.textContent = (count.dataset.nsxReadCount ?? "").replace("{done}", String(done)).replace("{total}", String(keys.size));
      count.hidden = false;
    }
    // A tree item is done when every diff it leads to is ticked.
    for (const dialog of document.querySelectorAll<HTMLElement>("dialog.ft-changes")) {
      const own = [...dialog.querySelectorAll<HTMLElement>("[data-nsx-needs]")].flatMap((el) => JSON.parse(el.dataset.nsxNeeds!) as string[]);
      const trigger = document.querySelector(`.nsx-dlg-trigger[popovertarget="${dialog.id}"]`);
      trigger?.classList.toggle("nsx-read-done", own.length > 0 && own.every((key) => read.has(key)));
    }
  };
  for (const box of boxes)
    box.addEventListener("change", () => {
      if (box.checked) read.add(box.dataset.nsxRead!);
      else read.delete(box.dataset.nsxRead!);
      try {
        localStorage.setItem(store, JSON.stringify([...read]));
      } catch {}
      draw();
    });
  draw();
}
