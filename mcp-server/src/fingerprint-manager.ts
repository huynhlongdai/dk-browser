/**
 * DK Browser — AntiDetect Fingerprint Manager
 *
 * Generates a unique, persistent fingerprint per profile and injects it
 * via CDP Page.addScriptToEvaluateOnNewDocument before any page JS runs.
 *
 * Spoofed layers:
 *  1.  Canvas noise           — unique seed per profile, consistent per session
 *  2.  WebGL vendor/renderer  — realistic GPU pool
 *  3.  AudioContext noise     — deterministic per profile
 *  4.  Navigator overrides    — platform, languages, hardwareConcurrency, deviceMemory, plugins
 *  5.  Screen resolution      — from realistic pool
 *  6.  ClientRects jitter     — sub-pixel noise per profile
 *  7.  WebRTC leak protection — block IP leaks
 *  8.  Media device IDs       — fake persistent IDs
 *  9.  Performance.now jitter — timing noise
 * 10.  Font availability      — controlled subset
 * 11.  Speech synthesis       — consistent voices
 * 12.  Timezone               — Asia/Ho_Chi_Minh
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "fs";
import { join } from "path";
import { homedir } from "os";
import type { CdpClient } from "./cdp-client.js";

// ─── Platform types ──────────────────────────────────────────────────────────

export type FingerprintPlatform =
  | "desktop-mac"
  | "desktop-windows"
  | "desktop-linux"
  | "mobile-android"
  | "mobile-ios"
  | "auto"; // pick randomly

// ─── Types ───────────────────────────────────────────────────────────────────

export interface AntiDetectFingerprint {
  profileId: string;
  createdAt: string;
  platformType: FingerprintPlatform;
  isMobile: boolean;

  // Identity
  userAgent: string;
  platform: string;
  vendor: string;
  oscpu: string;
  appVersion: string;

  // Hardware
  hardwareConcurrency: number;
  deviceMemory: number;

  // Screen
  screen: {
    width: number;
    height: number;
    colorDepth: number;
    pixelDepth: number;
    pixelRatio: number;
  };

  // Language
  languages: string[];
  timezone: string;

  // Entropy seeds (unique per profile, stable across sessions)
  canvasSeed: number;       // used for canvas pixel noise
  audioDrift: number;       // audio analyser drift value
  rectJitter: number;       // getBoundingClientRect pixel jitter
  perfOffset: number;       // performance.now() offset in ms

  // WebGL
  webgl: {
    vendor: string;
    renderer: string;
    unmaskedVendor: string;
    unmaskedRenderer: string;
    shadingLanguageVersion: string;
    version: string;
  };

  // Media devices (fake persistent IDs)
  mediaDevices: Array<{ kind: string; deviceId: string; groupId: string; label: string }>;

  // Fonts (subset to expose)
  fonts: string[];
}

// ─── Entropy helpers ─────────────────────────────────────────────────────────

function seededRandom(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) & 0xffffffff;
    return (s >>> 0) / 0xffffffff;
  };
}

function pickFrom<T>(arr: T[], rng: () => number): T {
  return arr[Math.floor(rng() * arr.length)];
}

function randInt(min: number, max: number, rng: () => number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function randHex(len: number, rng: () => number): string {
  return Array.from({ length: len }, () =>
    Math.floor(rng() * 16).toString(16)
  ).join("");
}

// ─── Pools of realistic values ───────────────────────────────────────────────

interface UAEntry {
  ua: string; platform: string; oscpu: string; appVersion: string;
  platformType: FingerprintPlatform; isMobile: boolean; vendor: string;
  maxTouchPoints: number;
}

const UA_POOLS: Record<Exclude<FingerprintPlatform, "auto">, UAEntry[]> = {
  "desktop-mac": [
    { ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36", platform: "MacIntel", oscpu: "Intel Mac OS X 10_15_7", appVersion: "5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36", platformType: "desktop-mac", isMobile: false, vendor: "Google Inc.", maxTouchPoints: 0 },
    { ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36", platform: "MacIntel", oscpu: "Intel Mac OS X 10_15_7", appVersion: "5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36", platformType: "desktop-mac", isMobile: false, vendor: "Google Inc.", maxTouchPoints: 0 },
    { ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Safari/605.1.15", platform: "MacIntel", oscpu: "Intel Mac OS X 10_15_7", appVersion: "5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15", platformType: "desktop-mac", isMobile: false, vendor: "Apple Computer, Inc.", maxTouchPoints: 0 },
  ],
  "desktop-windows": [
    { ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36", platform: "Win32", oscpu: "Windows NT 10.0; Win64; x64", appVersion: "5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36", platformType: "desktop-windows", isMobile: false, vendor: "Google Inc.", maxTouchPoints: 0 },
    { ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36 Edg/135.0.0.0", platform: "Win32", oscpu: "Windows NT 10.0; Win64; x64", appVersion: "5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36", platformType: "desktop-windows", isMobile: false, vendor: "Google Inc.", maxTouchPoints: 0 },
    { ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36 Edg/136.0.0.0", platform: "Win32", oscpu: "Windows NT 10.0; Win64; x64", appVersion: "5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36", platformType: "desktop-windows", isMobile: false, vendor: "Google Inc.", maxTouchPoints: 0 },
    { ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:136.0) Gecko/20100101 Firefox/136.0", platform: "Win32", oscpu: "Windows NT 10.0; Win64; x64", appVersion: "5.0 (Windows)", platformType: "desktop-windows", isMobile: false, vendor: "", maxTouchPoints: 0 },
  ],
  "desktop-linux": [
    { ua: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36", platform: "Linux x86_64", oscpu: "Linux x86_64", appVersion: "5.0 (X11; Linux x86_64) AppleWebKit/537.36", platformType: "desktop-linux", isMobile: false, vendor: "Google Inc.", maxTouchPoints: 0 },
    { ua: "Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:136.0) Gecko/20100101 Firefox/136.0", platform: "Linux x86_64", oscpu: "Linux x86_64", appVersion: "5.0 (X11)", platformType: "desktop-linux", isMobile: false, vendor: "", maxTouchPoints: 0 },
  ],
  "mobile-android": [
    { ua: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.6478.122 Mobile Safari/537.36", platform: "Linux armv8l", oscpu: "Linux armv8l", appVersion: "5.0 (Linux; Android 14; Pixel 8)", platformType: "mobile-android", isMobile: true, vendor: "Google Inc.", maxTouchPoints: 5 },
    { ua: "Mozilla/5.0 (Linux; Android 14; SM-S928B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.6478.122 Mobile Safari/537.36 SamsungBrowser/27.0", platform: "Linux armv8l", oscpu: "Linux armv8l", appVersion: "5.0 (Linux; Android 14; SM-S928B)", platformType: "mobile-android", isMobile: true, vendor: "Google Inc.", maxTouchPoints: 5 },
    { ua: "Mozilla/5.0 (Linux; Android 14; 23049PCD8G) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.6478.122 Mobile Safari/537.36", platform: "Linux armv8l", oscpu: "Linux armv8l", appVersion: "5.0 (Linux; Android 14; 23049PCD8G)", platformType: "mobile-android", isMobile: true, vendor: "Google Inc.", maxTouchPoints: 5 },
    { ua: "Mozilla/5.0 (Linux; Android 13; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.6478.72 Mobile Safari/537.36", platform: "Linux armv8l", oscpu: "Linux armv8l", appVersion: "5.0 (Linux; Android 13; SM-A546E)", platformType: "mobile-android", isMobile: true, vendor: "Google Inc.", maxTouchPoints: 5 },
    { ua: "Mozilla/5.0 (Linux; Android 14; CPH2609) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.6478.122 Mobile Safari/537.36", platform: "Linux armv8l", oscpu: "Linux armv8l", appVersion: "5.0 (Linux; Android 14; CPH2609)", platformType: "mobile-android", isMobile: true, vendor: "Google Inc.", maxTouchPoints: 5 },
  ],
  "mobile-ios": [
    { ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_4_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Mobile/15E148 Safari/604.1", platform: "iPhone", oscpu: "iPhone OS 18_4_1", appVersion: "5.0 (iPhone; CPU iPhone OS 18_4_1 like Mac OS X)", platformType: "mobile-ios", isMobile: true, vendor: "Apple Computer, Inc.", maxTouchPoints: 5 },
    { ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_3_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3.2 Mobile/15E148 Safari/604.1", platform: "iPhone", oscpu: "iPhone OS 18_3_2", appVersion: "5.0 (iPhone; CPU iPhone OS 18_3_2 like Mac OS X)", platformType: "mobile-ios", isMobile: true, vendor: "Apple Computer, Inc.", maxTouchPoints: 5 },
    { ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/136.0.7103.91 Mobile/15E148 Safari/604.1", platform: "iPhone", oscpu: "iPhone OS 18_4", appVersion: "5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X)", platformType: "mobile-ios", isMobile: true, vendor: "Apple Computer, Inc.", maxTouchPoints: 5 },
    { ua: "Mozilla/5.0 (iPad; CPU OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Mobile/15E148 Safari/604.1", platform: "iPad", oscpu: "iPad OS 18_4", appVersion: "5.0 (iPad; CPU OS 18_4 like Mac OS X)", platformType: "mobile-ios", isMobile: true, vendor: "Apple Computer, Inc.", maxTouchPoints: 5 },
  ],
};

const WEBGL_POOL = [
  {
    vendor: "Google Inc. (Apple)", renderer: "ANGLE (Apple, Apple M2 Pro, OpenGL 4.1)",
    unmaskedVendor: "Apple", unmaskedRenderer: "Apple M2 Pro",
    shadingLanguageVersion: "WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)",
    version: "WebGL 2.0 (OpenGL ES 3.0 Chromium)",
  },
  {
    vendor: "Google Inc. (Apple)", renderer: "ANGLE (Apple, Apple M1, OpenGL 4.1)",
    unmaskedVendor: "Apple", unmaskedRenderer: "Apple M1",
    shadingLanguageVersion: "WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)",
    version: "WebGL 2.0 (OpenGL ES 3.0 Chromium)",
  },
  {
    vendor: "Google Inc. (NVIDIA Corporation)", renderer: "ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 3070/PCIe/SSE2, OpenGL 4.6.0)",
    unmaskedVendor: "NVIDIA Corporation", unmaskedRenderer: "NVIDIA GeForce RTX 3070/PCIe/SSE2",
    shadingLanguageVersion: "WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)",
    version: "WebGL 2.0 (OpenGL ES 3.0 Chromium)",
  },
  {
    vendor: "Google Inc. (Intel)", renderer: "ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11 vs_5_0 ps_5_0, D3D11)",
    unmaskedVendor: "Intel", unmaskedRenderer: "Intel(R) UHD Graphics 630 Direct3D11",
    shadingLanguageVersion: "WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)",
    version: "WebGL 2.0 (OpenGL ES 3.0 Chromium)",
  },
  {
    vendor: "Google Inc. (AMD)", renderer: "ANGLE (AMD, AMD Radeon RX 6700 XT Direct3D11 vs_5_0 ps_5_0, D3D11)",
    unmaskedVendor: "AMD", unmaskedRenderer: "AMD Radeon RX 6700 XT",
    shadingLanguageVersion: "WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)",
    version: "WebGL 2.0 (OpenGL ES 3.0 Chromium)",
  },
  {
    vendor: "Google Inc. (Apple)", renderer: "ANGLE (Apple, Apple M3, OpenGL 4.1)",
    unmaskedVendor: "Apple", unmaskedRenderer: "Apple M3",
    shadingLanguageVersion: "WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)",
    version: "WebGL 2.0 (OpenGL ES 3.0 Chromium)",
  },
];

const SCREEN_POOL = [
  { width: 2560, height: 1440, colorDepth: 30, pixelDepth: 30, pixelRatio: 2 },
  { width: 1920, height: 1080, colorDepth: 24, pixelDepth: 24, pixelRatio: 1 },
  { width: 2560, height: 1600, colorDepth: 30, pixelDepth: 30, pixelRatio: 2 },
  { width: 1440, height: 900,  colorDepth: 24, pixelDepth: 24, pixelRatio: 2 },
  { width: 1366, height: 768,  colorDepth: 24, pixelDepth: 24, pixelRatio: 1 },
  { width: 3840, height: 2160, colorDepth: 30, pixelDepth: 30, pixelRatio: 2 },
  { width: 2880, height: 1800, colorDepth: 30, pixelDepth: 30, pixelRatio: 2 },
];

const HARDWARE_CONCURRENCY_POOL = [4, 6, 8, 8, 10, 12, 16];
const DEVICE_MEMORY_POOL = [4, 8, 8, 16, 16, 32];

const COMMON_FONTS = [
  "Arial", "Arial Black", "Calibri", "Cambria", "Comic Sans MS", "Courier New",
  "Georgia", "Helvetica", "Impact", "Lucida Console", "Lucida Sans Unicode",
  "Microsoft Sans Serif", "Palatino Linotype", "Segoe UI", "Tahoma",
  "Times New Roman", "Trebuchet MS", "Verdana",
  "Gill Sans", "Optima", "Futura", "Baskerville", "Garamond",
];

// ─── Generator ───────────────────────────────────────────────────────────────

const ALL_PLATFORMS: Exclude<FingerprintPlatform, "auto">[] = [
  "desktop-mac", "desktop-windows", "desktop-linux",
  "mobile-android", "mobile-ios",
];

function generateFingerprint(
  profileId: string,
  platformType: FingerprintPlatform = "auto",
  seed?: number,
): AntiDetectFingerprint {
  const s = seed ?? [...profileId].reduce((a, c) => (a * 31 + c.charCodeAt(0)) & 0x7fffffff, 0x12345678);
  const rng = seededRandom(s);

  // Resolve platform
  const resolvedPlatform: Exclude<FingerprintPlatform, "auto"> =
    platformType === "auto" ? pickFrom(ALL_PLATFORMS, rng) : platformType;

  const uaEntry: UAEntry = pickFrom(UA_POOLS[resolvedPlatform], rng);
  const webgl = pickFrom(WEBGL_POOL, rng);

  // Screen: mobile platforms use smaller screens
  const mobileScreens = SCREEN_POOL.filter(s => s.width <= 430);
  const desktopScreens = SCREEN_POOL.filter(s => s.width >= 1366);
  const screenPool = uaEntry.isMobile ? mobileScreens : desktopScreens;
  const screen = pickFrom(screenPool.length ? screenPool : SCREEN_POOL, rng);

  // Hardware: mobile gets fewer cores/less RAM
  const cpuPool = uaEntry.isMobile ? [4, 6, 8] : HARDWARE_CONCURRENCY_POOL;
  const ramPool = uaEntry.isMobile ? [4, 6, 8] : DEVICE_MEMORY_POOL;

  // Font subset: 14–18 fonts chosen deterministically
  const fontCount = randInt(14, 18, rng);
  const shuffledFonts = [...COMMON_FONTS].sort(() => rng() - 0.5);
  const fonts = shuffledFonts.slice(0, fontCount);

  // Fake media device IDs
  const mediaDevices = [
    { kind: "audioinput",  deviceId: randHex(64, rng), groupId: randHex(64, rng), label: "" },
    { kind: "videoinput",  deviceId: randHex(64, rng), groupId: randHex(64, rng), label: "" },
    { kind: "audiooutput", deviceId: "default",        groupId: randHex(64, rng), label: "" },
  ];

  return {
    profileId,
    createdAt: new Date().toISOString(),
    platformType: resolvedPlatform,
    isMobile: uaEntry.isMobile,
    userAgent: uaEntry.ua,
    platform: uaEntry.platform,
    vendor: uaEntry.vendor,
    oscpu: uaEntry.oscpu,
    appVersion: uaEntry.appVersion,
    hardwareConcurrency: pickFrom(cpuPool, rng),
    deviceMemory: pickFrom(ramPool, rng),
    screen,
    languages: ["vi-VN", "vi", "en-US", "en"],
    timezone: "Asia/Ho_Chi_Minh",
    canvasSeed: randInt(1, 0xffff, rng),
    audioDrift: rng() * 0.0004 - 0.0002,
    rectJitter: rng() * 0.4 - 0.2,
    perfOffset: rng() * 100,
    webgl,
    mediaDevices,
    fonts,
  };
}

// ─── Storage ─────────────────────────────────────────────────────────────────

const PROFILES_DIR = join(homedir(), ".cascade-browser-profiles");

function fingerprintPath(profileId: string): string {
  return join(PROFILES_DIR, `fingerprint-${profileId}.json`);
}

export class FingerprintManager {
  get(profileId: string): AntiDetectFingerprint {
    const path = fingerprintPath(profileId);
    if (existsSync(path)) {
      try {
        return JSON.parse(readFileSync(path, "utf-8")) as AntiDetectFingerprint;
      } catch {
        // corrupt file — regenerate
      }
    }
    return this.generate(profileId);
  }

  generate(profileId: string, platform: FingerprintPlatform = "auto"): AntiDetectFingerprint {
    if (!existsSync(PROFILES_DIR)) mkdirSync(PROFILES_DIR, { recursive: true });
    const fp = generateFingerprint(profileId, platform);
    writeFileSync(fingerprintPath(profileId), JSON.stringify(fp, null, 2), "utf-8");
    return fp;
  }

  reset(profileId: string, platform: FingerprintPlatform = "auto"): AntiDetectFingerprint {
    return this.generate(profileId, platform);
  }

  list(): string[] {
    try {
      if (!existsSync(PROFILES_DIR)) return [];
      const { readdirSync } = { readdirSync: (p: string) => require("fs").readdirSync(p) } as never as typeof import("fs");
      return readdirSync(PROFILES_DIR)
        .filter((f: string) => f.startsWith("fingerprint-") && f.endsWith(".json"))
        .map((f: string) => f.replace("fingerprint-", "").replace(".json", ""));
    } catch {
      return [];
    }
  }

  /** Inject persistent fingerprint via CDP before page JS runs */
  async inject(client: CdpClient, profileId: string, platform?: FingerprintPlatform): Promise<AntiDetectFingerprint> {
    // If platform requested and differs from stored, regenerate
    const stored = existsSync(fingerprintPath(profileId))
      ? (JSON.parse(readFileSync(fingerprintPath(profileId), "utf-8")) as AntiDetectFingerprint)
      : null;
    const fp = (platform && stored?.platformType !== platform)
      ? this.generate(profileId, platform)
      : this.get(profileId);

    // UA override via CDP
    await client.send("Emulation.setUserAgentOverride", {
      userAgent: fp.userAgent,
      platform: fp.platform,
      acceptLanguage: fp.languages.join(","),
    });

    // Inject JS before all page scripts
    await client.send("Page.enable", {});
    await client.send("Page.addScriptToEvaluateOnNewDocument", {
      source: buildFingerprintScript(fp),
      worldName: "main",
    });

    return fp;
  }
}

