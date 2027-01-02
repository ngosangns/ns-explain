// The one setting of the skill: the fact check is on unless a config file turns it off.
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadFactCheck } from "./config.ts";

const work = mkdtempSync(join(tmpdir(), "nsx-config-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));

function place(name: string, config?: string): string {
  const dir = join(work, name);
  mkdirSync(join(dir, ".ns-explain"), { recursive: true });
  if (config != null) writeFileSync(join(dir, ".ns-explain", "config.json"), config);
  return dir;
}

describe("fact check setting", () => {
  test("is on with no config file", async () => {
    expect(await loadFactCheck(place("repo1"), place("home1"))).toEqual({ on: true });
  });

  test("a user file turns it off, and the repository file wins", async () => {
    const home = place("home2", '{"factCheck": false}');
    expect((await loadFactCheck(place("repo2"), home)).on).toBe(false);
    expect((await loadFactCheck(place("repo3", '{"factCheck": true}'), home)).on).toBe(true);
  });

  test("a broken or wrong file leaves the default", async () => {
    expect((await loadFactCheck(place("repo4", "{"), place("home4", '{"factCheck": "no"}'))).on).toBe(true);
  });
});
