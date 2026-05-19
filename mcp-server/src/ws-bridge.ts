import { WebSocketServer, WebSocket } from "ws";

export interface BridgeCommand {
  id: string;
  method: string;
  params?: unknown;
}

export interface BridgeResult {
  id: string;
  result?: unknown;
  error?: string;
}

type PendingRequest = {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
  connId: string;
};

interface ConnEntry {
  ws: WebSocket;
  connId: string;
  profileId: string | null;
  pending: Map<string, PendingRequest>;
  nextId: number;
}

/**
 * WebSocket server that Chrome Extension(s) connect to.
 * Supports multiple simultaneous connections — one per browser instance.
 *
 * Extension identifies itself by sending a hello message on open:
 *   {"type":"hello","profileId":"my-profile"}   (profileId is optional)
 *
 * "Default" connection = the first connected browser (usually main user browser).
 * Profile Chrome instances connect with their profileId so commands can be routed.
 */
export class ExtensionBridge {
  private wss: WebSocketServer;
  private conns = new Map<string, ConnEntry>();
  private defaultConnId: string | null = null;
  private connCounter = 1;
  public port: number;

  constructor(port = 9009) {
    this.port = port;
    this.wss = new WebSocketServer({ port, host: "127.0.0.1" });

    this.wss.on("listening", () => {
      console.error(`[bridge] WS server listening on port ${port}`);
    });

    this.wss.on("connection", (ws) => {
      const connId = `conn-${this.connCounter++}`;
      const entry: ConnEntry = { ws, connId, profileId: null, pending: new Map(), nextId: 1 };
      this.conns.set(connId, entry);

      if (!this.defaultConnId) {
        this.defaultConnId = connId;
        console.error(`[bridge] Extension connected (connId=${connId}, default)`);
      } else {
        console.error(`[bridge] Extension connected (connId=${connId})`);
      }

      ws.on("message", (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as BridgeResult & { type?: string; profileId?: string };

          if (msg.type === "hello") {
            if (msg.profileId) {
              entry.profileId = msg.profileId;
              console.error(`[bridge] Extension hello: profileId=${msg.profileId} connId=${connId}`);
            }
            return;
          }

          const pending = entry.pending.get(msg.id);
          if (pending) {
            clearTimeout(pending.timeout);
            entry.pending.delete(msg.id);
            if (msg.error) {
              pending.reject(new Error(msg.error));
            } else {
              pending.resolve(msg.result);
            }
          }
        } catch {
          // ignore malformed messages
        }
      });

      ws.on("close", () => {
        console.error(`[bridge] Extension disconnected (connId=${connId}, profileId=${entry.profileId ?? "main"})`);
        for (const [, p] of entry.pending) {
          clearTimeout(p.timeout);
          p.reject(new Error("Extension disconnected"));
        }
        entry.pending.clear();
        this.conns.delete(connId);
        if (this.defaultConnId === connId) {
          this.defaultConnId = this.conns.size > 0 ? this.conns.keys().next().value! : null;
        }
      });
    });

    this.wss.on("error", (e: Error & { code?: string }) => {
      if (e.code === "EADDRINUSE") {
        console.error(`[bridge] Port ${port} already in use — another instance is running, bridge disabled`);
      } else {
        console.error(`[bridge] WS server error: ${e.message}`);
      }
    });
  }

  /** Resolve the right ConnEntry: by profileId, connId, or fall back to default. */
  private resolveConn(profileId?: string | null): ConnEntry {
    if (profileId) {
      for (const entry of this.conns.values()) {
        if (entry.profileId === profileId) return entry;
      }
      throw new Error(`No extension connected for profileId="${profileId}". Launch the profile first.`);
    }
    if (this.defaultConnId) {
      const entry = this.conns.get(this.defaultConnId);
      if (entry) return entry;
    }
    throw new Error("Chrome extension not connected. Make sure DK Browser extension is loaded in Chrome.");
  }

  async send(method: string, params?: unknown, timeoutMs = 120000, profileId?: string | null): Promise<unknown> {
    const entry = this.resolveConn(profileId);

    if (entry.ws.readyState !== WebSocket.OPEN) {
      throw new Error("Chrome extension not connected. Make sure DK Browser extension is loaded in Chrome.");
    }

    const id = String(entry.nextId++);
    const cmd: BridgeCommand = { id, method, params };

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        entry.pending.delete(id);
        reject(new Error(`Bridge command "${method}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      entry.pending.set(id, { resolve, reject, timeout, connId: entry.connId });
      entry.ws.send(JSON.stringify(cmd));
    });
  }

  get isConnected() {
    return this.conns.size > 0;
  }

  /** Number of connected extension instances. */
  get connectionCount() {
    return this.conns.size;
  }

  /** List all connected extensions with their profileId. */
  listConnections(): { connId: string; profileId: string | null; isDefault: boolean }[] {
    return Array.from(this.conns.values()).map((e) => ({
      connId: e.connId,
      profileId: e.profileId,
      isDefault: e.connId === this.defaultConnId,
    }));
  }

  /**
   * Wait for a new extension connection that isn't in `knownConnIds`.
   * Returns the connId of the new connection, or null on timeout.
   */
  waitForNewConnection(knownConnIds: Set<string>, timeoutMs = 8000): Promise<string | null> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.wss.off("connection", handler);
        resolve(null);
      }, timeoutMs);

      const handler = (_ws: WebSocket) => {
        // Find the newly added connId (not in knownConnIds)
        for (const connId of this.conns.keys()) {
          if (!knownConnIds.has(connId)) {
            clearTimeout(timer);
            this.wss.off("connection", handler);
            resolve(connId);
            return;
          }
        }
      };

      this.wss.on("connection", handler);
    });
  }

  /** Explicitly assign a profileId to a connection (called by profile launcher). */
  assignProfile(connId: string, profileId: string): void {
    const entry = this.conns.get(connId);
    if (entry) {
      entry.profileId = profileId;
      console.error(`[bridge] Assigned profileId=${profileId} to connId=${connId}`);
    }
  }

  close() {
    this.wss.close();
  }
}
