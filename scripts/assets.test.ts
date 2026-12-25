// The committed vendor files must match what build-assets.ts makes from the pinned packages and the sources.
import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildAssets } from "../build-assets.ts";

const root = join(import.meta.dir, "..");

test("committed page assets are up to date (bun install, then bun run build:assets)", async () => {
  const stale: string[] = [];
  for (const [path, body] of await buildAssets()) {
    const file = join(root, path);
    if (!existsSync(file) || !readFileSync(file).equals(body)) stale.push(path);
  }
  expect(stale).toEqual([]);
}, 60_000);
