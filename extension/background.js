/**
 * DK Browser — background.js (Service Worker)
 *
 * Responsibilities:
 *  1. Maintain profile registry (windowId ↔ profileId mapping)
 *  2. Relay tab/window events to popup via chrome.storage
 *  3. Listen for messages from content scripts
 *  4. Manage visual overlay injection state
 */

const STORAGE_KEY_PROFILES = "dk_profiles";
const STORAGE_KEY_STATUS = "dk_status";

// Keep-alive: ping every 25s so service worker doesn't get terminated
chrome.alarms.create("dk_keepalive", { periodInMinutes: 25 / 60 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "dk_keepalive") {
    // Accessing storage keeps the SW alive; reconnect WS if dropped
    chrome.storage.local.get("dk_status").catch(() => {});
  }
});

/** @type {Map<number, {id: string, name: string, color: string}>} windowId → profile */
const windowProfileMap = new Map();

/** @type {{id: string, name: string, color: string}[]} */
let profileList = [];

// ─── Initialization ───────────────────────────────────────────────────────────

async function init() {
  const stored = await chrome.storage.local.get(STORAGE_KEY_PROFILES);
  if (stored[STORAGE_KEY_PROFILES]) {
    profileList = stored[STORAGE_KEY_PROFILES];
    for (const p of profileList) {
      if (p.windowId != null) {
        windowProfileMap.set(p.windowId, p);
      }
    }
  }
  await refreshWindowList();
}

init();

// ─── Window / Tab Tracking ────────────────────────────────────────────────────

async function refreshWindowList() {
  const windows = await chrome.windows.getAll({ populate: true });
  await chrome.storage.local.set({
    [STORAGE_KEY_STATUS]: {
      windows: windows.map((w) => ({
        id: w.id,
        focused: w.focused,
        tabCount: w.tabs?.length ?? 0,
        activeTab: w.tabs?.find((t) => t.active)?.url ?? "",
        profileId: w.id != null ? getProfileForWindow(w.id) : null,
      })),
      updatedAt: Date.now(),
    },
  });
}

function getProfileForWindow(windowId) {
  return windowProfileMap.get(windowId)?.id ?? null;
}

chrome.windows.onCreated.addListener(() => refreshWindowList());
chrome.windows.onRemoved.addListener(() => refreshWindowList());
chrome.tabs.onUpdated.addListener(() => refreshWindowList());
chrome.tabs.onCreated.addListener(() => refreshWindowList());
chrome.tabs.onRemoved.addListener(() => refreshWindowList());

// ─── Message Handling ─────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "assign_profile") {
    handleAssignProfile(message.windowId, message.profile).then(sendResponse);
    return true;
  }

  if (message.type === "get_status") {
    chrome.storage.local.get(STORAGE_KEY_STATUS).then((data) => {
      sendResponse(data[STORAGE_KEY_STATUS] ?? { windows: [] });
    });
    return true;
  }

  if (message.type === "show_overlay") {
    injectOverlay(message.tabId, message.profileName, message.color);
    sendResponse({ ok: true });
    return true;
  }

  if (message.type === "hide_overlay") {
    removeOverlay(message.tabId);
    sendResponse({ ok: true });
    return true;
  }
});

// ─── Profile Assignment ───────────────────────────────────────────────────────

async function handleAssignProfile(windowId, profile) {
  windowProfileMap.set(windowId, profile);

  const existing = profileList.findIndex((p) => p.id === profile.id);
  if (existing >= 0) {
    profileList[existing] = { ...profileList[existing], ...profile, windowId };
  } else {
    profileList.push({ ...profile, windowId });
  }

  await chrome.storage.local.set({ [STORAGE_KEY_PROFILES]: profileList });
  await refreshWindowList();
  return { ok: true };
}

// ─── Overlay Injection ────────────────────────────────────────────────────────

async function injectOverlay(tabId, profileName, color) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: (name, col) => {
        const existing = document.getElementById("dk-overlay-badge");
        if (existing) existing.remove();

        const badge = document.createElement("div");
        badge.id = "dk-overlay-badge";
        badge.style.cssText = `
          position: fixed;
          top: 8px;
          right: 8px;
          z-index: 2147483647;
          background: ${col};
          color: white;
          font-family: -apple-system, BlinkMacSystemFont, sans-serif;
          font-size: 11px;
          font-weight: 600;
          padding: 3px 8px;
          border-radius: 4px;
          box-shadow: 0 2px 8px rgba(0,0,0,0.3);
          pointer-events: none;
          letter-spacing: 0.02em;
        `;
        badge.textContent = `⚡ DK: ${name}`;
        document.body.appendChild(badge);
      },
      args: [profileName, color ?? "#6366f1"],
    });
  } catch (e) {
    console.warn("DK Browser: overlay injection failed", e);
  }
}

async function removeOverlay(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        document.getElementById("dk-overlay-badge")?.remove();
      },
    });
  } catch (e) {
    // tab may be closed
  }
}

// ─── Debugger Relay ───────────────────────────────────────────────────────────

chrome.debugger.onDetach.addListener((source) => {
  console.log("DK Browser: debugger detached from", source);
});

// ─── WebSocket Bridge to MCP Server ──────────────────────────────────────────
// Connects to the MCP server's WS bridge (ws://127.0.0.1:9009)
// and relays chrome.tabs / chrome.scripting commands.

const WS_BRIDGE_URL = "ws://127.0.0.1:9009";
const WS_RECONNECT_DELAY_MS = 3000;

let wsBridge = null;
let wsReconnectTimer = null;

function connectBridge() {
  if (wsBridge && (wsBridge.readyState === WebSocket.OPEN || wsBridge.readyState === WebSocket.CONNECTING)) {
    return;
  }

  try {
    wsBridge = new WebSocket(WS_BRIDGE_URL);
  } catch (e) {
    scheduleReconnect();
    return;
  }

  wsBridge.onopen = () => {
    console.log("DK Browser: bridge connected to MCP server");
    clearTimeout(wsReconnectTimer);
    chrome.storage.local.set({ dk_bridge_connected: true });
  };

  wsBridge.onclose = () => {
    console.log("DK Browser: bridge disconnected");
    wsBridge = null;
    chrome.storage.local.set({ dk_bridge_connected: false });
    scheduleReconnect();
  };

  wsBridge.onerror = () => {
    // onclose will fire after onerror, no need to handle separately
  };

  wsBridge.onmessage = async (event) => {
    let cmd;
    try {
      cmd = JSON.parse(event.data);
    } catch {
      return;
    }

    const { id, method, params } = cmd;
    let result = null;
    let error = null;

    try {
      result = await dispatchBridgeCommand(method, params ?? {});
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }

    if (wsBridge && wsBridge.readyState === WebSocket.OPEN) {
      wsBridge.send(JSON.stringify({ id, result, error }));
    }
  };
}

function scheduleReconnect() {
  clearTimeout(wsReconnectTimer);
  wsReconnectTimer = setTimeout(connectBridge, WS_RECONNECT_DELAY_MS);
}

