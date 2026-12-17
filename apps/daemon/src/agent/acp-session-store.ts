import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AgentMessage, AgentModelInfo } from "@nightshift/protocol";

export interface StoredAcpSession {
  id: string;
  workspaceRoot: string;
  title: string;
  createdAt: number;
  updatedAt: number;
}

interface IndexFile {
  sessions: StoredAcpSession[];
  /** Models the agent offered last time, so the picker has them before a chat starts. */
  models?: AgentModelInfo[];
}

export function browcodeDataDir(): string {
  return process.env.BROWCODE_DATA_DIR || path.join(os.homedir(), ".browcode");
}

function safeName(id: string): string {
  return id.replace(/[^A-Za-z0-9._-]/g, "_");
}

/**
 * Chats Browcode started with one ACP agent: a small index plus one transcript file per
 * chat, under ~/.browcode/agents/<agent>/. ACP agents keep their own history too; this
 * copy lets Browcode list and show chats without starting the agent.
 */
export class AcpSessionStore {
  private readonly dir: string;
  private index: IndexFile | null = null;
  private writing: Promise<void> = Promise.resolve();

  constructor(adapterId: string, baseDir = browcodeDataDir()) {
    this.dir = path.join(baseDir, "agents", safeName(adapterId));
  }

  private async load(): Promise<IndexFile> {
    if (this.index) return this.index;
    try {
      const raw = JSON.parse(await readFile(path.join(this.dir, "index.json"), "utf8")) as IndexFile;
      this.index = { sessions: Array.isArray(raw.sessions) ? raw.sessions : [], models: raw.models };
    } catch {
      this.index = { sessions: [] };
    }
    return this.index;
  }

  private save(): Promise<void> {
    const snapshot = JSON.stringify(this.index ?? { sessions: [] }, null, 2);
    this.writing = this.writing
      .catch(() => {})
      .then(async () => {
        await mkdir(this.dir, { recursive: true });
        await writeFile(path.join(this.dir, "index.json"), snapshot, "utf8");
      });
    return this.writing;
  }

  async list(workspaceRoot: string): Promise<StoredAcpSession[]> {
    const index = await this.load();
    return index.sessions.filter((s) => s.workspaceRoot === workspaceRoot);
  }

  async get(id: string): Promise<StoredAcpSession | undefined> {
    return (await this.load()).sessions.find((s) => s.id === id);
  }

  async upsert(session: StoredAcpSession): Promise<void> {
    const index = await this.load();
    index.sessions = [session, ...index.sessions.filter((s) => s.id !== session.id)];
    await this.save();
  }

  async remove(id: string): Promise<void> {
    const index = await this.load();
    index.sessions = index.sessions.filter((s) => s.id !== id);
    await this.save();
    await rm(this.transcriptPath(id), { force: true }).catch(() => {});
  }

  async getModels(): Promise<AgentModelInfo[]> {
    return (await this.load()).models ?? [];
  }

  async setModels(models: AgentModelInfo[]): Promise<void> {
    const index = await this.load();
    index.models = models;
    await this.save();
  }

  private transcriptPath(id: string): string {
    return path.join(this.dir, "sessions", `${safeName(id)}.json`);
  }

  async readTranscript(id: string): Promise<AgentMessage[]> {
    try {
      const raw = JSON.parse(await readFile(this.transcriptPath(id), "utf8")) as unknown;
      return Array.isArray(raw) ? (raw as AgentMessage[]) : [];
    } catch {
      return [];
    }
  }

  async writeTranscript(id: string, messages: AgentMessage[]): Promise<void> {
    const file = this.transcriptPath(id);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(messages), "utf8");
  }
}
