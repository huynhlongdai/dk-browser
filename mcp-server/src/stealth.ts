/**
 * DK Browser — Stealth / Anti-Detection Module
 *
 * Layers of protection:
 *  1. Chrome launch flags   – remove automation indicators at process level
 *  2. CDP UA override       – set realistic User-Agent / platform
 *  3. Page script injection – spoof navigator, WebGL, canvas, audio, permissions…
 */

import type { CdpClient } from "./cdp-client.js";

// ─── 1. Launch flags ────────────────────────────────────────────────────────

/** Append these to Chrome args to remove obvious automation fingerprints */
export const STEALTH_LAUNCH_ARGS: string[] = [
  // Suppress automation warning banner (Chrome 124+)
  // Note: --disable-blink-features=AutomationControlled triggers a warning in Chrome 136+
  // Use --test-type instead; webdriver=undefined is handled in JS injection layer
  "--test-type",
  "--disable-infobars",
  "--no-first-run",
  "--no-default-browser-check",
  // Disable features that leak automation
  "--disable-dev-shm-usage",
  "--disable-component-extensions-with-background-pages",
  // More realistic window
  "--window-size=1920,1080",
  "--start-maximized",
  // Reduce timing jitter detectable by JS
  "--disable-background-timer-throttling",
  "--disable-backgrounding-occluded-windows",
  "--disable-ipc-flooding-protection",
  // Prevent headless-style fingerprints even in headed mode
  "--disable-renderer-backgrounding",
  // Disable safe-browsing pings
  "--safebrowsing-disable-auto-update",
  "--disable-client-side-phishing-detection",
  // Language
  "--lang=vi-VN",
  "--accept-lang=vi-VN,vi,en-US,en",
];

// ─── 2. Realistic browser profiles ─────────────────────────────────────────

export interface BrowserProfile {
  name: string;
  userAgent: string;
  platform: string;
  vendor: string;
  screen: { width: number; height: number; depth: number };
  hardwareConcurrency: number;
  deviceMemory: number;
  languages: string[];
  timezone: string;
}

export const BROWSER_PROFILES: BrowserProfile[] = [
  {
    name: "Chrome 124 / macOS M2",
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    platform: "MacIntel",
    vendor: "Google Inc.",
    screen: { width: 2560, height: 1600, depth: 30 },
    hardwareConcurrency: 10,
    deviceMemory: 8,
    languages: ["vi-VN", "vi", "en-US", "en"],
    timezone: "Asia/Ho_Chi_Minh",
  },
  {
    name: "Chrome 123 / Windows 11",
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36",
    platform: "Win32",
    vendor: "Google Inc.",
    screen: { width: 1920, height: 1080, depth: 24 },
    hardwareConcurrency: 8,
    deviceMemory: 8,
    languages: ["vi-VN", "vi", "en-US", "en"],
    timezone: "Asia/Ho_Chi_Minh",
  },
  {
    name: "Chrome 122 / macOS Intel",
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
    platform: "MacIntel",
    vendor: "Google Inc.",
    screen: { width: 1440, height: 900, depth: 24 },
    hardwareConcurrency: 8,
    deviceMemory: 16,
    languages: ["vi-VN", "vi", "en-US", "en"],
    timezone: "Asia/Ho_Chi_Minh",
  },
];

export function pickProfile(seed?: string): BrowserProfile {
  const idx = seed
    ? Math.abs([...seed].reduce((a, c) => a + c.charCodeAt(0), 0)) % BROWSER_PROFILES.length
    : Math.floor(Math.random() * BROWSER_PROFILES.length);
  return BROWSER_PROFILES[idx];
}

// ─── 3. CDP stealth injection ───────────────────────────────────────────────

/** Apply UA override via CDP Emulation API */
export async function applyStealthUA(client: CdpClient, profile: BrowserProfile): Promise<void> {
  await client.send("Emulation.setUserAgentOverride", {
    userAgent: profile.userAgent,
    platform: profile.platform,
    acceptLanguage: profile.languages.join(","),
  });
}