/**
 * Ensure dk-overlay.js is injected in the given tab.
 * Safe to call multiple times — the content script guards itself with __dkOverlayInit.
 */
async function ensureContentScript(tabId) {
  try {
    const pong = await chrome.tabs.sendMessage(tabId, { type: "CONTENT_PING" });
    if (pong?.ok) return; // already injected
  } catch {}
  // Not injected — inject now
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["content-scripts/dk-overlay.js"],
  });
}

/**
 * Dispatch a command from the MCP server to Chrome APIs.
 * Supported methods match what ws-bridge.ts sends.
 */
async function dispatchBridgeCommand(method, params) {
  switch (method) {
    // ── Tab queries ──────────────────────────────────────────────────────────
    case "tabs.query": {
      return chrome.tabs.query(params.currentWindow === false ? {} : { currentWindow: true });
    }

    case "tabs.get": {
      return chrome.tabs.get(params.tabId);
    }

    case "tabs.waitForLoad": {
      const targetTabId = params.tabId;
      const timeoutMs   = params.timeout ?? 30000;
      // Check if already complete
      const existing = await chrome.tabs.get(targetTabId);
      if (existing.status === "complete") return { ok: true, status: "complete" };
      // Wait for onUpdated event
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          chrome.tabs.onUpdated.removeListener(listener);
          resolve({ ok: false, status: "timeout" });
        }, timeoutMs);
        function listener(tid, changeInfo) {
          if (tid !== targetTabId) return;
          if (changeInfo.status === "complete") {
            clearTimeout(timer);
            chrome.tabs.onUpdated.removeListener(listener);
            resolve({ ok: true, status: "complete" });
          }
        }
        chrome.tabs.onUpdated.addListener(listener);
      });
    }

    case "tabs.activate": {
      const t = await chrome.tabs.get(params.tabId);
      await chrome.windows.update(t.windowId, { focused: true });
      await chrome.tabs.update(params.tabId, { active: true });
      return { ok: true };
    }

    case "tabs.update": {
      return chrome.tabs.update(params.tabId, { url: params.url });
    }

    case "tabs.create": {
      const opts = { url: params.url ?? "about:blank" };
      if (params.windowId != null) opts.windowId = params.windowId;
      return chrome.tabs.create(opts);
    }

    case "tabs.remove": {
      await chrome.tabs.remove(params.tabId);
      return { ok: true };
    }

    // ── Screenshot ───────────────────────────────────────────────────────────
    case "tabs.captureVisibleTab": {
      // Switch to the tab first so captureVisibleTab works
      const tab = await chrome.tabs.get(params.tabId);
      await chrome.windows.update(tab.windowId, { focused: true });
      await chrome.tabs.update(params.tabId, { active: true });
      // Small delay for tab to become visible
      await new Promise((r) => setTimeout(r, 200));
      return chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
    }

    // ── Scripting ────────────────────────────────────────────────────────────
    case "scripting.click": {
      const results = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        func: (sel) => {
          const el = document.querySelector(sel);
          if (!el) return { found: false };
          el.click();
          return { found: true, tag: el.tagName };
        },
        args: [params.selector],
      });
      return results[0]?.result ?? { found: false };
    }

    case "scripting.type": {
      await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        func: (sel, text) => {
          const el = sel ? document.querySelector(sel) : document.activeElement;
          if (!el) return;
          el.focus();
          if (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable) {
            el.value !== undefined ? (el.value = text) : (el.textContent = text);
            el.dispatchEvent(new Event("input", { bubbles: true }));
            el.dispatchEvent(new Event("change", { bubbles: true }));
          }
        },
        args: [params.selector ?? null, params.text],
      });
      return { ok: true };
    }

    case "scripting.extract": {
      const results = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        func: (sel) => {
          if (!sel) return document.body?.innerText ?? "";
          return document.querySelector(sel)?.innerText ?? null;
        },
        args: [params.selector ?? null],
      });
      return results[0]?.result ?? null;
    }

    case "scripting.ping": {
      await ensureContentScript(params.tabId);
      const pong = await chrome.tabs.sendMessage(params.tabId, { type: "CONTENT_PING" });
      return pong ?? { ok: false };
    }

    case "scripting.injectContentScript": {
      await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        files: params.files,
      });
      return { ok: true };
    }

    case "scripting.evaluate": {
      const results = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        world: "MAIN",
        func: (expr) => {
          try { return eval(expr); } catch(e) { return { __error: String(e) }; }
        },
        args: [params.expression],
      });
      return results[0]?.result ?? null;
    }

    case "scripting.readyState": {
      const results = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        func: () => document.readyState,
      });
      return results[0]?.result ?? null;
    }

    case "scripting.querySelector": {
      const qResults = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        func: (selectors) => {
          for (const sel of selectors) {
            try {
              const el = document.querySelector(sel);
              if (!el) continue;
              const r = el.getBoundingClientRect();
              if (r.width === 0 && r.height === 0) continue;
              return { found: true, selector: sel,
                cx: Math.round(r.left + r.width / 2),
                cy: Math.round(r.top + r.height / 2),
                rect: { left: r.left, top: r.top, width: r.width, height: r.height } };
            } catch {}
          }
          return { found: false };
        },
        args: [params.selectors ?? [params.selector]],
      });
      return qResults[0]?.result ?? { found: false };
    }

    case "scripting.typeNative": {
      await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        func: (sel, text) => {
          const el = sel ? document.querySelector(sel) : document.activeElement;
          if (!el) return false;
          el.focus();
          if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
            const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
            setter.call(el, text);
            el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
          } else if (el.isContentEditable) {
            el.textContent = text;
            el.dispatchEvent(new InputEvent('input', { bubbles: true }));
          }
          return true;
        },
        args: [params.selector ?? null, params.text],
      });
      return { ok: true };
    }

    case "scripting.scroll": {
      await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        func: (dx, dy) => {
          window.scrollBy({ left: dx, top: dy, behavior: "smooth" });
        },
        args: [params.deltaX ?? 0, params.deltaY ?? 0],
      });
      return { ok: true };
    }

    case "scripting.pressEnter": {
      await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        func: (sel) => {
          const el = sel ? document.querySelector(sel) : document.activeElement;
          if (!el) return false;
          el.dispatchEvent(new KeyboardEvent('keydown', { key:'Enter', code:'Enter', keyCode:13, bubbles:true }));
          el.dispatchEvent(new KeyboardEvent('keypress',{ key:'Enter', code:'Enter', keyCode:13, bubbles:true }));
          el.dispatchEvent(new KeyboardEvent('keyup',   { key:'Enter', code:'Enter', keyCode:13, bubbles:true }));
          // Also try form submit
          const form = el.closest('form');
          if (form) form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
          return true;
        },
        args: [params.selector ?? null],
      });
      return { ok: true };
    }

    // ── Cursor control ────────────────────────────────────────────
    case "cursor.move": {
      await ensureContentScript(params.tabId);
      await chrome.tabs.sendMessage(params.tabId, {
        type: "dk_cursor_move",
        x: params.x,
        y: params.y,
        animate: params.animate !== false,
      });
      return { ok: true };
    }

    case "cursor.show": {
      await ensureContentScript(params.tabId);
      await chrome.tabs.sendMessage(params.tabId, {
        type: "dk_cursor_show",
        x: params.x ?? 100,
        y: params.y ?? 100,
      });
      return { ok: true };
    }

    case "cursor.hide": {
      await ensureContentScript(params.tabId);
      await chrome.tabs.sendMessage(params.tabId, { type: "dk_cursor_hide" });
      return { ok: true };
    }

    case "cursor.click": {
      await ensureContentScript(params.tabId);
      // Move cursor to position, show ripple, then optionally click the element
      await chrome.tabs.sendMessage(params.tabId, {
        type: "dk_cursor_move",
        x: params.x,
        y: params.y,
        animate: true,
      });
      // Wait for cursor to arrive: bezier paths take ~1000ms, scoot ~400ms
      // distance threshold for scoot is 196px — use that to pick wait time
      const moveDist = params.fromX != null
        ? Math.sqrt((params.x - params.fromX) ** 2 + (params.y - params.fromY) ** 2)
        : 999;
      const arriveWait = moveDist <= 196 ? 450 : 1000;
      await new Promise((r) => setTimeout(r, arriveWait));
      await chrome.tabs.sendMessage(params.tabId, {
        type: "dk_click_effect",
        x: params.x,
        y: params.y,
      });
      // Perform actual click if selector provided
      if (params.selector) {
        const results = await chrome.scripting.executeScript({
          target: { tabId: params.tabId },
          func: (sel) => {
            const el = document.querySelector(sel);
            if (!el) return { found: false };
            el.click();
            return { found: true };
          },
          args: [params.selector],
        });
        return results[0]?.result ?? { found: false };
      }
      return { ok: true };
    }

    case "cursor.highlight": {
      await ensureContentScript(params.tabId);
      await chrome.tabs.sendMessage(params.tabId, {
        type: "dk_highlight",
        selector: params.selector,
        duration: params.duration ?? 1500,
      });
      return { ok: true };
    }

    // ── Recipe system ─────────────────────────────────────────────
    case "recipe.save": {
      const stored = await chrome.storage.local.get("dk_recipes");
      const recipes = stored.dk_recipes ?? {};
      recipes[params.name] = {
        name: params.name,
        description: params.description ?? "",
        createdAt: new Date().toISOString(),
        steps: params.steps,
      };
      await chrome.storage.local.set({ dk_recipes: recipes });
      return { ok: true, name: params.name, steps: params.steps.length };
    }

    case "recipe.list": {
      const stored = await chrome.storage.local.get("dk_recipes");
      const recipes = stored.dk_recipes ?? {};
      return Object.values(recipes).map(r => ({
        name: r.name,
        description: r.description,
        steps: r.steps.length,
        createdAt: r.createdAt,
      }));
    }

    case "recipe.get": {
      const stored = await chrome.storage.local.get("dk_recipes");
      const recipe = (stored.dk_recipes ?? {})[params.name];
      if (!recipe) throw new Error(`Recipe "${params.name}" not found`);
      return recipe;
    }

    case "recipe.delete": {
      const stored = await chrome.storage.local.get("dk_recipes");
      const recipes = stored.dk_recipes ?? {};
      delete recipes[params.name];
      await chrome.storage.local.set({ dk_recipes: recipes });
      return { ok: true };
    }

    case "recipe.run": {
      const stored = await chrome.storage.local.get("dk_recipes");
      const recipe = (stored.dk_recipes ?? {})[params.name];
      if (!recipe) throw new Error(`Recipe "${params.name}" not found`);
      // ctx holds runtime variables: $tab, $el, plus any user-provided vars
      const ctx = { ...(params.vars ?? {}) };
      const log = [];
      for (const step of recipe.steps) {
        const resolvedParams = resolveVars(step.params, ctx);
        try {
          const result = await dispatchBridgeCommand(step.method, resolvedParams);
          // Auto-save results into ctx
          if (step.saveAs) ctx[step.saveAs] = result;
          if (step.method === "tabs.create" && result?.id) ctx.tab = result.id;
          if (step.method === "scripting.querySelector" && result?.found) ctx.el = result;
          log.push({ step: step.method, ok: true });
        } catch (e) {
          log.push({ step: step.method, ok: false, error: e.message });
          if (step.required !== false) throw new Error(`Step "${step.method}" failed: ${e.message}`);
        }
        if (step.waitAfter) await new Promise(r => setTimeout(r, step.waitAfter));
      }
      return { ok: true, steps: log.length, log };
    }

    // ── Navigation extras ─────────────────────────────────────────────────────
    case "tabs.close": {
      await chrome.tabs.remove(params.tabId);
      return { ok: true };
    }

    case "tabs.back": {
      await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        func: () => { history.back(); },
      });
      return { ok: true };
    }

    case "tabs.forward": {
      await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        func: () => { history.forward(); },
      });
      return { ok: true };
    }

    case "tabs.reload": {
      await chrome.tabs.reload(params.tabId, { bypassCache: params.bypassCache ?? false });
      return { ok: true };
    }

    case "tabs.getUrl": {
      const t = await chrome.tabs.get(params.tabId);
      return { url: t.url, title: t.title };
    }

    case "tabs.waitUrlChanged": {
      const tabId = params.tabId;
      const timeout = params.timeout ?? 30000;
      const startTab = await chrome.tabs.get(tabId);
      const startUrl = startTab.url;
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          chrome.tabs.onUpdated.removeListener(listener);
          resolve({ ok: false, status: "timeout", url: startUrl });
        }, timeout);
        function listener(tid, changeInfo, tab) {
          if (tid !== tabId) return;
          if (changeInfo.url && changeInfo.url !== startUrl) {
            clearTimeout(timer);
            chrome.tabs.onUpdated.removeListener(listener);
            resolve({ ok: true, url: changeInfo.url });
          }
        }
        chrome.tabs.onUpdated.addListener(listener);
      });
    }

    // ── Element ops ───────────────────────────────────────────────────────────
    case "scripting.waitElement": {
      const sel  = params.selector;
      const wait = params.timeout ?? 10000;
      const interval = 300;
      const deadline = Date.now() + wait;
      while (Date.now() < deadline) {
        const r = await chrome.scripting.executeScript({
          target: { tabId: params.tabId, ...(params.frameId ? { frameIds: [params.frameId] } : {}) },
          func: (s) => {
            const el = document.querySelector(s);
            if (!el) return null;
            const rect = el.getBoundingClientRect();
            return { found: true, cx: Math.round(rect.left + rect.width/2), cy: Math.round(rect.top + rect.height/2), rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height } };
          },
          args: [sel],
        });
        const res = r[0]?.result;
        if (res?.found) return res;
        await new Promise(r2 => setTimeout(r2, interval));
      }
      return { found: false };
    }

    case "scripting.getAttribute": {
      const r = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        func: (sel, attr) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          return el.getAttribute(attr) ?? el[attr] ?? null;
        },
        args: [params.selector, params.attribute],
      });
      return { value: r[0]?.result ?? null };
    }

    case "scripting.getText": {
      const r = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        func: (sel) => {
          const el = sel ? document.querySelector(sel) : document.body;
          if (!el) return null;
          return el.innerText ?? el.textContent ?? null;
        },
        args: [params.selector ?? null],
      });
      return { text: r[0]?.result ?? null };
    }

    case "scripting.countElement": {
      const r = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        func: (sel) => document.querySelectorAll(sel).length,
        args: [params.selector],
      });
      return { count: r[0]?.result ?? 0 };
    }

    case "scripting.getAllText": {
      const r = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        func: (sel) => {
          const els = document.querySelectorAll(sel);
          return Array.from(els).map(el => el.innerText ?? el.textContent ?? "");
        },
        args: [params.selector],
      });
      return { texts: r[0]?.result ?? [] };
    }

    // ── Mouse hold / drag ─────────────────────────────────────────────────────
    case "scripting.mouseHold": {
      await ensureContentScript(params.tabId);
      await chrome.tabs.sendMessage(params.tabId, {
        type: "dk_mouse_hold",
        x: params.x, y: params.y, holdMs: params.holdMs ?? 1000,
      });
      return { ok: true };
    }

    case "scripting.drag": {
      // Press hold at fromX/fromY, move to toX/toY, release
      await ensureContentScript(params.tabId);
      await chrome.tabs.sendMessage(params.tabId, {
        type: "dk_drag",
        fromX: params.fromX, fromY: params.fromY,
        toX: params.toX,   toY: params.toY,
        steps: params.steps ?? 10,
      });
      return { ok: true };
    }

    // ── Hover ─────────────────────────────────────────────────────────────────
    case "scripting.hover": {
      const results = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        world: "MAIN",
        func: (sel) => {
          const el = sel ? document.querySelector(sel) : null;
          if (!el) return { ok: false, reason: "Element not found: " + sel };
          const rect = el.getBoundingClientRect();
          const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
          ["mouseover","mouseenter","mousemove"].forEach(t =>
            el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, clientX: cx, clientY: cy }))
          );
          return { ok: true };
        },
        args: [params.selector ?? null],
      });
      return results[0]?.result ?? { ok: false };
    }

    // ── Double click ──────────────────────────────────────────────────────────
    case "scripting.doubleClick": {
      const results = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        world: "MAIN",
        func: (sel, x, y) => {
          const el = sel ? document.querySelector(sel) : document.elementFromPoint(x, y);
          if (!el) return { ok: false, reason: "Element not found" };
          const rect = el.getBoundingClientRect();
          const cx = sel ? rect.left + rect.width / 2 : x;
          const cy = sel ? rect.top + rect.height / 2 : y;
          ["mousedown","mouseup","click","mousedown","mouseup","click","dblclick"].forEach(t =>
            el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, clientX: cx, clientY: cy }))
          );
          return { ok: true };
        },
        args: [params.selector ?? null, params.x ?? 0, params.y ?? 0],
      });
      return results[0]?.result ?? { ok: false };
    }

    // ── Right click ───────────────────────────────────────────────────────────
    case "scripting.rightClick": {
      const results = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        world: "MAIN",
        func: (sel, x, y) => {
          const el = sel ? document.querySelector(sel) : document.elementFromPoint(x, y);
          if (!el) return { ok: false, reason: "Element not found" };
          const rect = el.getBoundingClientRect();
          const cx = sel ? rect.left + rect.width / 2 : x;
          const cy = sel ? rect.top + rect.height / 2 : y;
          el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: cx, clientY: cy }));
          return { ok: true };
        },
        args: [params.selector ?? null, params.x ?? 0, params.y ?? 0],
      });
      return results[0]?.result ?? { ok: false };
    }

    // ── Wait for text ─────────────────────────────────────────────────────────
    case "scripting.waitForText": {
      const { tabId, text, timeout = 10000, selector } = params;
      const interval = 300;
      const deadline = Date.now() + timeout;
      while (Date.now() < deadline) {
        const res = await chrome.scripting.executeScript({
          target: { tabId },
          world: "MAIN",
          func: (t, sel) => {
            const root = sel ? document.querySelector(sel) : document.body;
            return root?.innerText?.includes(t) ?? false;
          },
          args: [text, selector ?? null],
        });
        if (res[0]?.result === true) return { found: true, text };
        await new Promise(r => setTimeout(r, interval));
      }
      throw new Error(`Text "${text}" not found after ${timeout}ms`);
    }

    // ── Clear field ───────────────────────────────────────────────────────────
    case "scripting.clearField": {
      const results = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        world: "MAIN",
        func: (sel) => {
          const el = document.querySelector(sel);
          if (!el) return { ok: false, reason: "Element not found: " + sel };
          const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          const nativeSetter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
          if (nativeSetter) nativeSetter.call(el, ""); else el.value = "";
          el.dispatchEvent(new Event("input",  { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
          return { ok: true };
        },
        args: [params.selector],
      });
      return results[0]?.result ?? { ok: false };
    }

    // ── Fill form batch ───────────────────────────────────────────────────────
    case "scripting.fillFormBatch": {
      const results = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        world: "MAIN",
        func: (fields) => {
          const filled = [], failed = [];
          for (const { selector, value } of fields) {
            const el = document.querySelector(selector);
            if (!el) { failed.push(selector); continue; }
            const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
            const nativeSetter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
            if (nativeSetter) nativeSetter.call(el, value); else el.value = value;
            el.dispatchEvent(new Event("input",  { bubbles: true }));
            el.dispatchEvent(new Event("change", { bubbles: true }));
            filled.push(selector);
          }
          return { filled, failed };
        },
        args: [params.fields],
      });
      return results[0]?.result ?? { filled: [], failed: [] };
    }

    // ── Storage (localStorage / sessionStorage) ───────────────────────────────
    case "scripting.getStorage": {
      const results = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        world: "MAIN",
        func: (type) => {
          const store = type === "session" ? sessionStorage : localStorage;
          const data = {};
          for (let i = 0; i < store.length; i++) {
            const k = store.key(i);
            data[k] = store.getItem(k);
          }
          return data;
        },
        args: [params.type ?? "local"],
      });
      return results[0]?.result ?? {};
    }

    case "scripting.setStorage": {
      const results = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        world: "MAIN",
        func: (type, key, value, action) => {
          const store = type === "session" ? sessionStorage : localStorage;
          if (action === "remove") { store.removeItem(key); }
          else if (action === "clear") { store.clear(); }
          else { store.setItem(key, value); }
          return { ok: true, length: store.length };
        },
        args: [params.type ?? "local", params.key ?? "", params.value ?? "", params.action ?? "set"],
      });
      return results[0]?.result ?? { ok: false };
    }

    // ── Sprint 2: Browser History ─────────────────────────────────────────────
    case "history.search": {
      const q = {
        text:       params.text       ?? "",
        maxResults: params.maxResults ?? 50,
      };
      if (params.startTime) q.startTime = params.startTime;
      if (params.endTime)   q.endTime   = params.endTime;
      const items = await chrome.history.search(q);
      return items.map(h => ({ url: h.url, title: h.title, visitCount: h.visitCount, lastVisitTime: h.lastVisitTime }));
    }

    // ── Sprint 2: Bookmarks ───────────────────────────────────────────────────
    case "bookmarks.search": {
      const results = await chrome.bookmarks.search(params.query ?? "");
      return results.map(b => ({ id: b.id, title: b.title, url: b.url, parentId: b.parentId }));
    }
    case "bookmarks.getTree": {
      const tree = await chrome.bookmarks.getTree();
      function flatten(nodes, depth = 0) {
        const out = [];
        for (const n of nodes) {
          if (n.url) out.push({ id: n.id, title: n.title, url: n.url });
          if (n.children) out.push(...flatten(n.children, depth + 1));
        }
        return out;
      }
      return flatten(tree);
    }
    case "bookmarks.create": {
      const node = await chrome.bookmarks.create({ title: params.title, url: params.url, parentId: params.parentId });
      return { id: node.id, title: node.title, url: node.url };
    }
    case "bookmarks.remove": {
      await chrome.bookmarks.remove(params.id);
      return { ok: true };
    }

    // ── Sprint 2: Network debugger — capture response bodies ──────────────────
    case "network.startCapture": {
      const tabId = params.tabId;
      try { await chrome.debugger.attach({ tabId }, "1.3"); } catch {}
      await chrome.debugger.sendCommand({ tabId }, "Network.enable", {});
      return { ok: true };
    }
    case "network.stopCapture": {
      const tabId = params.tabId;
      try { await chrome.debugger.detach({ tabId }); } catch {}
      return { ok: true };
    }

    // ── Sprint 2: Network throttle ─────────────────────────────────────────────
    case "network.throttle": {
      const tabId = params.tabId;
      const presets = {
        offline:  { offline: true,  downloadThroughput: 0,      uploadThroughput: 0,      latency: 0 },
        slow3g:   { offline: false, downloadThroughput: 50000,  uploadThroughput: 30000,  latency: 400 },
        fast3g:   { offline: false, downloadThroughput: 180000, uploadThroughput: 84375,  latency: 150 },
        slow4g:   { offline: false, downloadThroughput: 400000, uploadThroughput: 200000, latency: 50  },
        fast4g:   { offline: false, downloadThroughput: 4000000,uploadThroughput: 3000000,latency: 20  },
        none:     { offline: false, downloadThroughput: -1,     uploadThroughput: -1,     latency: 0  },
      };
      const preset = presets[params.preset ?? "none"] ?? presets.none;
      try { await chrome.debugger.attach({ tabId }, "1.3"); } catch {}
      await chrome.debugger.sendCommand({ tabId }, "Network.enable", {});
      await chrome.debugger.sendCommand({ tabId }, "Network.emulateNetworkConditions", preset);
      return { ok: true, preset: params.preset ?? "none" };
    }

    // ── Sprint 2: Viewport resize ──────────────────────────────────────────────
    case "browser.resizeViewport": {
      const tabId = params.tabId;
      try { await chrome.debugger.attach({ tabId }, "1.3"); } catch {}
      await chrome.debugger.sendCommand({ tabId }, "Emulation.setDeviceMetricsOverride", {
        width:             params.width  ?? 375,
        height:            params.height ?? 812,
        deviceScaleFactor: params.deviceScaleFactor ?? 2,
        mobile:            params.mobile ?? true,
      });
      return { ok: true, width: params.width, height: params.height };
    }
    case "browser.resetViewport": {
      const tabId = params.tabId;
      try { await chrome.debugger.attach({ tabId }, "1.3"); } catch {}
      await chrome.debugger.sendCommand({ tabId }, "Emulation.clearDeviceMetricsOverride", {});
      return { ok: true };
    }

    // ── Sprint 3: Save PDF ────────────────────────────────────────────────────
    case "browser.savePdf": {
      const tabId = params.tabId;
      try { await chrome.debugger.attach({ tabId }, "1.3"); } catch {}
      const result = await chrome.debugger.sendCommand({ tabId }, "Page.printToPDF", {
        printBackground:     true,
        preferCSSPageSize:   true,
        transferMode:        "ReturnAsBase64",
      });
      return { base64: result.data, mimeType: "application/pdf" };
    }

    // ── Sprint 3: Data extraction ─────────────────────────────────────────────
    case "scripting.extractTables": {
      const r = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        world: "MAIN",
        func: () => {
          return Array.from(document.querySelectorAll("table")).map(t => {
            const headers = Array.from(t.querySelectorAll("thead th, thead td")).map(h => h.innerText.trim());
            const rows = Array.from(t.querySelectorAll("tbody tr")).map(tr =>
              Array.from(tr.querySelectorAll("td, th")).map(td => td.innerText.trim())
            );
            return { headers, rows, caption: t.caption?.innerText?.trim() ?? null };
          });
        },
      });
      return r[0]?.result ?? [];
    }

    case "scripting.extractMeta": {
      const r = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        world: "MAIN",
        func: () => {
          const get = (sel) => document.querySelector(sel)?.getAttribute("content") ?? null;
          const jsonLd = [];
          document.querySelectorAll('script[type="application/ld+json"]').forEach(s => {
            try { jsonLd.push(JSON.parse(s.textContent)); } catch {}
          });
          return {
            title:          document.title,
            description:    get('meta[name="description"]'),
            ogTitle:        get('meta[property="og:title"]'),
            ogDescription:  get('meta[property="og:description"]'),
            ogImage:        get('meta[property="og:image"]'),
            ogUrl:          get('meta[property="og:url"]'),
            twitterTitle:   get('meta[name="twitter:title"]'),
            twitterCard:    get('meta[name="twitter:card"]'),
            canonical:      document.querySelector('link[rel="canonical"]')?.href ?? null,
            jsonLd,
          };
        },
      });
      return r[0]?.result ?? {};
    }

    case "scripting.extractLinks": {
      const r = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        world: "MAIN",
        func: (onlyExternal) => {
          const origin = window.location.origin;
          return Array.from(document.querySelectorAll("a[href]"))
            .map(a => ({ text: a.innerText.trim().slice(0, 100), href: a.href, external: !a.href.startsWith(origin) }))
            .filter(l => l.href.startsWith("http"))
            .filter(l => !onlyExternal || l.external)
            .slice(0, 200);
        },
        args: [params.onlyExternal ?? false],
      });
      return r[0]?.result ?? [];
    }

    case "scripting.extractImages": {
      const r = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        world: "MAIN",
        func: () => {
          return Array.from(document.querySelectorAll("img")).map(img => ({
            src: img.src, alt: img.alt, width: img.naturalWidth, height: img.naturalHeight,
          })).filter(i => i.src.startsWith("http")).slice(0, 100);
        },
      });
      return r[0]?.result ?? [];
    }

    // ── Sprint 3: Accessibility tree ──────────────────────────────────────────
    case "scripting.accessibilityTree": {
      const tabId = params.tabId;
      try { await chrome.debugger.attach({ tabId }, "1.3"); } catch {}
      const { nodes } = await chrome.debugger.sendCommand({ tabId }, "Accessibility.getFullAXTree", {});
      const maxNodes = params.maxNodes ?? 150;
      const filtered = nodes
        .filter(n => n.role?.value && n.role.value !== "none" && n.role.value !== "generic")
        .slice(0, maxNodes)
        .map(n => ({
          role: n.role?.value,
          name: n.name?.value ?? null,
          description: n.description?.value ?? null,
          nodeId: n.nodeId,
        }));
      return filtered;
    }

    // ── Sprint 3: Storage export/import ──────────────────────────────────────
    case "scripting.exportStorage": {
      const r = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        world: "MAIN",
        func: () => {
          const local = {}, session = {};
          for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); local[k] = localStorage.getItem(k); }
          for (let i = 0; i < sessionStorage.length; i++) { const k = sessionStorage.key(i); session[k] = sessionStorage.getItem(k); }
          return { local, session, url: window.location.origin };
        },
      });
      return r[0]?.result ?? { local: {}, session: {} };
    }

    case "scripting.importStorage": {
      const r = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        world: "MAIN",
        func: (data) => {
          if (data.local) Object.entries(data.local).forEach(([k, v]) => localStorage.setItem(k, v));
          if (data.session) Object.entries(data.session).forEach(([k, v]) => sessionStorage.setItem(k, v));
          return { localKeys: localStorage.length, sessionKeys: sessionStorage.length };
        },
        args: [params.data],
      });
      return r[0]?.result ?? { localKeys: 0, sessionKeys: 0 };
    }

    // ── Sprint 3: Media control ───────────────────────────────────────────────
    case "scripting.mediaControl": {
      const r = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        world: "MAIN",
        func: (action) => {
          const media = Array.from(document.querySelectorAll("video, audio"));
          let count = 0;
          for (const m of media) {
            if (action === "pause")  { m.pause(); count++; }
            else if (action === "play")   { m.play().catch(() => {}); count++; }
            else if (action === "mute")   { m.muted = true; count++; }
            else if (action === "unmute") { m.muted = false; count++; }
            else if (action === "lock")   { Object.defineProperty(m, "play", { value: () => Promise.resolve(), writable: false }); count++; }
          }
          return { action, affected: count };
        },
        args: [params.action],
      });
      return r[0]?.result ?? { action: params.action, affected: 0 };
    }

    // ── File upload ───────────────────────────────────────────────────────────
    case "scripting.fileUpload": {
      // Use chrome.scripting to set files on input[type=file]
      // Note: can't directly set FileList via scripting due to security,
      // but chrome.debugger Input.dispatchMouseEvent + devtools protocol can.
      // Best approach: send message to content script which uses DataTransfer trick.
      await ensureContentScript(params.tabId);
      await chrome.tabs.sendMessage(params.tabId, {
        type: "dk_file_upload",
        selector: params.selector ?? "input[type='file']",
        fileData: params.fileData ?? [],
      });
      return { ok: true };
    }

    // ── Select dropdown ───────────────────────────────────────────────────────
    case "scripting.selectDropdown": {
      const r = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        func: (sel, value, label, index) => {
          const el = document.querySelector(sel);
          if (!el || el.tagName !== "SELECT") return { ok: false, reason: "not a select" };
          if (value !== undefined) el.value = value;
          else if (label !== undefined) {
            const opt = Array.from(el.options).find(o => o.text === label || o.text.trim() === label);
            if (opt) el.value = opt.value;
          } else if (index !== undefined) {
            el.selectedIndex = index;
          }
          el.dispatchEvent(new Event("change", { bubbles: true }));
          el.dispatchEvent(new Event("input",  { bubbles: true }));
          return { ok: true, selected: el.value };
        },
        args: [params.selector, params.value, params.label, params.index],
      });
      return r[0]?.result ?? { ok: false };
    }

    // ── Scroll variants ───────────────────────────────────────────────────────
    case "scripting.scrollToTop": {
      await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        func: () => window.scrollTo({ top: 0, behavior: "smooth" }),
      });
      return { ok: true };
    }

    case "scripting.scrollToBottom": {
      await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        func: () => window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" }),
      });
      return { ok: true };
    }

    case "scripting.scrollToElement": {
      const r = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        func: (sel) => {
          const el = document.querySelector(sel);
          if (!el) return { found: false };
          el.scrollIntoView({ behavior: "smooth", block: "center" });
          return { found: true };
        },
        args: [params.selector],
      });
      return r[0]?.result ?? { found: false };
    }

    case "scripting.randomScroll": {
      await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        func: (minY, maxY, times) => {
          let i = 0;
          function step() {
            if (i++ >= times) return;
            const dy = Math.floor(Math.random() * (maxY - minY) + minY);
            window.scrollBy({ top: dy, behavior: "smooth" });
            setTimeout(step, 800 + Math.random() * 700);
          }
          step();
        },
        args: [params.minY ?? 200, params.maxY ?? 600, params.times ?? 3],
      });
      return { ok: true };
    }

    // ── Switch to frame / popup ────────────────────────────────────────────────
    case "scripting.switchToFrame": {
      // Get the frameId of the iframe matching selector
      const r = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        func: (sel) => {
          const iframe = document.querySelector(sel ?? "iframe");
          if (!iframe) return null;
          return iframe.src;
        },
        args: [params.selector ?? null],
      });
      // Return the frame src so subsequent calls can target it
      return { frameSrc: r[0]?.result ?? null };
    }

    case "scripting.inFrameEval": {
      // Execute JS inside all frames (workaround for MV3 frame targeting)
      const res = await chrome.scripting.executeScript({
        target: { tabId: params.tabId, allFrames: params.allFrames ?? false },
        func: (sel, action, val) => {
          const el = sel ? document.querySelector(sel) : document.activeElement;
          if (!el) return { found: false };
          if (action === "click") { el.click(); return { found: true }; }
          if (action === "text")  { return { found: true, text: el.innerText ?? el.textContent }; }
          if (action === "value") { return { found: true, value: el.value }; }
          if (action === "type") {
            el.focus();
            const nativeSet = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set
              || Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
            if (nativeSet) { nativeSet.call(el, val); }
            else { el.value = val; }
            el.dispatchEvent(new Event("input",  { bubbles: true }));
            el.dispatchEvent(new Event("change", { bubbles: true }));
            return { found: true };
          }
          return { found: true };
        },
        args: [params.selector ?? null, params.action ?? "click", params.value ?? ""],
      });
      return res.map(f => f.result ?? null);
    }

    case "scripting.switchToPopup": {
      // Wait for a new window/popup to open, then return its tabId
      const timeout = params.timeout ?? 10000;
      const existingIds = new Set((await chrome.tabs.query({})).map(t => t.id));
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          chrome.tabs.onCreated.removeListener(listener);
          resolve({ ok: false, reason: "timeout" });
        }, timeout);
        function listener(tab) {
          if (!existingIds.has(tab.id)) {
            clearTimeout(timer);
            chrome.tabs.onCreated.removeListener(listener);
            resolve({ ok: true, tabId: tab.id, url: tab.url ?? tab.pendingUrl });
          }
        }
        chrome.tabs.onCreated.addListener(listener);
      });
    }

    // ── Cookie import/export ──────────────────────────────────────────────────
    case "cookies.getAll": {
      const tab = await chrome.tabs.get(params.tabId);
      const url  = new URL(tab.url);
      const domain = params.domain ?? url.hostname;
      const cookies = await chrome.cookies.getAll({ domain });
      return cookies.map(c => ({
        name: c.name, value: c.value, domain: c.domain,
        path: c.path, secure: c.secure, httpOnly: c.httpOnly,
        sameSite: c.sameSite, expirationDate: c.expirationDate,
      }));
    }

    case "cookies.setAll": {
      const tab = await chrome.tabs.get(params.tabId);
      const url  = new URL(tab.url);
      const results = [];
      for (const c of (params.cookies ?? [])) {
        try {
          await chrome.cookies.set({
            url: `${url.protocol}//${c.domain ?? url.hostname}${c.path ?? "/"}`,
            name: c.name, value: c.value,
            domain: c.domain ?? url.hostname,
            path: c.path ?? "/",
            secure: c.secure ?? false,
            httpOnly: c.httpOnly ?? false,
            expirationDate: c.expirationDate,
          });
          results.push({ name: c.name, ok: true });
        } catch (e) {
          results.push({ name: c.name, ok: false, error: e.message });
        }
      }
      return results;
    }

    case "cookies.clearAll": {
      const tab = await chrome.tabs.get(params.tabId);
      const url  = new URL(tab.url);
      const cookies = await chrome.cookies.getAll({ domain: url.hostname });
      for (const c of cookies) {
        await chrome.cookies.remove({
          url: `${url.protocol}//${c.domain}${c.path}`,
          name: c.name,
        });
      }
      return { ok: true, cleared: cookies.length };
    }

    // ── Alert (via debugger) ──────────────────────────────────────────────────
    case "scripting.acceptAlert": {
      try {
        await chrome.debugger.attach({ tabId: params.tabId }, "1.3");
      } catch {}
      await chrome.debugger.sendCommand({ tabId: params.tabId }, "Page.handleJavaScriptDialog", {
        accept: true, promptText: params.promptText ?? "",
      });
      try { await chrome.debugger.detach({ tabId: params.tabId }); } catch {}
      return { ok: true };
    }

    case "scripting.cancelAlert": {
      try {
        await chrome.debugger.attach({ tabId: params.tabId }, "1.3");
      } catch {}
      await chrome.debugger.sendCommand({ tabId: params.tabId }, "Page.handleJavaScriptDialog", {
        accept: false,
      });
      try { await chrome.debugger.detach({ tabId: params.tabId }); } catch {}
      return { ok: true };
    }

    case "scripting.detectAlert": {
      // Attach debugger, enable Page events, wait for dialog
      const timeout = params.timeout ?? 5000;
      try { await chrome.debugger.attach({ tabId: params.tabId }, "1.3"); } catch {}
      await chrome.debugger.sendCommand({ tabId: params.tabId }, "Page.enable", {});
      return new Promise((resolve) => {
        const timer = setTimeout(async () => {
          chrome.debugger.onEvent.removeListener(listener);
          try { await chrome.debugger.detach({ tabId: params.tabId }); } catch {}
          resolve({ detected: false });
        }, timeout);
        function listener(source, method, params2) {
          if (source.tabId !== params.tabId) return;
          if (method === "Page.javascriptDialogOpening") {
            clearTimeout(timer);
            chrome.debugger.onEvent.removeListener(listener);
            resolve({ detected: true, type: params2.type, message: params2.message });
          }
        }
        chrome.debugger.onEvent.addListener(listener);
      });
    }

    // ── Console logs capture ──────────────────────────────────────────────────
    case "scripting.injectConsoleCapture": {
      await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        world: "MAIN",
        func: () => {
          if (window.__dk_console_hooked) return;
          window.__dk_console_hooked = true;
          window.__dk_console_logs = [];
          for (const level of ["log", "warn", "error", "info", "debug"]) {
            const orig = console[level].bind(console);
            console[level] = (...args) => {
              orig(...args);
              window.__dk_console_logs.push({
                level,
                ts: Date.now(),
                msg: args.map(a => { try { return typeof a === "object" ? JSON.stringify(a) : String(a); } catch { return "[object]"; } }).join(" "),
              });
              if (window.__dk_console_logs.length > 300) window.__dk_console_logs.shift();
            };
          }
          window.addEventListener("error", (e) => {
            window.__dk_console_logs.push({ level: "error", ts: Date.now(), msg: `[JSError] ${e.message} at ${e.filename}:${e.lineno}:${e.colno}` });
          });
          window.addEventListener("unhandledrejection", (e) => {
            window.__dk_console_logs.push({ level: "error", ts: Date.now(), msg: `[UnhandledRejection] ${String(e.reason)}` });
          });
        },
      });
      return { ok: true };
    }

    case "scripting.getConsoleLogs": {
      const r = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        world: "MAIN",
        func: (clear) => {
          const logs = window.__dk_console_logs ?? [];
          if (clear) window.__dk_console_logs = [];
          return logs;
        },
        args: [params.clear ?? false],
      });
      return { logs: r[0]?.result ?? [] };
    }

    case "scripting.clearConsoleLogs": {
      await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        world: "MAIN",
        func: () => { window.__dk_console_logs = []; },
      });
      return { ok: true };
    }

    // ── Network monitoring via fetch/XHR interceptor ──────────────────────────
    case "scripting.injectNetworkCapture": {
      await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        world: "MAIN",
        func: () => {
          if (window.__dk_network_hooked) return;
          window.__dk_network_hooked = true;
          window.__dk_network_logs = [];

          const origFetch = window.fetch.bind(window);
          window.fetch = async function(input, init) {
            const url = typeof input === "string" ? input : (input instanceof URL ? input.href : (input?.url ?? String(input)));
            const method = (init?.method ?? "GET").toUpperCase();
            const ts = Date.now();
            try {
              const resp = await origFetch(input, init);
              window.__dk_network_logs.push({ type: "fetch", url, method, status: resp.status, duration: Date.now() - ts, ts });
              if (window.__dk_network_logs.length > 200) window.__dk_network_logs.shift();
              return resp;
            } catch (e) {
              window.__dk_network_logs.push({ type: "fetch", url, method, status: 0, error: String(e), duration: Date.now() - ts, ts });
              if (window.__dk_network_logs.length > 200) window.__dk_network_logs.shift();
              throw e;
            }
          };

          const origOpen = XMLHttpRequest.prototype.open;
          const origSend = XMLHttpRequest.prototype.send;
          XMLHttpRequest.prototype.open = function(method, url) {
            this.__dk_method = method;
            this.__dk_url = String(url);
            this.__dk_ts = Date.now();
            return origOpen.apply(this, arguments);
          };
          XMLHttpRequest.prototype.send = function() {
            this.addEventListener("loadend", () => {
              window.__dk_network_logs.push({ type: "xhr", url: this.__dk_url, method: this.__dk_method, status: this.status, duration: Date.now() - (this.__dk_ts || 0), ts: this.__dk_ts || Date.now() });
              if (window.__dk_network_logs.length > 200) window.__dk_network_logs.shift();
            });
            return origSend.apply(this, arguments);
          };
        },
      });
      return { ok: true };
    }

    case "scripting.getNetworkLogs": {
      const r = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        world: "MAIN",
        func: (clear, filterUrl, filterStatus) => {
          let logs = window.__dk_network_logs ?? [];
          if (filterUrl) logs = logs.filter(l => l.url.includes(filterUrl));
          if (filterStatus != null) logs = logs.filter(l => l.status === filterStatus);
          if (clear) window.__dk_network_logs = [];
          return logs;
        },
        args: [params.clear ?? false, params.filterUrl ?? null, params.filterStatus ?? null],
      });
      return { logs: r[0]?.result ?? [] };
    }

    // ── DOM Snapshot (lightweight accessibility tree) ─────────────────────────
    case "scripting.getDomSnapshot": {
      const r = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        world: "MAIN",
        func: (maxElements) => {
          function getRole(el) {
            const role = el.getAttribute("role");
            if (role) return role;
            const tag = el.tagName.toLowerCase();
            const type = (el.getAttribute("type") ?? "").toLowerCase();
            const map = { a: "link", button: "button", textarea: "textbox", select: "combobox",
              img: "img", h1: "heading", h2: "heading", h3: "heading", h4: "heading", h5: "heading", h6: "heading",
              nav: "navigation", main: "main", header: "banner", footer: "contentinfo", form: "form",
              input: type === "checkbox" ? "checkbox" : type === "radio" ? "radio" : type === "submit" ? "button" : "input",
            };
            return map[tag] ?? tag;
          }
          function getLabel(el) {
            return (el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.getAttribute("alt") ||
              el.getAttribute("title") || el.textContent?.trim().slice(0, 120) || "").trim();
          }
          function getSelector(el) {
            const id = el.id ? `#${el.id}` : "";
            const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(c => `.${c}`).join("") : "";
            return `${el.tagName.toLowerCase()}${id}${cls}`;
          }
          const sel = "a[href],button,input,textarea,select,h1,h2,h3,h4,h5,h6,[role],form,nav,main,[aria-label],[placeholder],[data-testid]";
          const elements = Array.from(document.querySelectorAll(sel))
            .filter(el => { const s = window.getComputedStyle(el); return s.display !== "none" && s.visibility !== "hidden" && el.offsetParent !== null; })
            .slice(0, maxElements)
            .map(el => {
              const obj = { role: getRole(el), selector: getSelector(el), label: getLabel(el) };
              if (el.value !== undefined && el.value !== "") obj.value = el.value;
              if (el.href) obj.href = el.href;
              const lvl = el.tagName.match(/^H(\d)$/i);
              if (lvl) obj.level = Number(lvl[1]);
              return obj;
            });
          return { title: document.title, url: location.href, elements };
        },
        args: [params.maxElements ?? 200],
      });
      return r[0]?.result ?? { title: "", url: "", elements: [] };
    }

    // ── Page errors ───────────────────────────────────────────────────────────
    case "scripting.getPageErrors": {
      const r = await chrome.scripting.executeScript({
        target: { tabId: params.tabId },
        world: "MAIN",
        func: () => (window.__dk_console_logs ?? []).filter(l => l.level === "error"),
      });
      return { errors: r[0]?.result ?? [] };
    }

    // ── Screen recording (Antigravity-inspired) ───────────────────────────────
    case "recording.start": {
      const allTabs = await chrome.tabs.query({});
      for (const t of allTabs) {
        try {
          await chrome.tabs.sendMessage(t.id, { action: "startScreenRecording", ...params });
        } catch {}
      }
      return { ok: true };
    }

    case "recording.stop": {
      const allTabs2 = await chrome.tabs.query({});
      for (const t of allTabs2) {
        try {
          await chrome.tabs.sendMessage(t.id, { action: "stopScreenRecording" });
        } catch {}
      }
      return { ok: true };
    }

    default:
      throw new Error(`Unknown bridge method: ${method}`);
  }
}

