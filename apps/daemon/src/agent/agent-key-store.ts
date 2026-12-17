import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { browcodeDataDir } from "./acp-session-store.js";

/**
 * API keys the user saved from the web UI, one per agent, in ~/.browcode/agent-keys.json.
 *
 * The file is written with mode 0600 (owner only) on macOS and Linux. On Windows the mode is
 * ignored and the file is protected by the permissions of the user's profile folder. Keys are
 * stored as given, not encrypted: anyone who can read the user's home folder can read them,
 * the same as an exported environment variable in a shell profile.
 */
export class AgentKeyStore {
  private keys: Record<string, string> | null = null;
  private writing: Promise<void> = Promise.resolve();

  constructor(private readonly file = path.join(browcodeDataDir(), "agent-keys.json")) {}

  private async load(): Promise<Record<string, string>> {
    if (this.keys) return this.keys;
    try {
      const raw = JSON.parse(await readFile(this.file, "utf8")) as unknown;
      const keys: Record<string, string> = {};
      if (raw && typeof raw === "object") {
        for (const [id, value] of Object.entries(raw)) if (typeof value === "string" && value) keys[id] = value;
      }
      this.keys = keys;
    } catch {
      this.keys = {};
    }
    return this.keys;
  }

  async get(adapterId: string): Promise<string | undefined> {
    return (await this.load())[adapterId];
  }

  async set(adapterId: string, key: string): Promise<void> {
    const keys = await this.load();
    keys[adapterId] = key;
    await this.save();
  }

  async clear(adapterId: string): Promise<void> {
    const keys = await this.load();
    delete keys[adapterId];
    await this.save();
  }

  /** Writes to a temporary file and renames it, so a crash never leaves a half-written file. */
  private save(): Promise<void> {
    const snapshot = JSON.stringify(this.keys ?? {}, null, 2);
    this.writing = this.writing
      .catch(() => {})
      .then(async () => {
        await mkdir(path.dirname(this.file), { recursive: true });
        const tmp = `${this.file}.${process.pid}.tmp`;
        try {
          await writeFile(tmp, snapshot, { encoding: "utf8", mode: 0o600 });
          await rename(tmp, this.file);
        } catch (err) {
          await rm(tmp, { force: true }).catch(() => {});
          throw err;
        }
      });
    return this.writing;
  }
}
