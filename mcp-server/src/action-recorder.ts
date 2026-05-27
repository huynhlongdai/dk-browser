/**
 * DK Browser — Action Recorder
 *
 * Records user interactions in the browser via CDP event listeners
 * and converts them into replayable workflow steps.
 *
 * Captures: clicks, typing, navigation, scroll, form submissions, etc.
 * Output: workflow JSON compatible with ProfileOS visual builder and dk-browser flow executor.
 *
 * Uses a combination of:
 * 1. CDP domain events (Page, Network, DOM) for navigation/URL changes
 * 2. Injected JS script for DOM interactions (click, type, scroll) with XPath generation
 */

import type { CdpClient } from "./cdp-client.js";

export interface RecordedAction {
  timestamp: number;
  action: string;
  params: Record<string, unknown>;
  label: string;
  xpath?: string;
  selector?: string;
  screenshot?: string;
}

export interface RecordingSession {
  id: string;
  profileId: string;
  startedAt: number;
  actions: RecordedAction[];
  status: "recording" | "paused" | "stopped";
  url?: string;
}

/** JavaScript injected into the page to capture DOM events */
const RECORDER_INJECT_SCRIPT = `
(function() {
  if (window.__dkRecorderActive) return;
  window.__dkRecorderActive = true;
  window.__dkRecordedEvents = [];

  function getXPath(el) {
    if (!el || el === document.body) return '/html/body';
    if (el.id) return '//*[@id="' + el.id + '"]';

    // Try unique attributes first
    const tag = el.tagName.toLowerCase();
    const attrs = ['name', 'data-testid', 'aria-label', 'placeholder', 'type', 'role'];
    for (const attr of attrs) {
      const val = el.getAttribute(attr);
      if (val) {
        const xpath = '//' + tag + '[@' + attr + '="' + val.replace(/"/g, '\\\\"') + '"]';
        try {
          const result = document.evaluate(xpath, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
          if (result.snapshotLength === 1) return xpath;
        } catch(e) {}
      }
    }

    // Try text content for buttons/links
    if (['button', 'a', 'span', 'label', 'h1', 'h2', 'h3', 'p'].includes(tag)) {
      const text = (el.textContent || '').trim();
      if (text && text.length < 50) {
        const xpath = '//' + tag + '[contains(text(),"' + text.substring(0, 30).replace(/"/g, '\\\\"') + '")]';
        try {
          const result = document.evaluate(xpath, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
          if (result.snapshotLength === 1) return xpath;
        } catch(e) {}
      }
    }

    // Fallback: position-based xpath
    const parent = el.parentNode;
    if (!parent) return '/' + tag;
    const siblings = Array.from(parent.children).filter(c => c.tagName === el.tagName);
    if (siblings.length === 1) return getXPath(parent) + '/' + tag;
    const idx = siblings.indexOf(el) + 1;
    return getXPath(parent) + '/' + tag + '[' + idx + ']';
  }

  function getCssSelector(el) {
    if (el.id) return '#' + CSS.escape(el.id);
    const tag = el.tagName.toLowerCase();
    const classes = Array.from(el.classList).filter(c => !c.startsWith('__'));
    if (classes.length > 0) {
      const sel = tag + '.' + classes.map(c => CSS.escape(c)).join('.');
      try { if (document.querySelectorAll(sel).length === 1) return sel; } catch(e) {}
    }
    const attrs = ['name', 'data-testid', 'aria-label', 'placeholder', 'type'];
    for (const attr of attrs) {
      const val = el.getAttribute(attr);
      if (val) {
        const sel = tag + '[' + attr + '="' + CSS.escape(val) + '"]';
        try { if (document.querySelectorAll(sel).length === 1) return sel; } catch(e) {}
      }
    }
    return tag;
  }

  function record(type, data) {
    window.__dkRecordedEvents.push({
      type: type,
      timestamp: Date.now(),
      url: location.href,
      ...data
    });
  }

  // Click events
  document.addEventListener('click', function(e) {
    const el = e.target;
    if (!el || !el.tagName) return;
    record('click', {
      xpath: getXPath(el),
      selector: getCssSelector(el),
      tag: el.tagName.toLowerCase(),
      text: (el.textContent || '').trim().substring(0, 100),
      x: e.clientX,
      y: e.clientY,
      href: el.href || el.closest('a')?.href || null,
    });
  }, true);

  // Double click
  document.addEventListener('dblclick', function(e) {
    const el = e.target;
    if (!el || !el.tagName) return;
    record('dblclick', {
      xpath: getXPath(el),
      selector: getCssSelector(el),
      x: e.clientX,
      y: e.clientY,
    });
  }, true);

  // Input/change for text fields
  let inputTimer = null;
  let lastInputEl = null;
  let lastInputValue = '';
  document.addEventListener('input', function(e) {
    const el = e.target;
    if (!el || !el.tagName) return;
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable) {
      lastInputEl = el;
      lastInputValue = el.value || el.textContent || '';
      clearTimeout(inputTimer);
      inputTimer = setTimeout(function() {
        if (lastInputEl) {
          record('type', {
            xpath: getXPath(lastInputEl),
            selector: getCssSelector(lastInputEl),
            tag: lastInputEl.tagName.toLowerCase(),
            inputType: lastInputEl.type || 'text',
            value: lastInputValue,
          });
          lastInputEl = null;
        }
      }, 500);
    }
  }, true);

  // Select/dropdown change
  document.addEventListener('change', function(e) {
    const el = e.target;
    if (!el) return;
    if (el.tagName === 'SELECT') {
      record('select', {
        xpath: getXPath(el),
        selector: getCssSelector(el),
        value: el.value,
        label: el.options?.[el.selectedIndex]?.text || '',
      });
    } else if (el.tagName === 'INPUT' && (el.type === 'checkbox' || el.type === 'radio')) {
      record('check', {
        xpath: getXPath(el),
        selector: getCssSelector(el),
        checked: el.checked,
        inputType: el.type,
      });
    }
  }, true);

  // Form submission
  document.addEventListener('submit', function(e) {
    const form = e.target;
    if (!form) return;
    record('submit', {
      xpath: getXPath(form),
      selector: getCssSelector(form),
      action: form.action || '',
      method: form.method || 'GET',
    });
  }, true);

  // Scroll tracking (debounced)
  let scrollTimer = null;
  let scrollStartY = window.scrollY;
  window.addEventListener('scroll', function() {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(function() {
      const deltaY = window.scrollY - scrollStartY;
      if (Math.abs(deltaY) > 50) {
        record('scroll', {
          deltaY: deltaY,
          scrollY: window.scrollY,
          direction: deltaY > 0 ? 'down' : 'up',
        });
      }
      scrollStartY = window.scrollY;
    }, 300);
  }, { passive: true });

  // Keyboard shortcuts (Enter, Tab, Escape)
  document.addEventListener('keydown', function(e) {
    if (['Enter', 'Tab', 'Escape', 'Backspace', 'Delete'].includes(e.key)) {
      record('keypress', {
        key: e.key,
        xpath: e.target ? getXPath(e.target) : null,
        ctrlKey: e.ctrlKey,
        shiftKey: e.shiftKey,
        altKey: e.altKey,
      });
    }
  }, true);

  console.log('[DK Recorder] Injected — capturing user interactions');
})();
`;

