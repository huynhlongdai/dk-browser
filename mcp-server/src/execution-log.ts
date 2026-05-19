import { appendFileSync, existsSync, mkdirSync, readFileSync } from "fs";
import { join } from "path";

export interface LogStep {
  tool: string;
  params: Record<string, unknown>;
  result?: unknown;
  error?: string;
  timestamp: number;
  durationMs: number;
  status: "ok" | "error";
}

export interface ExecutionSession {
  sessionId: string;
  profileId?: string;
  startedAt: number;
  updatedAt: number;
  steps: LogStep[];
  variables: Record<string, unknown>;
  status: "running" | "completed" | "error";
}

const LOG_DIR = join(process.env.HOME ?? "/tmp", ".cascade-browser-logs");

function ensureLogDir() {
  if (!existsSync(LOG_DIR)) mkdirSync(LOG_DIR, { recursive: true });
}

function sessionPath(sessionId: string): string {
  return join(LOG_DIR, `${sessionId}.json`);
}

export class ExecutionLogger {
  private currentSession: ExecutionSession | null = null;

  startSession(sessionId?: string, profileId?: string): ExecutionSession {
    ensureLogDir();
    const id = sessionId ?? `session-${Date.now()}`;
    this.currentSession = {
      sessionId: id,
      profileId,
      startedAt: Date.now(),
      updatedAt: Date.now(),
      steps: [],
      variables: {},
      status: "running",
    };
    this.save();
    return this.currentSession;
  }

  logStep(tool: string, params: Record<string, unknown>, result: unknown, durationMs: number, error?: string): LogStep {
    if (!this.currentSession) this.startSession();

    const step: LogStep = {
      tool,
      params,
      result: error ? undefined : result,
      error,
      timestamp: Date.now(),
      durationMs,
      status: error ? "error" : "ok",
    };

    this.currentSession!.steps.push(step);
    this.currentSession!.updatedAt = Date.now();
    this.currentSession!.status = error ? "error" : "running";
    this.save();
    return step;
  }

  setVariable(key: string, value: unknown) {
    if (!this.currentSession) this.startSession();
    this.currentSession!.variables[key] = value;
    this.save();
  }

  getVariable(key: string): unknown {
    return this.currentSession?.variables[key];
  }

  getAllVariables(): Record<string, unknown> {
    return this.currentSession?.variables ?? {};
  }

  endSession(status: "completed" | "error" = "completed") {
    if (this.currentSession) {
      this.currentSession.status = status;
      this.currentSession.updatedAt = Date.now();
      this.save();
    }
  }

  getLastError(): { step: LogStep; index: number } | null {
    if (!this.currentSession) return null;
    for (let i = this.currentSession.steps.length - 1; i >= 0; i--) {
      if (this.currentSession.steps[i].status === "error") {
        return { step: this.currentSession.steps[i], index: i };
      }
    }
    return null;
  }

  getLastSuccessfulStep(): LogStep | null {
    if (!this.currentSession) return null;
    for (let i = this.currentSession.steps.length - 1; i >= 0; i--) {
      if (this.currentSession.steps[i].status === "ok") {
        return this.currentSession.steps[i];
      }
    }
    return null;
  }

  getHistory(limit = 10): LogStep[] {
    if (!this.currentSession) return [];
    return this.currentSession.steps.slice(-limit);
  }

  private save() {
    if (!this.currentSession) return;
    ensureLogDir();
    appendFileSync(
      join(LOG_DIR, `${this.currentSession.sessionId}.jsonl`),
      JSON.stringify({
        ...this.currentSession,
        steps: [this.currentSession.steps[this.currentSession.steps.length - 1]],
      }) + "\n",
    );
  }

  loadSession(sessionId: string): ExecutionSession | null {
    const path = sessionPath(sessionId);
    if (!existsSync(path)) return null;
    try {
      return JSON.parse(readFileSync(path, "utf-8"));
    } catch {
      return null;
    }
  }

  listSessions(): { sessionId: string; profileId?: string; startedAt: number; status: string; stepCount: number }[] {
    ensureLogDir();
    // Read from JSONL files
    return [];
  }
}

export const executionLogger = new ExecutionLogger();
