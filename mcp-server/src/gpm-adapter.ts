/**
 * GPMLogin / GPMGlobal Adapter
 *
 * Connects to GPMLogin or GPMGlobal API to manage antidetect browser profiles.
 * Instead of launching Chrome directly, uses GPM's API to start profiles
 * and retrieves the remote debugging address for CDP connection.
 *
 * GPMLogin v3 API:  http://127.0.0.1:19995/api/v3/profiles
 * GPMGlobal v1 API: http://127.0.0.1:9495/api/v1/profiles
 */

import { CdpClient } from "./cdp-client.js";

export type GpmProvider = "gpmlogin" | "gpmglobal";

export interface GpmConfig {
  provider: GpmProvider;
  apiUrl: string;
  apiVersion: string;
}

export interface GpmProfile {
  id: string;
  name: string;
  group_name?: string;
  raw_proxy?: string;
  profile_type?: string;
  created_date?: string;
  browser_type?: string;
}

export interface GpmRunningProfile {
  id: string;
  name: string;
  debugPort: number;
  debugAddress: string;
  wsEndpoint?: string;
  browserLocation?: string;
}

const DEFAULT_CONFIGS: Record<GpmProvider, GpmConfig> = {
  gpmlogin: {
    provider: "gpmlogin",
    apiUrl: process.env.GPMLOGIN_API_URL ?? "http://127.0.0.1:19995",
    apiVersion: process.env.GPMLOGIN_API_VERSION ?? "v3",
  },
  gpmglobal: {
    provider: "gpmglobal",
    apiUrl: process.env.GPMGLOBAL_API_URL ?? "http://127.0.0.1:9495",
    apiVersion: process.env.GPMGLOBAL_API_VERSION ?? "v1",
  },
};

export class GpmAdapter {
  private config: GpmConfig;

  constructor(provider: GpmProvider, config?: Partial<GpmConfig>) {
    this.config = {
      ...DEFAULT_CONFIGS[provider],
      ...config,
    };
  }

  get provider(): GpmProvider {
    return this.config.provider;
  }

  get apiUrl(): string {
    return this.config.apiUrl;
  }

  private get baseUrl(): string {
    return `${this.config.apiUrl}/api/${this.config.apiVersion}`;
  }

  /** Test connection to GPM API */
  async isReachable(): Promise<boolean> {
    try {
      const resp = await fetch(`${this.baseUrl}/profiles?page_size=1`, {
        signal: AbortSignal.timeout(5000),
      });
      return resp.ok;
    } catch {
      return false;
    }
  }

  /** List all profiles from GPM */
  async listProfiles(): Promise<GpmProfile[]> {
    const resp = await fetch(`${this.baseUrl}/profiles?page_size=200`);
    if (!resp.ok) throw new Error(`GPM API error: ${resp.status} ${resp.statusText}`);
    const data = await resp.json();
    return (data.data ?? data) as GpmProfile[];
  }

  /** Start a GPM profile — returns debugging address for CDP connection */
  async startProfile(profileId: string): Promise<GpmRunningProfile> {
    const resp = await fetch(`${this.baseUrl}/profiles/start/${profileId}`, {
      method: "GET",
    });
    if (!resp.ok) {
      const text = await resp.text();
      throw new Error(`Failed to start GPM profile ${profileId}: ${resp.status} ${text}`);
    }
    const data = await resp.json();

    // GPMLogin v3 response: { success: true, data: { remote_debugging_address: "127.0.0.1:xxxxx", browser_location: "..." } }
    // GPMGlobal v1 response: similar structure
    const result = data.data ?? data;
    const debugAddress = result.remote_debugging_address || result.remoteDebuggingAddress || "";
    const browserLocation = result.browser_location || result.browserLocation || "";
    const wsEndpoint = result.driver_path || result.wsEndpoint || "";

    if (!debugAddress) {
      throw new Error(`GPM profile started but no remote_debugging_address returned`);
    }

    const [host, portStr] = debugAddress.split(":");
    const port = parseInt(portStr, 10);

    return {
      id: profileId,
      name: result.name || profileId,
      debugPort: port,
      debugAddress,
      wsEndpoint,
      browserLocation,
    };
  }

  /** Stop a GPM profile */
  async stopProfile(profileId: string): Promise<void> {
    const resp = await fetch(`${this.baseUrl}/profiles/close/${profileId}`, {
      method: "GET",
    });
    if (!resp.ok) {
      // Some GPM versions use /stop instead of /close
      const resp2 = await fetch(`${this.baseUrl}/profiles/stop/${profileId}`, {
        method: "GET",
      });
      if (!resp2.ok) {
        throw new Error(`Failed to stop GPM profile ${profileId}`);
      }
    }
  }

  /** Connect CDP client to a running GPM profile */
  async connectCdp(profileId: string, port: number): Promise<CdpClient> {
    const client = new CdpClient(port, `gpm-${profileId}`);
    await client.connect();
    return client;
  }

  /** Start profile and connect CDP in one step */
  async launchAndConnect(profileId: string): Promise<{
    profile: GpmRunningProfile;
    cdpClient: CdpClient;
  }> {
    const profile = await this.startProfile(profileId);
    // Wait briefly for browser to be ready
    await new Promise((r) => setTimeout(r, 2000));
    const cdpClient = await this.connectCdp(profileId, profile.debugPort);
    return { profile, cdpClient };
  }
}

/** List all available GPM providers and their status */
export async function listGpmProviders(): Promise<
  { provider: GpmProvider; apiUrl: string; reachable: boolean }[]
> {
  const results = [];
  for (const provider of ["gpmlogin", "gpmglobal"] as GpmProvider[]) {
    const adapter = new GpmAdapter(provider);
    const reachable = await adapter.isReachable();
    results.push({ provider, apiUrl: adapter.apiUrl, reachable });
  }
  return results;
}
