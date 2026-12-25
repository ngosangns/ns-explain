// Rules of one repository: <repo root>/.ns-explain/rules.md. `playbook` prints them last.
import { realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { findRepoRoot } from "./glossary.ts";

/** The block to print after the template rules. Empty when the repository has no rules. */
export async function repoRulesBlock(): Promise<string> {
  const root = findRepoRoot(process.cwd());
  // ~/.ns-explain holds the settings of every repository, so it is not one repository's rule file.
  if (realpathSync(root) === realpathSync(homedir())) return "";
  const path = join(root, ".ns-explain", "rules.md");
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (e) {
    if (!(e instanceof Error && "code" in e && e.code === "ENOENT"))
      console.error(`warning: ${path}: cannot read (${e instanceof Error ? e.message : String(e)})`);
    return "";
  }
  return text.trim() ? `\n---\n\n# Rules of this repository\n\n${text.trim()}\n` : "";
}