/** Flush script to retrieve and clear captured events */
const FLUSH_SCRIPT = `
(function() {
  const events = window.__dkRecordedEvents || [];
  window.__dkRecordedEvents = [];
  return JSON.stringify(events);
})()
`;

export class ActionRecorder {
  private sessions = new Map<string, RecordingSession>();
  private pollIntervals = new Map<string, ReturnType<typeof setInterval>>();

  /** Start recording on a CDP-connected browser */
  async startRecording(
    cdpClient: CdpClient,
    profileId: string,
    sessionId?: string
  ): Promise<RecordingSession> {
    const id = sessionId ?? `rec-${Date.now()}`;

    const session: RecordingSession = {
      id,
      profileId,
      startedAt: Date.now(),
      actions: [],
      status: "recording",
    };

    // Enable CDP domains for navigation tracking
    await cdpClient.send("Page.enable");
    await cdpClient.send("Runtime.enable");

    // Inject recorder script into current page
    await this.injectRecorder(cdpClient);

    // Auto-inject on new page loads
    await cdpClient.send("Page.addScriptToEvaluateOnNewDocument", {
      source: RECORDER_INJECT_SCRIPT,
    });

    // Listen for navigation events
    cdpClient.on("Page.frameNavigated", (params: unknown) => {
      const p = params as { frame?: { url?: string; parentId?: string } };
      if (p.frame && !p.frame.parentId) {
        const url = p.frame.url ?? "";
        if (url && url !== "about:blank" && session.status === "recording") {
          session.actions.push({
            timestamp: Date.now(),
            action: "navigate",
            params: { url },
            label: `Navigate to ${url}`,
          });
          session.url = url;
        }
      }
    });

    this.sessions.set(id, session);

    // Poll for DOM events captured by injected script
    const interval = setInterval(async () => {
      if (session.status !== "recording") return;
      try {
        await this.flushEvents(cdpClient, session);
      } catch {
        // Page might be navigating
      }
    }, 1000);
    this.pollIntervals.set(id, interval);

    return session;
  }

