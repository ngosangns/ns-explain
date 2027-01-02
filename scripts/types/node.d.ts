// Just enough of Node's types for this CLI. The skill does not install
// @types/node; `node ns-explain.ts` type-strips these imports at runtime.
interface TextInput extends AsyncIterable<string> {
  setEncoding(encoding: "utf8"): void;
}

declare const process: {
  argv: string[];
  env: Record<string, string | undefined>;
  execPath: string;
  platform: string;
  pid: number;
  cwd(): string;
  exitCode?: number;
  exit(code?: number): never;
  kill(pid: number, signal: string): void;
  stdout: { write(s: string): void };
  stdin: TextInput;
  on(event: string, handler: () => void): void;
};

declare class Buffer extends Uint8Array {
  static from(input: string | Uint8Array, encoding?: string): Buffer;
  static concat(chunks: Buffer[] | Uint8Array[]): Buffer;
  static isBuffer(input: unknown): input is Buffer;
  toString(encoding?: string): string;
}

declare module "node:crypto" {
  export interface Hash {
    update(data: string): Hash;
    digest(encoding: "hex" | "base64"): string;
  }
  export function createHash(algorithm: string): Hash;
  export function randomBytes(size: number): { toString(encoding: "base64url"): string };
  export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean;
  export function createHmac(algorithm: string, key: string): Hash;
}

declare module "node:fs" {
  export function realpathSync(path: string): string;
  export function existsSync(path: string): boolean;
  export function openSync(path: string, flags: string, mode?: number): number;
  export function closeSync(fd: number): void;
  export function readFileSync(path: string, encoding: "utf8"): string;
}

declare module "node:fs/promises" {
  export function readFile(path: string, encoding: "utf8"): Promise<string>;
  export function readFile(path: string): Promise<Uint8Array & { toString(encoding?: "base64"): string }>;
  export function writeFile(path: string, data: string | Uint8Array, opts?: { mode?: number; flag?: string }): Promise<void>;
  export function mkdir(path: string, opts: { recursive: boolean; mode?: number }): Promise<unknown>;
  export function rename(from: string, to: string): Promise<void>;
  export function mkdtemp(prefix: string): Promise<string>;
  export function rm(path: string, opts?: { recursive?: boolean; force?: boolean }): Promise<void>;
  export function stat(path: string): Promise<{ mtimeMs: number; size: number }>;
}

declare module "node:zlib" {
  export function gzipSync(data: Uint8Array, opts?: { level?: number }): Uint8Array & { toString(encoding: "base64"): string };
}

declare module "node:path" {
  export function resolve(...parts: string[]): string;
  export function dirname(path: string): string;
  export function join(...parts: string[]): string;
  export function basename(path: string): string;
  export function extname(path: string): string;
  export function normalize(path: string): string;
  export const sep: string;
}

declare module "node:url" {
  export function fileURLToPath(url: string | URL): string;
}

declare module "node:os" {
  export function tmpdir(): string;
  export function homedir(): string;
}

declare module "node:child_process" {
  export interface SpawnSyncResult {
    status: number | null;
    stdout: string;
    stderr: string;
  }
  export function spawnSync(
    command: string,
    args: string[],
    opts: { encoding?: "utf8"; stdio?: "ignore" | "inherit"; maxBuffer?: number } = {},
  ): SpawnSyncResult;
  export interface Child {
    pid?: number;
    kill(signal: string): void;
    unref(): void;
    on(event: "exit" | "close", handler: (code: number | null) => void): void;
    on(event: "error", handler: (error: unknown) => void): void;
    stdin: { on(event: "error", handler: () => void): void; end(text: string): void } | null;
    stdout: {
      setEncoding(encoding: "utf8"): void;
      on(event: "data", handler: (chunk: Uint8Array & { toString(): string }) => void): void;
    } | null;
  }
  export function spawn(
    command: string,
    args: string[],
    opts: {
      stdio: "inherit" | ["ignore", number, number] | ["pipe", "pipe", "ignore"];
      detached?: boolean;
      cwd?: string;
      env?: Record<string, string | undefined>;
    },
  ): Child;
  export function execFile(command: string, args: string[], cb: () => void): void;
}

declare module "node:http" {
  export interface IncomingMessage {
    url?: string;
    method?: string;
    headers?: Record<string, string | string[] | undefined>;
    on(event: "data", handler: (chunk: Uint8Array) => void): void;
    on(event: "end", handler: () => void): void;
    on(event: "error", handler: (error: unknown) => void): void;
  }
  export interface ServerResponse {
    writableEnded: boolean;
    writeHead(status: number, headers?: Record<string, string>): ServerResponse;
    end(body?: string | Uint8Array): void;
    on(event: "close", handler: () => void): void;
  }
  export interface Server {
    listen(port: number, host: string): void;
    address(): { port: number } | string | null;
    close(cb: () => void): void;
    once(event: "error" | "listening", handler: () => void): void;
    closeAllConnections?: () => void;
  }
  export function createServer(
    handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>,
  ): Server;
}
