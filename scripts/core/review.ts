// Session metadata shared by the review server (`serve`) and the agent poll client (`poll`).
//
// Lavish Editor (https://github.com/kunchenguid/lavish-axi, MIT, Copyright (c) 2026 Kun Chen)
// is the written reference for this feature. Studied at lavish-axi 0.1.66, tag
// lavish-axi-v0.1.66, commit 9bba09e2adb9b00fd2e8e60cf2c197584d789f29. Our parts and
// the deliberately omitted Lavish features are recorded in the header of `scripts/serve.ts`,
// `scripts/src/comments.ts`, and the "Review server reference" section of README.md.
// No Lavish code is copied; if future work adapts any of it, keep its MIT notice.

import { createHash, createHmac } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export interface ReviewSessionMeta {
  file: string;
  url: string;
  token: string;
  pid: number;
  started: string;
}

/** Per-artifact metadata file in the temp dir, readable only by the current user. */
export function reviewSessionFile(file: string): string {
  const abs = resolve(file);
  const hash = createHash("sha256").update(abs).digest("hex").slice(0, 24);
  return join(tmpdir(), `nsx-review-${hash}.json`);
}

export async function writeReviewSession(meta: ReviewSessionMeta): Promise<void> {
  // A fresh file, never one that is already there: the mode applies only when the file is created.
  const path = reviewSessionFile(meta.file);
  await rm(path, { force: true });
  await writeFile(path, JSON.stringify(meta), { mode: 0o600, flag: "wx" });
}

/** What a review server answers to `/api/prove`: it shows that it holds the token without sending it. */
export function serverProof(token: string, nonce: string): string {
  return createHmac("sha256", token).update(nonce).digest("hex");
}

export async function readReviewSession(file: string): Promise<ReviewSessionMeta | null> {
  try {
    const raw = JSON.parse(await readFile(reviewSessionFile(file), "utf8")) as Partial<ReviewSessionMeta>;
    if (typeof raw.url !== "string" || typeof raw.token !== "string" || typeof raw.file !== "string") return null;
    return {
      file: raw.file,
      url: raw.url,
      token: raw.token,
      pid: typeof raw.pid === "number" ? raw.pid : 0,
      started: typeof raw.started === "string" ? raw.started : "",
    };
  } catch {
    return null;
  }
}

export async function removeReviewSession(file: string): Promise<void> {
  await rm(reviewSessionFile(file), { force: true });
}