  /** Inject the recorder script into the current page */
  private async injectRecorder(cdpClient: CdpClient): Promise<void> {
    await cdpClient.send("Runtime.evaluate", {
      expression: RECORDER_INJECT_SCRIPT,
    });
  }

  /** Flush captured events from the page */
  private async flushEvents(
    cdpClient: CdpClient,
    session: RecordingSession
  ): Promise<void> {
    const result = (await cdpClient.send("Runtime.evaluate", {
      expression: FLUSH_SCRIPT,
      returnByValue: true,
    })) as { result?: { value?: string } };

    const raw = result?.result?.value;
    if (!raw) return;

    const events = JSON.parse(raw) as Array<{
      type: string;
      timestamp: number;
      url: string;
      xpath?: string;
      selector?: string;
      text?: string;
      value?: string;
      x?: number;
      y?: number;
      deltaY?: number;
      direction?: string;
      key?: string;
      tag?: string;
      inputType?: string;
      href?: string;
      checked?: boolean;
      label?: string;
      action?: string;
      method?: string;
      ctrlKey?: boolean;
      shiftKey?: boolean;
      altKey?: boolean;
      scrollY?: number;
    }>;

    for (const evt of events) {
      const recorded = this.eventToAction(evt);
      if (recorded) {
        // Deduplicate: skip if last action is identical
        const last = session.actions[session.actions.length - 1];
        if (
          last &&
          last.action === recorded.action &&
          last.xpath === recorded.xpath &&
          Date.now() - last.timestamp < 500
        ) {
          continue;
        }
        session.actions.push(recorded);
      }
    }
  }

  /** Convert a raw DOM event to a workflow action */
  private eventToAction(evt: {
    type: string;
    timestamp: number;
    url?: string;
    xpath?: string;
    selector?: string;
    text?: string;
    value?: string;
    x?: number;
    y?: number;
    deltaY?: number;
    direction?: string;
    key?: string;
    tag?: string;
    inputType?: string;
    href?: string;
    checked?: boolean;
    label?: string;
    action?: string;
    method?: string;
    ctrlKey?: boolean;
    shiftKey?: boolean;
    altKey?: boolean;
  }): RecordedAction | null {
    switch (evt.type) {
      case "click":
        // Skip if it's a link with navigation (handled by Page.frameNavigated)
        if (evt.href && evt.tag === "a") {
          return null; // navigation event will handle this
        }
        return {
          timestamp: evt.timestamp,
          action: "click",
          params: {
            xpath: evt.xpath,
            selector: evt.selector,
            timeout: 5000,
          },
          label: `Click ${evt.tag}${evt.text ? `: "${evt.text.substring(0, 40)}"` : ""}`,
          xpath: evt.xpath,
          selector: evt.selector,
        };

      case "dblclick":
        return {
          timestamp: evt.timestamp,
          action: "double_click",
          params: {
            xpath: evt.xpath,
            selector: evt.selector,
          },
          label: `Double click element`,
          xpath: evt.xpath,
          selector: evt.selector,
        };

      case "type":
        return {
          timestamp: evt.timestamp,
          action: "type",
          params: {
            xpath: evt.xpath,
            selector: evt.selector,
            text: evt.value ?? "",
            clearFirst: true,
          },
          label: `Type "${(evt.value ?? "").substring(0, 30)}${(evt.value ?? "").length > 30 ? "..." : ""}" into ${evt.tag}`,
          xpath: evt.xpath,
          selector: evt.selector,
        };

      case "select":
        return {
          timestamp: evt.timestamp,
          action: "select_dropdown",
          params: {
            xpath: evt.xpath,
            selector: evt.selector,
            value: evt.value,
          },
          label: `Select "${evt.label || evt.value}" in dropdown`,
          xpath: evt.xpath,
          selector: evt.selector,
        };

      case "check":
        return {
          timestamp: evt.timestamp,
          action: "click",
          params: {
            xpath: evt.xpath,
            selector: evt.selector,
          },
          label: `${evt.checked ? "Check" : "Uncheck"} ${evt.inputType || "checkbox"}`,
          xpath: evt.xpath,
          selector: evt.selector,
        };

      case "scroll":
        return {
          timestamp: evt.timestamp,
          action: "scroll",
          params: {
            deltaY: evt.deltaY ?? 0,
            direction: evt.direction ?? "down",
          },
          label: `Scroll ${evt.direction ?? "down"} ${Math.abs(evt.deltaY ?? 0)}px`,
        };

      case "keypress":
        // Only record meaningful keypresses
        if (evt.key === "Enter" || evt.key === "Tab" || evt.key === "Escape") {
          return {
            timestamp: evt.timestamp,
            action: "key_press",
            params: {
              key: evt.key,
            },
            label: `Press ${evt.key}`,
          };
        }
        return null;

      case "submit":
        // Form submit is usually triggered by a click or Enter — skip to avoid dups
        return null;

      default:
        return null;
    }
  }

