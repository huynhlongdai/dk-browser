import { existsSync } from "fs";
import { spawn, ChildProcess } from "child_process";
import { STEALTH_LAUNCH_ARGS } from "./stealth.js";

export type BrowserType = "chrome" | "edge" | "brave" | "firefox" | "opera" | "vivaldi";

export interface BrowserConfig {
  type: BrowserType;
  name: string;
  paths: string[];
  defaultArgs: string[];
}

const BROWSER_CONFIGS: Record<BrowserType, BrowserConfig> = {
  chrome: {
    type: "chrome",
    name: "Google Chrome",
    paths: [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/usr/bin/google-chrome",
      "/usr/bin/google-chrome-stable",
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
      "google-chrome",
    ],
    defaultArgs: [
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-default-apps",
      "--disable-popup-blocking",
      ...STEALTH_LAUNCH_ARGS,
    ],
  },
  edge: {
    type: "edge",
    name: "Microsoft Edge",
    paths: [
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/usr/bin/microsoft-edge",
      "/usr/bin/microsoft-edge-stable",
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
      "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
      "microsoft-edge",
    ],
    defaultArgs: [
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-default-apps",
      "--disable-popup-blocking",
      ...STEALTH_LAUNCH_ARGS,
    ],
  },
  brave: {
    type: "brave",
    name: "Brave Browser",
    paths: [
      "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
      "/usr/bin/brave-browser",
      "/usr/bin/brave",
      "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
      "brave-browser",
    ],
    defaultArgs: [
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-default-apps",
      "--disable-popup-blocking",
      ...STEALTH_LAUNCH_ARGS,
    ],
  },
  firefox: {
    type: "firefox",
    name: "Mozilla Firefox",
    paths: [
      "/Applications/Firefox.app/Contents/MacOS/firefox",
      "/usr/bin/firefox",
      "C:\\Program Files\\Mozilla Firefox\\firefox.exe",
      "firefox",
    ],
    defaultArgs: [
      "--no-first-run",
      "--no-default-browser-check",
    ],
  },
  opera: {
    type: "opera",
    name: "Opera Browser",
    paths: [
      "/Applications/Opera.app/Contents/MacOS/Opera",
      "/usr/bin/opera",
      "C:\\Program Files\\Opera\\opera.exe",
      "opera",
    ],
    defaultArgs: [
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-default-apps",
      "--disable-popup-blocking",
    ],
  },
  vivaldi: {
    type: "vivaldi",
    name: "Vivaldi Browser",
    paths: [
      "/Applications/Vivaldi.app/Contents/MacOS/Vivaldi",
      "/usr/bin/vivaldi",
      "C:\\Program Files\\Vivaldi\\Application\\vivaldi.exe",
      "vivaldi",
    ],
    defaultArgs: [
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-default-apps",
      "--disable-popup-blocking",
    ],
  },
};

export function detectBrowserPath(type: BrowserType): string {
  const config = BROWSER_CONFIGS[type];
  if (!config) throw new Error(`Unknown browser type: ${type}`);

  for (const p of config.paths) {
    if (p.startsWith("/") || p.includes(":\\")) {
      if (existsSync(p)) return p;
    }
  }

  const whichCmd = process.platform === "win32"
    ? `where ${config.paths[config.paths.length - 1]}`
    : `which ${config.paths[config.paths.length - 1]}`;

  try {
    const { execSync } = require("child_process");
    const result = execSync(whichCmd, { encoding: "utf-8" }).trim();
    if (result && existsSync(result)) return result;
  } catch {
    // which/where failed
  }

  return config.paths[config.paths.length - 1];
}

export function getBrowserConfig(type: BrowserType): BrowserConfig {
  const config = BROWSER_CONFIGS[type];
  if (!config) throw new Error(`Unknown browser type: ${type}`);
  return config;
}

export function getBrowserName(type: BrowserType): string {
  return BROWSER_CONFIGS[type]?.name ?? type;
}

export function listSupportedBrowsers(): { type: BrowserType; name: string; found: boolean; path: string }[] {
  return (Object.keys(BROWSER_CONFIGS) as BrowserType[]).map((type) => {
    const config = BROWSER_CONFIGS[type];
    let path = "";
    let found = false;
    try {
      path = detectBrowserPath(type);
      found = path !== config.paths[config.paths.length - 1] || existsSync(path);
    } catch {
      found = false;
    }
    return { type, name: config.name, found, path };
  });
}

export interface LaunchOptions {
  debuggingPort: number;
  userDataDir: string;
  extraArgs?: string[];
}

export class BrowserAdapter {
  public browserType: BrowserType;
  public browserPath: string;
  private config: BrowserConfig;

  constructor(browserType: BrowserType) {
    this.browserType = browserType;
    this.config = getBrowserConfig(browserType);
    this.browserPath = detectBrowserPath(browserType);
  }

  get name(): string {
    return this.config.name;
  }

  get isChromium(): boolean {
    return ["chrome", "edge", "brave", "opera", "vivaldi"].includes(this.browserType);
  }

  get isFirefox(): boolean {
    return this.browserType === "firefox";
  }

  buildArgs(opts: LaunchOptions): string[] {
    const args = [...this.config.defaultArgs];

    if (this.isChromium) {
      args.push(
        `--remote-debugging-port=${opts.debuggingPort}`,
        `--remote-debugging-address=127.0.0.1`,
        `--user-data-dir=${opts.userDataDir}`,
      );
    } else if (this.isFirefox) {
      args.push(
        "--remote-debugging-port", String(opts.debuggingPort),
        "--profile", opts.userDataDir,
        "--new-instance",
      );
    }

    if (opts.extraArgs) args.push(...opts.extraArgs);
    args.push("about:blank");
    return args;
  }

  launch(opts: LaunchOptions): ChildProcess {
    const args = this.buildArgs(opts);
    const proc = spawn(this.browserPath, args, {
      detached: true,
      stdio: "ignore",
    });
    proc.unref();
    return proc;
  }

  async waitForReady(port: number, timeoutMs: number): Promise<void> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      try {
        const r = await fetch(`http://localhost:${port}/json/version`);
        if (r.ok) return;
      } catch {
        // not ready yet
      }
      await new Promise((r) => setTimeout(r, 300));
    }
    throw new Error(`${this.config.name} CDP on port ${port} did not become ready in ${timeoutMs}ms`);
  }
}