export const fingerprintManager = new FingerprintManager();

// ─── Script builder ──────────────────────────────────────────────────────────

function buildFingerprintScript(fp: AntiDetectFingerprint): string {
  const s = fp.screen;
  const w = fp.webgl;
  const langs = JSON.stringify(fp.languages);
  const fonts = JSON.stringify(fp.fonts);
  const mediaDevices = JSON.stringify(fp.mediaDevices);

  return `
(function() {
  'use strict';

  // ── [1] Remove webdriver / cdc_ automation artifacts ──────────────────
  try {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined, configurable: true });
  } catch(e) {}
  try {
    const guard = Object.defineProperty;
    Object.defineProperty = function(obj, prop, desc) {
      if (typeof prop === 'string' && (prop.startsWith('cdc_') || prop.startsWith('$cdc_'))) return obj;
      return guard.call(this, obj, prop, desc);
    };
  } catch(e) {}

  // ── [2] chrome runtime object ─────────────────────────────────────────
  try {
    if (!window.chrome || !window.chrome.runtime) {
      window.chrome = {
        app: { isInstalled: false },
        runtime: { id: undefined },
        csi: () => ({}),
        loadTimes: () => ({
          requestTime: Date.now()/1000, startLoadTime: Date.now()/1000,
          commitLoadTime: Date.now()/1000, finishDocumentLoadTime: 0,
          finishLoadTime: 0, firstPaintTime: 0, firstPaintAfterLoadTime: 0,
          navigationType: 'Other', wasFetchedViaSpdy: false,
          wasNpnNegotiated: false, npnNegotiatedProtocol: 'unknown',
          wasAlternateProtocolAvailable: false, connectionInfo: 'http/1.1',
        }),
      };
    }
  } catch(e) {}

  // ── [3] Navigator ─────────────────────────────────────────────────────
  const navProps = {
    platform:            ${JSON.stringify(fp.platform)},
    vendor:              ${JSON.stringify(fp.vendor)},
    languages:           ${langs},
    language:            ${JSON.stringify(fp.languages[0])},
    hardwareConcurrency: ${fp.hardwareConcurrency},
    deviceMemory:        ${fp.deviceMemory},
    maxTouchPoints:      0,
    doNotTrack:          '1',
    cookieEnabled:       true,
    onLine:              true,
    pdfViewerEnabled:    true,
    appVersion:          ${JSON.stringify(fp.appVersion)},
  };
  for (const [k, v] of Object.entries(navProps)) {
    try { Object.defineProperty(navigator, k, { get: () => v, configurable: true }); } catch(e) {}
  }

  // Plugins
  try {
    const makePlugin = (name, desc, fn) => {
      const p = Object.create(Plugin.prototype);
      ['name','description','filename','length'].forEach((k,i) => {
        Object.defineProperty(p, k, { get: () => [name, desc, fn, 1][i] });
      });
      return p;
    };
    const pluginList = [
      makePlugin('PDF Viewer','Portable Document Format','internal-pdf-viewer'),
      makePlugin('Chrome PDF Viewer','Portable Document Format','internal-pdf-viewer'),
      makePlugin('Chromium PDF Viewer','Portable Document Format','internal-pdf-viewer'),
      makePlugin('Microsoft Edge PDF Viewer','Portable Document Format','internal-pdf-viewer'),
      makePlugin('WebKit built-in PDF','Portable Document Format','internal-pdf-viewer'),
    ];
    const arr = Object.create(PluginArray.prototype);
    pluginList.forEach((p,i) => { arr[i] = p; });
    Object.defineProperty(arr, 'length', { get: () => pluginList.length });
    arr.item = i => pluginList[i]; arr.namedItem = n => pluginList.find(p => p.name===n)??null; arr.refresh = ()=>{};
    Object.defineProperty(navigator, 'plugins', { get: () => arr, configurable: true });
  } catch(e) {}

  // mimeTypes
  try {
    const m = Object.create(MimeTypeArray.prototype);
    Object.defineProperty(m, 'length', { get: () => 2 });
    Object.defineProperty(navigator, 'mimeTypes', { get: () => m, configurable: true });
  } catch(e) {}

  // Connection
  try {
    Object.defineProperty(navigator, 'connection', {
      get: () => ({ rtt:50, downlink:10, effectiveType:'4g', saveData:false, type:'wifi',
        addEventListener:()=>{}, removeEventListener:()=>{} }),
      configurable: true,
    });
  } catch(e) {}

  // Battery
  try {
    const battLevel = ${(0.72 + fp.canvasSeed / 0xffff * 0.25).toFixed(3)};
    navigator.getBattery = () => Promise.resolve({
      charging: true, chargingTime: 0, dischargingTime: Infinity,
      level: battLevel, addEventListener:()=>{}, removeEventListener:()=>{},
    });
  } catch(e) {}

  // ── [4] Screen ────────────────────────────────────────────────────────
  try {
    const SR = { w:${s.width}, h:${s.height}, cd:${s.colorDepth}, pd:${s.pixelDepth}, pr:${s.pixelRatio} };
    [['width',SR.w],['height',SR.h],['availWidth',SR.w],['availHeight',SR.h-40],
     ['colorDepth',SR.cd],['pixelDepth',SR.pd]].forEach(([k,v]) => {
      try { Object.defineProperty(screen, k, { get:()=>v, configurable:true }); } catch(e) {}
    });
    try { Object.defineProperty(window, 'outerWidth',  { get:()=>SR.w, configurable:true }); } catch(e) {}
    try { Object.defineProperty(window, 'outerHeight', { get:()=>SR.h, configurable:true }); } catch(e) {}
    try { Object.defineProperty(window, 'devicePixelRatio', { get:()=>SR.pr, configurable:true }); } catch(e) {}
  } catch(e) {}

  // ── [5] Canvas noise — unique seed per profile, stable per session ────
  try {
    const CSEED = ${fp.canvasSeed};
    const noise = (x, y) => ((x * 3 + y * 7 + CSEED) & 0xFF) < 4 ? 1 : 0;
    const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
    const origGetImageData = CanvasRenderingContext2D.prototype.getImageData;
    HTMLCanvasElement.prototype.toDataURL = function(type, q) {
      const ctx = this.getContext('2d');
      if (ctx && this.width > 16 && this.height > 16) {
        const id = ctx.getImageData(0, 0, this.width, this.height);
        for (let i = 0; i < id.data.length; i+=4) {
          const px = (i/4)%this.width, py = Math.floor((i/4)/this.width);
          id.data[i]   = Math.min(255, id.data[i]   + noise(px,py));
          id.data[i+1] = Math.min(255, id.data[i+1] + noise(px+1,py));
          id.data[i+2] = Math.min(255, id.data[i+2] + noise(px,py+1));
        }
        ctx.putImageData(id, 0, 0);
      }
      return origToDataURL.call(this, type, q);
    };
    CanvasRenderingContext2D.prototype.getImageData = function(x, y, w, h) {
      const id = origGetImageData.call(this, x, y, w, h);
      for (let i = 0; i < id.data.length; i+=4) {
        const px = (i/4)%w, py = Math.floor((i/4)/w);
        id.data[i]   = Math.min(255, id.data[i]   + noise(px,py));
        id.data[i+1] = Math.min(255, id.data[i+1] + noise(px+1,py));
        id.data[i+2] = Math.min(255, id.data[i+2] + noise(px,py+1));
      }
      return id;
    };
  } catch(e) {}

  // ── [6] WebGL fingerprint ─────────────────────────────────────────────
  try {
    const GL_VENDOR=0x1F00, GL_RENDERER=0x1F01, UNMASKED_V=0x9245, UNMASKED_R=0x9246;
    const GL_VERSION=0x1F02, SHADING_LANG=0x8B8C;
    const patchGetParam = (proto) => {
      const orig = proto.getParameter;
      proto.getParameter = function(p) {
        if (p===GL_VENDOR)   return ${JSON.stringify(w.vendor)};
        if (p===GL_RENDERER) return ${JSON.stringify(w.renderer)};
        if (p===UNMASKED_V)  return ${JSON.stringify(w.unmaskedVendor)};
        if (p===UNMASKED_R)  return ${JSON.stringify(w.unmaskedRenderer)};
        if (p===GL_VERSION)  return ${JSON.stringify(w.version)};
        if (p===SHADING_LANG) return ${JSON.stringify(w.shadingLanguageVersion)};
        return orig.call(this, p);
      };
    };
    patchGetParam(WebGLRenderingContext.prototype);
    if (typeof WebGL2RenderingContext !== 'undefined') patchGetParam(WebGL2RenderingContext.prototype);
    const patchExt = (proto) => {
      const orig = proto.getExtension;
      proto.getExtension = function(name) {
        if (name === 'WEBGL_debug_renderer_info') return null;
        return orig.call(this, name);
      };
    };
    patchExt(WebGLRenderingContext.prototype);
    if (typeof WebGL2RenderingContext !== 'undefined') patchExt(WebGL2RenderingContext.prototype);
  } catch(e) {}

  // ── [7] AudioContext noise ────────────────────────────────────────────
  try {
    const ADRIFT = ${fp.audioDrift.toFixed(6)};
    const patchAudio = (Cls) => {
      if (!Cls) return;
      const orig = Cls.prototype.createAnalyser;
      Cls.prototype.createAnalyser = function() {
        const a = orig.call(this);
        const o = a.getFloatFrequencyData.bind(a);
        a.getFloatFrequencyData = function(arr) { o(arr); for(let i=0;i<arr.length;i++) arr[i]+=ADRIFT; };
        return a;
      };
    };
    patchAudio(AudioContext);
    patchAudio(window.OfflineAudioContext);
  } catch(e) {}

  // ── [8] ClientRects jitter ────────────────────────────────────────────
  try {
    const J = ${fp.rectJitter.toFixed(4)};
    const patchRect = (r) => {
      if (!r) return r;
      const orig = r;
      return new Proxy(orig, {
        get(t, k) {
          const v = t[k];
          if (['x','y','left','top','right','bottom'].includes(k) && typeof v==='number') return v + J;
          return typeof v==='function' ? v.bind(t) : v;
        }
      });
    };
    const origGBCR = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function() { return patchRect(origGBCR.call(this)); };
    const origGCR = Element.prototype.getClientRects;
    Element.prototype.getClientRects = function() {
      const rects = origGCR.call(this);
      return new Proxy(rects, { get(t,k) { return typeof k==='string' && !isNaN(+k) ? patchRect(t[+k]) : t[k]; } });
    };
  } catch(e) {}

  // ── [9] Performance.now jitter ────────────────────────────────────────
  try {
    const PO = ${fp.perfOffset.toFixed(2)};
    const origNow = performance.now.bind(performance);
    performance.now = function() { return origNow() + PO + Math.random() * 0.1; };
  } catch(e) {}

  // ── [10] WebRTC leak prevention ───────────────────────────────────────
  try {
    const origRTCPC = window.RTCPeerConnection;
    if (origRTCPC) {
      window.RTCPeerConnection = function(config, constraints) {
        if (config && config.iceServers) {
          config = { ...config, iceServers: [] };
        }
        return new origRTCPC(config, constraints);
      };
      Object.assign(window.RTCPeerConnection, origRTCPC);
      window.RTCPeerConnection.prototype = origRTCPC.prototype;
    }
  } catch(e) {}

  // ── [11] MediaDevices — fake persistent IDs ───────────────────────────
  try {
    const FAKE_DEVICES = ${mediaDevices};
    if (navigator.mediaDevices) {
      const origEnum = navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices);
      navigator.mediaDevices.enumerateDevices = async function() {
        const real = await origEnum();
        return real.map((d, i) => {
          const fake = FAKE_DEVICES[i % FAKE_DEVICES.length];
          return Object.defineProperties(Object.create(InputDeviceInfo.prototype || Object.prototype), {
            deviceId: { get:()=>fake.deviceId }, groupId: { get:()=>fake.groupId },
            kind: { get:()=>d.kind }, label: { get:()=>'' },
            toJSON: { value:()=>({deviceId:fake.deviceId, groupId:fake.groupId, kind:d.kind, label:''}) },
          });
        });
      };
    }
  } catch(e) {}

  // ── [12] Font availability — controlled subset ────────────────────────
  try {
    const ALLOWED = new Set(${fonts});
    if (document.fonts) {
      const origCheck = document.fonts.check.bind(document.fonts);
      document.fonts.check = function(font, text) {
        const m = font.match(/['"]([^'"]+)['"]/);
        if (m && !ALLOWED.has(m[1])) return false;
        return origCheck(font, text);
      };
    }
  } catch(e) {}

  // ── [13] Timezone ─────────────────────────────────────────────────────
  try {
    const TZ = ${JSON.stringify(fp.timezone)};
    const origDTF = Intl.DateTimeFormat;
    Intl.DateTimeFormat = function(locale, opts) {
      if (!opts || !opts.timeZone) opts = { ...(opts||{}), timeZone: TZ };
      return new origDTF(locale, opts);
    };
    Intl.DateTimeFormat.prototype = origDTF.prototype;
    Intl.DateTimeFormat.supportedLocalesOf = origDTF.supportedLocalesOf;
  } catch(e) {}

  // ── [14] Notification default ─────────────────────────────────────────
  try {
    Object.defineProperty(Notification, 'permission', { get:()=>'default', configurable:true });
  } catch(e) {}

  // ── [15] Permissions API ──────────────────────────────────────────────
  try {
    const origQuery = Permissions.prototype.query;
    Permissions.prototype.query = function(p) {
      if (['notifications','push','midi','camera','microphone','background-sync'].includes(p.name)) {
        return Promise.resolve(Object.assign(Object.create(PermissionStatus.prototype),
          { state:'prompt', onchange:null, addEventListener:()=>{}, removeEventListener:()=>{}, dispatchEvent:()=>true }));
      }
      return origQuery.call(this, p);
    };
  } catch(e) {}

})();
`;
}
