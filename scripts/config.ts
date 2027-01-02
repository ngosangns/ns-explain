// Settings of the skill. Two layers; the repository file wins over the user file:
//   user  ~/.ns-explain/config.json
//   repo  <repo root>/.ns-explain/config.json
// The one setting is {"factCheck": false}, which turns the fact check of an explanation off.
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { findRepoRoot } from "./glossary.ts";

export interface FactCheckSetting {
  on: boolean;
  /** The file that decided; absent for the default. */
  from?: string;
}

export async function loadFactCheck(cwd = process.cwd(), home = homedir()): Promise<FactCheckSetting> {
  let setting: FactCheckSetting = { on: true };
  for (const path of [join(home, ".ns-explain", "config.json"), join(findRepoRoot(cwd), ".ns-explain", "config.json")]) {
    let data: unknown;
    try {
      data = JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, ""));
    } catch (e) {
      if (!(e instanceof Error && "code" in e && e.code === "ENOENT"))
        console.error(`warning: ${path}: cannot read (${e instanceof Error ? e.message : String(e)})`);
      continue;
    }
    const value = (data as { factCheck?: unknown } | null)?.factCheck;
    if (typeof value === "boolean") setting = { on: value, from: path };
    else if (value !== undefined) console.error(`warning: ${path}: "factCheck" must be true or false`);
  }
  return setting;
}

/** The line `playbook reviewer` prints, so the agent does not read the files itself. */
export async function factCheckBlock(): Promise<string> {
  const { on, from } = await loadFactCheck();
  const state = on
    ? "on — for a commit, a branch, or a pull request, run \"Fact check\" after the newcomer check"
    : "off — do not run \"Fact check\" unless the user asks for it";
  return `\n---\n\nFact check: ${state}${from ? ` (set in ${from})` : ""}.\n`;
}
