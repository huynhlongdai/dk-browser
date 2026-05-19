import { ChildProcess, execSync } from "child_process";
import { existsSync, mkdirSync } from "fs";
import { join, resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { CdpClient } from "./cdp-client.js";
import { BrowserAdapter, type BrowserType, getBrowserName } from "./browser-adapter.js";
import type { BrowserProfile, ProfileRegistry } from "./types.js";
import { applyStealthUA, pickProfile } from "./stealth.js";
import type { ExtensionBridge } from "./ws-bridge.js";

const BASE_USER_DATA_DIR =
  process.env.BROWSER_PROFILES_DIR ?? join(process.env.HOME ?? "/tmp", ".dk-browser-profiles");

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

function getDkExtensionPath(): string | null {
  if (process.env.DK_EXTENSION_PATH) return resolve(process.env.DK_EXTENSION_PATH);
  const candidate = resolve(__dirname, "../../extension");
  return existsSync(candidate) ? candidate : null;
}

const BASE_DEBUG_PORT = parseInt(process.env.BASE_DEBUG_PORT ?? "9222", 10);

export class ProfileManager {
  private registry: ProfileRegistry = {};
  private processes = new Map<string, ChildProcess>();
  private adapters = new Map<string, BrowserAdapter>();
  public cdpClients = new Map<string, CdpClient>();
  private portCounter = BASE_DEBUG_PORT;
  public bridge: ExtensionBridge | null = null;

  createProfile(id: string, name: string, browserType: BrowserType = "chrome", debuggingPort?: number): BrowserProfile {
    const userDataDir = join(BASE_USER_DATA_DIR, `${browserType}-${id}`);
    if (!existsSync(userDataDir)) mkdirSync(userDataDir, { recursive: true });

    const adapter = new BrowserAdapter(browserType);
    this.adapters.set(id, adapter);

    const port = debuggingPort ?? this.portCounter++;
    if (debuggingPort && debuggingPort >= this.portCounter) {
      this.portCounter = debuggingPort + 1;
    }

    const profile: BrowserProfile = {
      id,
      name,
      browserType,
      debuggingPort: port,
      userDataDir,
      status: "stopped",
      windowIds: [],
    };

    this.registry[id] = profile;
    return profile;
  }

  async launchProfile(profileId: string): Promise<BrowserProfile> {
    const profile = this.registry[profileId];
    if (!profile) throw new Error(`Profile "${profileId}" not found`);

    if (profile.status === "running" && this.processes.get(profileId)?.exitCode === null) {
      return profile;
    }

    // Force-kill any leftover Chrome using this port or user data dir
    try { execSync(`lsof -ti tcp:${profile.debuggingPort} | xargs kill -9`, { stdio: "ignore", shell: "/bin/sh" }); } catch {}
    try { execSync(`pkill -9 -f "user-data-dir=${profile.userDataDir}"`, { stdio: "ignore" }); } catch {}
    await new Promise((r) => setTimeout(r, 600));

    const adapter = this.adapters.get(profileId) ?? new BrowserAdapter(profile.browserType);
    this.adapters.set(profileId, adapter);

    const extPath = getDkExtensionPath();
    const extraArgs: string[] = [];
    if (adapter.isChromium && extPath) {
      extraArgs.push(`--load-extension=${extPath}`);
    }

    // Snapshot current extension connections so we can detect the new one
    const knownConnIds = new Set(this.bridge?.listConnections().map((c) => c.connId) ?? []);
    const newConnPromise = extPath && this.bridge
      ? this.bridge.waitForNewConnection(knownConnIds, 10000)
      : Promise.resolve(null);

    const proc = adapter.launch({
      debuggingPort: profile.debuggingPort,
      userDataDir: profile.userDataDir,
      extraArgs,
    });

    this.processes.set(profileId, proc);

    await adapter.waitForReady(profile.debuggingPort, 15000);

    // Assign profileId to the new extension connection (if any)
    const newConnId = await newConnPromise;
    if (newConnId && this.bridge) {
      this.bridge.assignProfile(newConnId, profileId);
    }

    const client = new CdpClient(profile.debuggingPort, profileId);
    await client.connect();
    // CDP-level UA override only; fingerprint_apply registers the JS injection script
    const stealthProfile = pickProfile(profileId);
    await applyStealthUA(client, stealthProfile);
    this.cdpClients.set(profileId, client);

    profile.status = "running";
    this.registry[profileId] = profile;
    return profile;
  }

  async stopProfile(profileId: string): Promise<void> {
    const profile = this.registry[profileId];
    const proc = this.processes.get(profileId);
    if (proc) {
      proc.kill("SIGTERM");
      this.processes.delete(profileId);
    }
    // Force-kill Chrome by user data dir to handle unref'd processes
    if (profile?.userDataDir) {
      try { execSync(`pkill -9 -f "user-data-dir=${profile.userDataDir}"`, { stdio: "ignore" }); } catch {}
    }
    this.cdpClients.get(profileId)?.close();
    this.cdpClients.delete(profileId);
    if (this.registry[profileId]) {
      this.registry[profileId].status = "stopped";
    }
  }

  getProfile(profileId: string): BrowserProfile | undefined {
    return this.registry[profileId];
  }

  listProfiles(): BrowserProfile[] {
    return Object.values(this.registry);
  }

  getCdpClient(profileId: string): CdpClient {
    const client = this.cdpClients.get(profileId);
    if (!client) throw new Error(`No CDP client for profile "${profileId}". Launch it first.`);
    return client;
  }

  async ensureProfileRunning(profileId: string): Promise<CdpClient> {
    const profile = this.registry[profileId];
    if (!profile) throw new Error(`Profile "${profileId}" not found`);

    if (profile.status !== "running" || !this.cdpClients.has(profileId)) {
      await this.launchProfile(profileId);
    }

    const client = this.cdpClients.get(profileId)!;
    if (!client.connected) {
      await client.connect();
    }
    return client;
  }

  importFromRegistry(profiles: BrowserProfile[]) {
    for (const p of profiles) {
      this.registry[p.id] = p;
      if (p.debuggingPort >= this.portCounter) {
        this.portCounter = p.debuggingPort + 1;
      }
    }
  }
}