  /** Pause recording (keep session, stop capturing) */
  pauseRecording(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (session) session.status = "paused";
  }

  /** Resume recording */
  resumeRecording(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (session && session.status === "paused") session.status = "recording";
  }

  /** Stop recording and return all actions */
  stopRecording(sessionId: string): RecordingSession | null {
    const session = this.sessions.get(sessionId);
    if (!session) return null;

    session.status = "stopped";

    const interval = this.pollIntervals.get(sessionId);
    if (interval) {
      clearInterval(interval);
      this.pollIntervals.delete(sessionId);
    }

    return session;
  }

  /** Get current recording session */
  getSession(sessionId: string): RecordingSession | null {
    return this.sessions.get(sessionId) ?? null;
  }

  /** List all recording sessions */
  listSessions(): RecordingSession[] {
    return Array.from(this.sessions.values());
  }

  /** Convert recorded actions to ProfileOS workflow format */
  toWorkflowSteps(
    sessionId: string
  ): Array<{ id: string; action: string; label: string; params: Record<string, unknown>; enabled: boolean }> {
    const session = this.sessions.get(sessionId);
    if (!session) return [];

    return session.actions.map((a, i) => ({
      id: `step-${i + 1}`,
      action: a.action,
      label: a.label,
      params: a.params,
      enabled: true,
    }));
  }

  /** Convert recorded actions to dk-browser FlowStep format */
  toFlowSteps(
    sessionId: string
  ): Array<{ description: string; action: string; params: Record<string, unknown> }> {
    const session = this.sessions.get(sessionId);
    if (!session) return [];

    return session.actions.map((a) => {
      const flowAction = this.mapToFlowAction(a.action);
      return {
        description: a.label,
        action: flowAction,
        params: this.mapToFlowParams(flowAction, a.params),
      };
    });
  }

  /** Map ProfileOS action names to dk-browser flow executor action names */
  private mapToFlowAction(action: string): string {
    const map: Record<string, string> = {
      click: "click",
      double_click: "click",
      type: "type",
      navigate: "navigate",
      go_to_url: "navigate",
      scroll: "scroll",
      key_press: "key_press",
      select_dropdown: "evaluate",
      wait_element: "wait_for_element",
      screenshot: "screenshot",
      delay: "delay",
    };
    return map[action] ?? action;
  }

  /** Map ProfileOS params to dk-browser flow executor params */
  private mapToFlowParams(
    action: string,
    params: Record<string, unknown>
  ): Record<string, unknown> {
    switch (action) {
      case "click":
        return { selector: params.xpath || params.selector };
      case "type":
        return {
          selector: params.xpath || params.selector,
          text: params.text,
          delay: 50,
        };
      case "navigate":
        return { url: params.url };
      case "scroll":
        return { deltaY: params.deltaY };
      case "key_press":
        return { key: params.key };
      case "wait_for_element":
        return {
          selector: params.xpath || params.selector,
          timeout: params.timeout ?? 10000,
        };
      default:
        return params;
    }
  }
}

export const actionRecorder = new ActionRecorder();