/** Build the JS stealth payload injected on every new document */
function buildStealthScript(p: BrowserProfile): string {
  return `
(function() {
  'use strict';

  // ── Remove webdriver flag ──────────────────────────────────────────────
  try {
    Object.defineProperty(navigator, 'webdriver', {
      get: () => undefined,
      configurable: true,
    });
  } catch(e) {}

  // ── Remove cdc_ automation keys ───────────────────────────────────────
  try {
    const cdcKeys = Object.keys(window).filter(k => k.startsWith('cdc_') || k.startsWith('$cdc_'));
    cdcKeys.forEach(k => { try { delete window[k]; } catch(e) {} });
    // Continuously guard against re-injection
    const origDefProp = Object.defineProperty;
    Object.defineProperty = function(obj, prop, desc) {
      if (typeof prop === 'string' && (prop.startsWith('cdc_') || prop.startsWith('$cdc_'))) return obj;
      return origDefProp(obj, prop, desc);
    };
  } catch(e) {}

  // ── Realistic chrome object ────────────────────────────────────────────
  try {
    if (!window.chrome || !window.chrome.runtime) {
      window.chrome = {
        app: { isInstalled: false, InstallState: { DISABLED: 'disabled', INSTALLED: 'installed', NOT_INSTALLED: 'not_installed' }, RunningState: { CANNOT_RUN: 'cannot_run', READY_TO_RUN: 'ready_to_run', RUNNING: 'running' } },
        runtime: {
          OnInstalledReason: { CHROME_UPDATE: 'chrome_update', INSTALL: 'install', SHARED_MODULE_UPDATE: 'shared_module_update', UPDATE: 'update' },
          OnRestartRequiredReason: { APP_UPDATE: 'app_update', OS_UPDATE: 'os_update', PERIODIC: 'periodic' },
          PlatformArch: { ARM: 'arm', ARM64: 'arm64', MIPS: 'mips', MIPS64: 'mips64', X86_32: 'x86-32', X86_64: 'x86-64' },
          PlatformNaclArch: { ARM: 'arm', MIPS: 'mips', MIPS64: 'mips64', X86_32: 'x86-32', X86_64: 'x86-64' },
          PlatformOs: { ANDROID: 'android', CROS: 'cros', LINUX: 'linux', MAC: 'mac', OPENBSD: 'openbsd', WIN: 'win' },
          RequestUpdateCheckStatus: { NO_UPDATE: 'no_update', THROTTLED: 'throttled', UPDATE_AVAILABLE: 'update_available' },
        },
        csi: () => ({}),
        loadTimes: () => ({ requestTime: Date.now() / 1000, startLoadTime: Date.now() / 1000, commitLoadTime: Date.now() / 1000, finishDocumentLoadTime: 0, finishLoadTime: 0, firstPaintTime: 0, firstPaintAfterLoadTime: 0, navigationType: 'Other', wasFetchedViaSpdy: false, wasNpnNegotiated: false, npnNegotiatedProtocol: 'unknown', wasAlternateProtocolAvailable: false, connectionInfo: 'http/1.1' }),
      };
    }
  } catch(e) {}

  // ── Navigator overrides ────────────────────────────────────────────────
  const navOverrides = {
    platform:            { get: () => ${JSON.stringify(p.platform)} },
    vendor:              { get: () => ${JSON.stringify(p.vendor)} },
    languages:           { get: () => ${JSON.stringify(p.languages)} },
    language:            { get: () => ${JSON.stringify(p.languages[0])} },
    hardwareConcurrency: { get: () => ${p.hardwareConcurrency} },
    deviceMemory:        { get: () => ${p.deviceMemory} },
    maxTouchPoints:      { get: () => 0 },
    doNotTrack:          { get: () => '1' },
    cookieEnabled:       { get: () => true },
    onLine:              { get: () => true },
    pdfViewerEnabled:    { get: () => true },
    plugins: {
      get: () => {
        const PluginArray = Object.getPrototypeOf(navigator.plugins).constructor;
        const arr = Object.create(PluginArray.prototype);
        const fakePlugin = (name, desc, filename) => {
          const p = Object.create(Plugin.prototype);
          Object.defineProperties(p, {
            name: { get: () => name }, description: { get: () => desc },
            filename: { get: () => filename }, length: { get: () => 1 },
          });
          return p;
        };
        const plugins = [
          fakePlugin('PDF Viewer', 'Portable Document Format', 'internal-pdf-viewer'),
          fakePlugin('Chrome PDF Viewer', 'Portable Document Format', 'internal-pdf-viewer'),
          fakePlugin('Chromium PDF Viewer', 'Portable Document Format', 'internal-pdf-viewer'),
          fakePlugin('Microsoft Edge PDF Viewer', 'Portable Document Format', 'internal-pdf-viewer'),
          fakePlugin('WebKit built-in PDF', 'Portable Document Format', 'internal-pdf-viewer'),
        ];
        plugins.forEach((p, i) => { arr[i] = p; });
        Object.defineProperty(arr, 'length', { get: () => plugins.length });
        arr.item = (i) => plugins[i];
        arr.namedItem = (n) => plugins.find(p => p.name === n) ?? null;
        arr.refresh = () => {};
        return arr;
      }
    },
    mimeTypes: {
      get: () => {
        const m = Object.create(MimeTypeArray.prototype);
        Object.defineProperty(m, 'length', { get: () => 2 });
        return m;
      }
    },
  };
  try {
    for (const [key, desc] of Object.entries(navOverrides)) {
      try { Object.defineProperty(navigator, key, { ...desc, configurable: true }); } catch(e) {}
    }
  } catch(e) {}

  // ── Screen overrides ──────────────────────────────────────────────────
  try {
    const S = { width: ${p.screen.width}, height: ${p.screen.height}, depth: ${p.screen.depth} };
    Object.defineProperty(screen, 'width',       { get: () => S.width  });
    Object.defineProperty(screen, 'height',      { get: () => S.height });
    Object.defineProperty(screen, 'availWidth',  { get: () => S.width  });
    Object.defineProperty(screen, 'availHeight', { get: () => S.height - 40 });
    Object.defineProperty(screen, 'colorDepth',  { get: () => S.depth  });
    Object.defineProperty(screen, 'pixelDepth',  { get: () => S.depth  });
    Object.defineProperty(window, 'outerWidth',  { get: () => S.width  });
    Object.defineProperty(window, 'outerHeight', { get: () => S.height });
    Object.defineProperty(window, 'devicePixelRatio', { get: () => ${p.screen.depth > 24 ? 2 : 1} });
  } catch(e) {}

  // ── WebGL fingerprint spoofing ────────────────────────────────────────
  try {
    const origGetParam = WebGLRenderingContext.prototype.getParameter;
    const GL_VENDOR   = 0x1F00;
    const GL_RENDERER = 0x1F01;
    const UNMASKED_VENDOR_WEBGL   = 0x9245;
    const UNMASKED_RENDERER_WEBGL = 0x9246;

    WebGLRenderingContext.prototype.getParameter = function(param) {
      if (param === GL_VENDOR)             return 'Google Inc. (Apple)';
      if (param === GL_RENDERER)           return 'ANGLE (Apple, Apple M2 Pro, OpenGL 4.1)';
      if (param === UNMASKED_VENDOR_WEBGL)   return 'Apple';
      if (param === UNMASKED_RENDERER_WEBGL) return 'Apple M2 Pro';
      return origGetParam.call(this, param);
    };
    WebGL2RenderingContext.prototype.getParameter =
      WebGLRenderingContext.prototype.getParameter;

    // Spoof supported extensions to look consistent
    const origGetExt = WebGLRenderingContext.prototype.getExtension;
    const blockedExt = new Set(['WEBGL_debug_renderer_info']); // prevent leaking real GPU via old API
    WebGLRenderingContext.prototype.getExtension = function(name) {
      if (blockedExt.has(name)) return null;
      return origGetExt.call(this, name);
    };
    WebGL2RenderingContext.prototype.getExtension =
      WebGLRenderingContext.prototype.getExtension;
  } catch(e) {}

  // ── Canvas fingerprint noise ──────────────────────────────────────────
  try {
    const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
    const origGetImageData = CanvasRenderingContext2D.prototype.getImageData;
    const origToBlob = HTMLCanvasElement.prototype.toBlob;

    // Consistent per-session seed so noise doesn't change on every call (same page = same fingerprint)
    const SEED = Math.floor(Math.random() * 0xFFFF);
    const noiseByte = (x, y) => ((x * 3 + y * 7 + SEED) & 0xFF) < 4 ? 1 : 0;

    HTMLCanvasElement.prototype.toDataURL = function(type, quality) {
      const ctx = this.getContext('2d');
      if (ctx && this.width > 0 && this.height > 0) {
        const data = ctx.getImageData(0, 0, this.width, this.height);
        for (let i = 0; i < data.data.length; i += 4) {
          const x = (i / 4) % this.width, y = Math.floor((i / 4) / this.width);
          data.data[i]   += noiseByte(x, y);
          data.data[i+1] += noiseByte(x+1, y);
          data.data[i+2] += noiseByte(x, y+1);
        }
        ctx.putImageData(data, 0, 0);
      }
      return origToDataURL.call(this, type, quality);
    };
  } catch(e) {}

  // ── AudioContext fingerprint noise ────────────────────────────────────
  try {
    const origCreateAnalyser = AudioContext.prototype.createAnalyser;
    AudioContext.prototype.createAnalyser = function() {
      const analyser = origCreateAnalyser.call(this);
      const origGetFloat = analyser.getFloatFrequencyData.bind(analyser);
      analyser.getFloatFrequencyData = function(array) {
        origGetFloat(array);
        for (let i = 0; i < array.length; i++) {
          array[i] += (Math.random() * 0.0002 - 0.0001);
        }
      };
      return analyser;
    };
  } catch(e) {}

  // ── Permissions API ───────────────────────────────────────────────────
  try {
    const origQuery = Permissions.prototype.query;
    Permissions.prototype.query = function(params) {
      if (['notifications', 'push', 'midi', 'camera', 'microphone', 'background-sync'].includes(params.name)) {
        return Promise.resolve(Object.assign(Object.create(PermissionStatus.prototype), {
          state: 'prompt', status: 'prompt', onchange: null,
          addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => true,
        }));
      }
      return origQuery.call(this, params);
    };
  } catch(e) {}

  // ── Notification ──────────────────────────────────────────────────────
  try {
    Object.defineProperty(Notification, 'permission', { get: () => 'default' });
  } catch(e) {}

  // ── Connection (network info) ─────────────────────────────────────────
  try {
    Object.defineProperty(navigator, 'connection', {
      get: () => ({
        rtt: 50, downlink: 10, effectiveType: '4g',
        saveData: false, type: 'wifi',
        addEventListener: () => {}, removeEventListener: () => {},
      }),
      configurable: true,
    });
  } catch(e) {}

  // ── Battery API ───────────────────────────────────────────────────────
  try {
    navigator.getBattery = () => Promise.resolve({
      charging: true, chargingTime: 0, dischargingTime: Infinity,
      level: 0.87 + Math.random() * 0.1,
      addEventListener: () => {}, removeEventListener: () => {},
    });
  } catch(e) {}

  // ── iframe contentWindow.navigator.webdriver ──────────────────────────
  try {
    const origAttach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function(init) {
      return origAttach.call(this, { ...init, mode: 'closed' });
    };
  } catch(e) {}

  // ── Timezone ──────────────────────────────────────────────────────────
  try {
    const tz = ${JSON.stringify(p.timezone)};
    const origDateTF = Intl.DateTimeFormat;
    const patchedDTF = function(locale, options) {
      if (!options || !options.timeZone) {
        options = { ...(options || {}), timeZone: tz };
      }
      return new origDateTF(locale, options);
    };
    patchedDTF.prototype = origDateTF.prototype;
    patchedDTF.supportedLocalesOf = origDateTF.supportedLocalesOf;
    Intl.DateTimeFormat = patchedDTF;
  } catch(e) {}

})();
`;
}

/** Inject stealth scripts via Page.addScriptToEvaluateOnNewDocument — runs before page JS */
export async function injectStealthScripts(
  client: CdpClient,
  profile: BrowserProfile
): Promise<void> {
  await client.send("Page.enable", {});
  const stealthResult = await client.send("Page.addScriptToEvaluateOnNewDocument", {
    source: buildStealthScript(profile),
  }) as { identifier: string };
  if (stealthResult?.identifier) {
    client.registeredScriptIds.push(stealthResult.identifier);
  }
}

/** Full stealth setup: UA override + script injection */
export async function applyFullStealth(
  client: CdpClient,
  profileId?: string
): Promise<BrowserProfile> {
  const profile = pickProfile(profileId);
  await applyStealthUA(client, profile);
  await injectStealthScripts(client, profile);
  return profile;
}
