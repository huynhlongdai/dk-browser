import { existsSync, mkdirSync } from "fs";
import { join } from "path";
import type { BrowserProfile } from "./types.js";

const BASE_USER_DATA_DIR =
  process.env.BROWSER_PROFILES_DIR ?? join(process.env.HOME ?? "/tmp", ".cascade-browser-profiles");

export interface CheckpointData {
  profileId: string;
  timestamp: number;
  url: string;
  cookies: unknown[];
  localStorage: Record<string, string>;
  variables: Record<string, unknown>;
  stepIndex: number;
}

const CHECKPOINT_DIR = join(BASE_USER_DATA_DIR, "checkpoints");

function ensureCheckpointDir() {
  if (!existsSync(CHECKPOINT_DIR)) mkdirSync(CHECKPOINT_DIR, { recursive: true });
}

export class ErrorRecovery {
  private checkpoints = new Map<string, CheckpointData>();

  async saveCheckpoint(
    profileId: string,
    url: string,
    cookies: unknown[],
    localStorage: Record<string, string>,
    variables: Record<string, unknown>,
    stepIndex: number,
  ): Promise<CheckpointData> {
    ensureCheckpointDir();
    const cp: CheckpointData = {
      profileId,
      timestamp: Date.now(),
      url,
      cookies,
      localStorage,
      variables,
      stepIndex,
    };
    this.checkpoints.set(profileId, cp);
    return cp;
  }

  getCheckpoint(profileId: string): CheckpointData | undefined {
    return this.checkpoints.get(profileId);
  }

  async restoreCheckpoint(profileId: string): Promise<CheckpointData | null> {
    const cp = this.checkpoints.get(profileId);
    if (!cp) return null;
    return cp;
  }

  clearCheckpoint(profileId: string) {
    this.checkpoints.delete(profileId);
  }

  listCheckpoints(): { profileId: string; url: string; timestamp: number; stepIndex: number }[] {
    return Array.from(this.checkpoints.entries()).map(([id, cp]) => ({
      profileId: id,
      url: cp.url,
      timestamp: cp.timestamp,
      stepIndex: cp.stepIndex,
    }));
  }
}

export const errorRecovery = new ErrorRecovery();