// Substitute $varName and {{varName}} references in params object
function resolveVars(params, ctx) {
  if (!params || typeof params !== "object") return params;
  const out = {};
  for (const [k, v] of Object.entries(params)) {
    if (typeof v === "string") {
      out[k] = v.replace(/\$\{?(\w+)\}?|\{\{(\w+)\}\}/g, (_, a, b) => {
        const key = a || b;
        const val = ctx[key];
        return val !== undefined ? val : (a ? `$${key}` : `{{${key}}}`);
      });
      // Convert to number if it was originally a number placeholder
      if (/^\d+$/.test(out[k]) && /\$|\{\{/.test(v)) out[k] = Number(out[k]);
    } else if (typeof v === "object" && v !== null) {
      out[k] = resolveVars(v, ctx);
    } else {
      out[k] = v;
    }
  }
  return out;
}

// ─── Antigravity-inspired: tab ID injection + RPC relay ──────────────────────

// Handle getCurrentTabId from content script (sets data-dk-tab-id on document.documentElement)
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "getCurrentTabId") {
    sendResponse({ tabId: sender.tab?.id ?? null });
    return true;
  }

  if (message.action === "registerTargetID" && message.targetId) {
    chrome.storage.local.set({ [`dk_target_${message.targetId}`]: sender.tab?.id ?? null });
    sendResponse({ ok: true });
    return true;
  }

  if (message.action === "startScreenRecording") {
    dispatchBridgeCommand("recording.start", message).catch(() => {});
    sendResponse({ ok: true });
    return true;
  }

  if (message.action === "stopScreenRecording") {
    dispatchBridgeCommand("recording.stop", {}).catch(() => {});
    sendResponse({ ok: true });
    return true;
  }
});

// Relay RPC results from bridge back to tabs (RPC_RESULT, RPC_ERROR, EXTENSION_READY, EXTENSION_ERROR)
function relayRpcToTab(tabId, payload) {
  chrome.tabs.sendMessage(tabId, payload).catch(() => {});
}

// Start bridge connection on service worker startup
connectBridge();

// Reconnect when extension wakes from idle
chrome.runtime.onStartup.addListener(connectBridge);
chrome.runtime.onInstalled.addListener(connectBridge);
