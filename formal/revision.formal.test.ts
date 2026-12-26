// Property tests for the previous-render diff: equal manifests give nothing, own keys of objects
// (including names inherited from Object.prototype) are compared, and id arrays pair by id.
// Run with `bun test formal`.
import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { diffManifests, loadPrevious, savePrevious } from "../scripts/core/revision.ts";

const WEIRD_KEYS = [
  "a", "b", "title", "constructor", "toString", "valueOf", "hasOwnProperty",
  "isPrototypeOf", "propertyIsEnumerable", "toLocaleString", "__proto__",
];
const keyArb = fc.constantFrom(...WEIRD_KEYS);

function ownObject(entries: [string, unknown][]): Record<string, unknown> {
  // JSON.parse creates own properties even for "__proto__" and "constructor".
  const o: Record<string, unknown> = {};
  for (const [k, v] of entries) {
    Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
  }
  return o;
}

const jsonArb = fc.jsonValue({ maxDepth: 3 }).map((v) => JSON.parse(JSON.stringify(v)));

const objectArb = fc
  .array(fc.tuple(keyArb, jsonArb), { maxLength: 5 })
  .map((pairs) => {
    const seen = new Map<string, unknown>();
    for (const [k, v] of pairs) seen.set(k, v);
    return ownObject([...seen.entries()]);
  });

/** Reference diff following the documented shape of revision.ts without using `in`. */
function reference(prev: unknown, next: unknown): string[] {
  const out: string[] = [];
  const isRec = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);
  const json = (v: unknown) => JSON.stringify(v);
  const walk = (a: unknown, b: unknown, path: string) => {
    if (isRec(a) && isRec(b)) {
      const keys = [...Object.keys(b), ...Object.keys(a).filter((k) => !Object.hasOwn(b, k))];
      for (const k of keys) {
        const p = path === "" ? k : `${path}.${k}`;
        const hasA = Object.hasOwn(a, k);
        const hasB = Object.hasOwn(b, k);
        if (hasA && !hasB) out.push(`${p} removed`);
        else if (!hasA && hasB) out.push(`${p} added`);
        else walk(a[k], b[k], p);
      }
      return;
    }
    if (Array.isArray(a) && Array.isArray(b)) {
      const ids = (list: unknown[]) =>
        list.length > 0 && list.every((x) => isRec(x) && typeof x.id === "string" && x.id !== "");
      if (ids(a) && ids(b)) {
        const am = new Map(a.map((x) => [(x as Record<string, unknown>).id as string, x]));
        const bm = new Map(b.map((x) => [(x as Record<string, unknown>).id as string, x]));
        const order = [...bm.keys(), ...[...am.keys()].filter((id) => !bm.has(id))];
        for (const id of order) {
          const p = `${path}[${id}]`;
          if (am.has(id) && !bm.has(id)) out.push(`${p} removed`);
          else if (!am.has(id) && bm.has(id)) out.push(`${p} added`);
          else walk(am.get(id), bm.get(id), p);
        }
        return;
      }
      const n = Math.max(a.length, b.length);
      for (let i = 0; i < n; i++) {
        const p = `${path}[${i}]`;
        if (i < a.length && i >= b.length) out.push(`${p} removed`);
        else if (i >= a.length && i < b.length) out.push(`${p} added`);
        else walk(a[i], b[i], p);
      }
      return;
    }
    if (json(a) !== json(b)) out.push(`${path} changed`);
  };
  walk(prev, next, "");
  return out;
}

const brief = (changes: ReturnType<typeof diffManifests>) =>
  changes.map((c) => `${c.path} ${c.kind}`).sort();

describe("diffManifests properties", () => {
  test("equal values always give no change", () => {
    fc.assert(
      fc.property(jsonArb, (v) => {
        expect(diffManifests(v, v)).toEqual([]);
      }),
    );
  });

  test("random objects match the reference diff, including Object.prototype key names", () => {
    fc.assert(
      fc.property(objectArb, objectArb, (prev, next) => {
        expect(brief(diffManifests(prev, next))).toEqual(reference(prev, next).sort());
      }),
    );
  });

  test("removing an own field named like an Object.prototype member is reported", () => {
    for (const key of WEIRD_KEYS) {
      if (key === "__proto__") continue;
      const prev = ownObject([[key, "value"]]);
      expect(brief(diffManifests(prev, {}))).toEqual([`${key} removed`]);
      expect(brief(diffManifests({}, prev))).toEqual([`${key} added`]);
      expect(brief(diffManifests(prev, ownObject([[key, "other"]])))).toEqual([`${key} changed`]);
    }
  });

  test("a __proto__ key coming from JSON is an ordinary data field", () => {
    const prev = JSON.parse('{"__proto__":"value"}') as unknown;
    const next = JSON.parse("{}") as unknown;
    expect(brief(diffManifests(prev, next))).toEqual(["__proto__ removed"]);
  });

  test("id arrays pair by id and ignore a reorder", () => {
    const a = { items: [{ id: "x", n: 1 }, { id: "y", n: 2 }] };
    const b = { items: [{ id: "y", n: 2 }, { id: "x", n: 1 }, { id: "z", n: 3 }] };
    expect(diffManifests(a, b)).toEqual([
      { path: "items[z]", kind: "added", after: '{"id":"z","n":3}' },
    ]);
  });

  test("saving and loading the previous manifest round-trips through the real files", async () => {
    const dir = mkdtempSync(join(tmpdir(), "nsx-rev-"));
    try {
      const value = { title: "T", list: [1, { a: "b" }], nested: { constructor: "c" } };
      await savePrevious(dir, "demo", value);
      expect(await loadPrevious(dir, "demo")).toEqual(value);
      await savePrevious(dir, "broken", "not an object");
      writeFileSync(join(dir, ".history", "bad.prev.json"), "{not json");
      expect(await loadPrevious(dir, "bad")).toBeNull();
      expect(await loadPrevious(dir, "missing")).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
