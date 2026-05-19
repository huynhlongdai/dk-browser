import WebSocket from "ws";

interface CdpResponse {
  id: number;
  result?: unknown;
  error?: { code: number; message: string };
}

export class CdpClient {
  private ws: WebSocket | null = null;
  private pendingRequests = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: Error) => void }
  >();
  private nextId = 1;
  private eventHandlers = new Map<string, ((params: unknown) => void)[]>();
  public port: number;
  public profileId: string;
  public activeFrameId: string | null = null;
  public registeredScriptIds: string[] = [];

  constructor(port: number, profileId: string) {
    this.port = port;
    this.profileId = profileId;
  }

  async connect(): Promise<void> {
    const targetListUrl = `http://localhost:${this.port}/json`;
    const resp = await fetch(targetListUrl);
    if (!resp.ok) throw new Error(`CDP target list unavailable on port ${this.port}`);

    const targets = (await resp.json()) as Array<{
      webSocketDebuggerUrl: string;
      type: string;
      url: string;
    }>;

    let pageTarget = targets.find((t) => t.type === "page") ?? targets[0];

    if (!pageTarget) {
      const newTabResp = await fetch(`http://localhost:${this.port}/json/new?https://example.com`, { method: "PUT" });
      const newTarget = (await newTabResp.json()) as {
        webSocketDebuggerUrl: string;
        type: string;
        url: string;
      };
      pageTarget = newTarget;
    }

    if (!pageTarget?.webSocketDebuggerUrl) {
      throw new Error(`No CDP targets found on port ${this.port}`);
    }

    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(pageTarget.webSocketDebuggerUrl);

      this.ws.on("open", () => resolve());
      this.ws.on("error", (e: Error) => reject(e));
      this.ws.on("message", (raw: Buffer | string) => {
        const msg = JSON.parse(raw.toString()) as CdpResponse & {
          method?: string;
          params?: unknown;
        };
        if ("id" in msg && msg.id !== undefined) {
          const pending = this.pendingRequests.get(msg.id);
          if (pending) {
            this.pendingRequests.delete(msg.id);
            if (msg.error) {
              pending.reject(new Error(msg.error.message));
            } else {
              pending.resolve(msg.result);
            }
          }
        } else if (msg.method) {
          const handlers = this.eventHandlers.get(msg.method) ?? [];
          handlers.forEach((h) => h(msg.params));
        }
      });
    });
  }

  send(method: string, params?: Record<string, unknown>): Promise<unknown> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error(`CDP connection not open for profile ${this.profileId}`);
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pendingRequests.set(id, { resolve, reject });
      this.ws!.send(JSON.stringify({ id, method, params: params ?? {} }));
    });
  }

  on(event: string, handler: (params: unknown) => void) {
    const handlers = this.eventHandlers.get(event) ?? [];
    handlers.push(handler);
    this.eventHandlers.set(event, handlers);
  }

  close() {
    this.ws?.close();
    this.ws = null;
  }

  get connected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  setActiveFrame(frameId: string | null) {
    this.activeFrameId = frameId;
  }

  async getTargets(): Promise<
    Array<{ id: string; url: string; type: string; title: string }>
  > {
    const resp = await fetch(`http://localhost:${this.port}/json`);
    return resp.json() as Promise<
      Array<{ id: string; url: string; type: string; title: string }>
    >;
  }
}
