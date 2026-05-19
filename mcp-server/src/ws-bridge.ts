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
};

/**
 * WebSocket server that Chrome Extension connects to.
 * Acts as a relay: MCP tools → WS → Extension → chrome.tabs/debugger → response.
 */
export class ExtensionBridge {
  private wss: WebSocketServer;
  private connection: WebSocket | null = null;
  private pending = new Map<string, PendingRequest>();
  private nextId = 1;
  public port: number;
  public connected = false;

  constructor(port = 9009) {
    this.port = port;
    this.wss = new WebSocketServer({ port, host: "127.0.0.1" });

    this.wss.on("listening", () => {
      console.error(`[bridge] WS server listening on port ${port}`);
    });

    this.wss.on("connection", (ws) => {
      console.error(`[bridge] Extension connected`);
      this.connection = ws;
      this.connected = true;

      ws.on("message", (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as BridgeResult;
          const pending = this.pending.get(msg.id);
          if (pending) {
            clearTimeout(pending.timeout);
            this.pending.delete(msg.id);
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
        console.error(`[bridge] Extension disconnected`);
        this.connection = null;
        this.connected = false;
        // Reject all pending requests
        for (const [, p] of this.pending) {
          clearTimeout(p.timeout);
          p.reject(new Error("Extension disconnected"));
        }
        this.pending.clear();
      });
    });

    this.wss.on("error", (e: Error & { code?: string }) => {
      if (e.code === "EADDRINUSE") {
        console.error(`[bridge] Port ${port} already in use — another instance is running, bridge disabled`);
        this.connected = false;
      } else {
        console.error(`[bridge] WS server error: ${e.message}`);
      }
    });
  }

  async send(method: string, params?: unknown, timeoutMs = 120000): Promise<unknown> {
    if (!this.connection || !this.connected) {
      throw new Error(
        "Chrome extension not connected. Make sure DK Browser extension is loaded in Chrome."
      );
    }

    const id = String(this.nextId++);
    const cmd: BridgeCommand = { id, method, params };

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Bridge command "${method}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timeout });
      this.connection!.send(JSON.stringify(cmd));
    });
  }

  get isConnected() {
    return this.connected && this.connection?.readyState === WebSocket.OPEN;
  }

  close() {
    this.wss.close();
  }
}
