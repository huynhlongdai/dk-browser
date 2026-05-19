import type { CdpClient } from "./cdp-client.js";
import { humanClick, humanType, humanScroll } from "./human-behavior.js";
import type {
  NavigateParams,
  ClickParams,
  TypeParams,
  ScrollParams,
  ScreenshotParams,
  ExtractParams,
  KeyPressParams,
  WaitForElementParams,
  ScrollToElementParams,
  GetCookiesParams,
  SetCookiesParams,
  DragParams,
  FileUploadParams,
  SelectDropdownParams,
  SwitchToFrameParams,
} from "./types.js";

export async function navigate(client: CdpClient, params: NavigateParams) {
  await client.send("Page.enable", {});
  const result = (await client.send("Page.navigate", {
    url: params.url,
  })) as { frameId: string; loaderId?: string };

  if (params.waitUntil !== "domcontentloaded") {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Navigation timeout")), 15000);
      client.on("Page.loadEventFired", () => {
        clearTimeout(timeout);
        resolve();
      });
    });
  }

  return { frameId: result.frameId, url: params.url };
}

export async function click(client: CdpClient, params: ClickParams) {
  if (params.selector) {
    const result = (await client.send("Runtime.evaluate", {
      expression: `
        (() => {
          const el = document.querySelector(${JSON.stringify(params.selector)});
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { x: r.left + r.width/2, y: r.top + r.height/2 };
        })()
      `,
      returnByValue: true,
    })) as { result: { value: { x: number; y: number } | null } };

    if (!result.result.value) {
      throw new Error(`Element not found: ${params.selector}`);
    }
    params.x = result.result.value.x;
    params.y = result.result.value.y;
  }

  const x = params.x ?? 0;
  const y = params.y ?? 0;
  const button = params.button ?? "left";

  await humanClick(client, x, y, button);

  return { x, y, button };
}

export async function typeText(client: CdpClient, params: TypeParams) {
  if (params.selector) {
    await click(client, { profileId: params.profileId, selector: params.selector });
  }

  // Use human-like typing unless caller explicitly sets delay=0 (fast mode)
  if (params.delay === 0) {
    await client.send("Input.insertText", { text: params.text });
  } else {
    const speed = params.delay && params.delay > 100 ? "slow"
                : params.delay && params.delay < 50  ? "fast"
                : "normal";
    await humanType(client, params.text, speed);
  }

  return { typed: params.text.length };
}

export async function scroll(client: CdpClient, params: ScrollParams) {
  await humanScroll(
    client,
    params.deltaY ?? 300,
    params.x ?? 512,
    params.y ?? 300
  );
  return { scrolled: true };
}

export async function screenshot(client: CdpClient, params: ScreenshotParams) {
  if (params.selector) {
    const box = (await client.send("Runtime.evaluate", {
      expression: `
        (() => {
          const el = document.querySelector(${JSON.stringify(params.selector)});
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { x: r.left, y: r.top, width: r.width, height: r.height };
        })()
      `,
      returnByValue: true,
    })) as { result: { value: { x: number; y: number; width: number; height: number } | null } };

    if (box.result.value) {
      const { x, y, width, height } = box.result.value;
      const result = (await client.send("Page.captureScreenshot", {
        clip: { x, y, width, height, scale: 1 },
        format: "png",
      })) as { data: string };
      return { data: result.data, mimeType: "image/png" };
    }
  }

  const result = (await client.send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: params.fullPage === true,
  })) as { data: string };

  return { data: result.data, mimeType: "image/png" };
}

export async function extractContent(client: CdpClient, params: ExtractParams) {
  const expression = params.selector
    ? params.attribute
      ? `document.querySelector(${JSON.stringify(params.selector)})?.getAttribute(${JSON.stringify(params.attribute)})`
      : `document.querySelector(${JSON.stringify(params.selector)})?.innerText`
    : `document.body.innerText`;

  const result = (await client.send("Runtime.evaluate", {
    expression,
    returnByValue: true,
  })) as { result: { value: unknown } };

  return { content: result.result.value };
}

export async function getPageInfo(client: CdpClient) {
  const result = (await client.send("Runtime.evaluate", {
    expression: `({ url: location.href, title: document.title, readyState: document.readyState })`,
    returnByValue: true,
  })) as { result: { value: { url: string; title: string; readyState: string } } };

  return result.result.value;
}

export async function evaluateJs(client: CdpClient, expression: string) {
  const result = (await client.send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
  })) as { result: { value: unknown; type: string }; exceptionDetails?: { text: string } };

  if (result.exceptionDetails) {
    throw new Error(`JS evaluation error: ${result.exceptionDetails.text}`);
  }

  return result.result.value;
}

export async function closeTab(client: CdpClient) {
  await client.send("Page.close", {});
  return { closed: true };
}

export async function reload(client: CdpClient) {
  await client.send("Page.enable", {});
  await client.send("Page.reload", {});
  await new Promise<void>((resolve) => {
    const onLoad = () => { resolve(); };
    client.on("Page.loadEventFired", onLoad);
    setTimeout(() => resolve(), 15000);
  });
  return { reloaded: true };
}

export async function goBack(client: CdpClient) {
  await client.send("Page.enable", {});
  const navPromise = new Promise<string>((resolve) => {
    const onLoad = () => { resolve(''); };
    client.on("Page.loadEventFired", onLoad);
    setTimeout(() => resolve(''), 10000);
  });
  await client.send("Runtime.evaluate", {
    expression: `history.back()`,
    returnByValue: true,
  });
  await navPromise;
  const result = (await client.send("Runtime.evaluate", {
    expression: `location.href`,
    returnByValue: true,
  })) as { result: { value: string } };
  return { url: result.result.value };
}

export async function goForward(client: CdpClient) {
  await client.send("Page.enable", {});
  const navPromise = new Promise<string>((resolve) => {
    const onLoad = () => { resolve(''); };
    client.on("Page.loadEventFired", onLoad);
    setTimeout(() => resolve(''), 10000);
  });
  await client.send("Runtime.evaluate", {
    expression: `history.forward()`,
    returnByValue: true,
  });
  await navPromise;
  const result = (await client.send("Runtime.evaluate", {
    expression: `location.href`,
    returnByValue: true,
  })) as { result: { value: string } };
  return { url: result.result.value };
}

export async function keyPress(client: CdpClient, params: KeyPressParams) {
  const key = params.key;

  const isSingleChar = key.length === 1;

  if (isSingleChar) {
    await client.send("Input.dispatchKeyEvent", {
      type: "keyDown",
      text: key,
    });
    await client.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      text: key,
    });
  } else {
    await client.send("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key,
    });
    await client.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
    });
  }

  return { key };
}

export async function waitForElement(client: CdpClient, params: WaitForElementParams) {
  const timeout = params.timeout ?? 10000;
  const start = Date.now();

  while (Date.now() - start < timeout) {
    const result = (await client.send("Runtime.evaluate", {
      expression: `!!document.querySelector(${JSON.stringify(params.selector)})`,
      returnByValue: true,
    })) as { result: { value: boolean } };

    if (result.result.value) {
      return { found: true, selector: params.selector, elapsed: Date.now() - start };
    }
    await new Promise((r) => setTimeout(r, 200));
  }

  throw new Error(`Element "${params.selector}" not found within ${timeout}ms`);
}

export async function scrollToElement(client: CdpClient, params: ScrollToElementParams) {
  const result = (await client.send("Runtime.evaluate", {
    expression: `
      (() => {
        const el = document.querySelector(${JSON.stringify(params.selector)});
        if (!el) return null;
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width/2, y: r.top + r.height/2 };
      })()
    `,
    returnByValue: true,
  })) as { result: { value: { x: number; y: number } | null } };

  if (!result.result.value) {
    throw new Error(`Element not found: ${params.selector}`);
  }

  return { scrolledTo: params.selector, ...result.result.value };
}

export async function getCookies(client: CdpClient, params: GetCookiesParams) {
  await client.send("Network.enable", {});
  const result = (await client.send("Network.getCookies", {
    urls: params.urls,
  })) as { cookies: Array<Record<string, unknown>> };

  return { cookies: result.cookies };
}

export async function setCookies(client: CdpClient, params: SetCookiesParams) {
  await client.send("Network.enable", {});
  for (const cookie of params.cookies) {
    await client.send("Network.setCookie", {
      name: cookie.name,
      value: cookie.value,
      domain: cookie.domain,
      path: cookie.path ?? "/",
      httpOnly: cookie.httpOnly,
      secure: cookie.secure,
      sameSite: cookie.sameSite,
      expires: cookie.expires,
    });
  }
  return { set: params.cookies.length };
}

export async function drag(client: CdpClient, params: DragParams) {
  let fromX: number, fromY: number, toX: number, toY: number;

  if (params.fromSelector) {
    const fromResult = (await client.send("Runtime.evaluate", {
      expression: `
        (() => {
          const el = document.querySelector(${JSON.stringify(params.fromSelector)});
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { x: r.left + r.width/2, y: r.top + r.height/2 };
        })()
      `,
      returnByValue: true,
    })) as { result: { value: { x: number; y: number } | null } };
    if (!fromResult.result.value) throw new Error(`From element not found: ${params.fromSelector}`);
    fromX = fromResult.result.value.x;
    fromY = fromResult.result.value.y;
  } else {
    fromX = params.fromX ?? 0;
    fromY = params.fromY ?? 0;
  }

  if (params.toSelector) {
    const toResult = (await client.send("Runtime.evaluate", {
      expression: `
        (() => {
          const el = document.querySelector(${JSON.stringify(params.toSelector)});
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { x: r.left + r.width/2, y: r.top + r.height/2 };
        })()
      `,
      returnByValue: true,
    })) as { result: { value: { x: number; y: number } | null } };
    if (!toResult.result.value) throw new Error(`To element not found: ${params.toSelector}`);
    toX = toResult.result.value.x;
    toY = toResult.result.value.y;
  } else {
    toX = params.toX ?? 0;
    toY = params.toY ?? 0;
  }

  const steps = params.steps ?? 10;

  await client.send("Input.dispatchMouseEvent", {
    type: "mouseMoved", x: fromX, y: fromY,
  });
  await client.send("Input.dispatchMouseEvent", {
    type: "mousePressed", x: fromX, y: fromY, button: "left", clickCount: 1,
  });

  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const cx = fromX + (toX - fromX) * t;
    const cy = fromY + (toY - fromY) * t;
    await client.send("Input.dispatchMouseEvent", {
      type: "mouseMoved", x: cx, y: cy, button: "left",
    });
    await new Promise((r) => setTimeout(r, 20));
  }

  await client.send("Input.dispatchMouseEvent", {
    type: "mouseReleased", x: toX, y: toY, button: "left", clickCount: 1,
  });

  return { fromX, fromY, toX, toY };
}

export async function mouseHold(client: CdpClient, params: { x: number; y: number; holdMs: number }) {
  const { x, y, holdMs } = params;
  await client.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await client.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
  await new Promise((r) => setTimeout(r, holdMs));
  await client.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  return { x, y, holdMs };
}

export async function fileUpload(client: CdpClient, params: FileUploadParams) {
  const nodeResult = (await client.send("Runtime.evaluate", {
    expression: `
      (() => {
        const el = document.querySelector(${JSON.stringify(params.selector)});
        if (!el) return null;
        return { objectId: null, found: true };
      })()
    `,
    returnByValue: true,
  })) as { result: { value: { found: boolean } | null } };

  if (!nodeResult.result.value?.found) {
    throw new Error(`File input not found: ${params.selector}`);
  }

  const docResult = (await client.send("DOM.getDocument", { depth: -1 })) as {
    root: { nodeId: number };
  };

  const queryResult = (await client.send("DOM.querySelector", {
    nodeId: docResult.root.nodeId,
    selector: params.selector,
  })) as { nodeId: number };

  await client.send("DOM.setFileInputFiles", {
    nodeId: queryResult.nodeId,
    files: params.filePaths,
  });

  return { uploaded: params.filePaths.length, files: params.filePaths };
}

export async function selectDropdown(client: CdpClient, params: SelectDropdownParams) {
  let expression: string;
  if (params.value !== undefined) {
    expression = `
      (() => {
        const el = document.querySelector(${JSON.stringify(params.selector)});
        if (!el) return null;
        el.value = ${JSON.stringify(params.value)};
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.dispatchEvent(new Event('input', { bubbles: true }));
        return el.value;
      })()
    `;
  } else if (params.label !== undefined) {
    expression = `
      (() => {
        const el = document.querySelector(${JSON.stringify(params.selector)});
        if (!el) return null;
        const option = Array.from(el.options).find(o => o.textContent.trim() === ${JSON.stringify(params.label)});
        if (!option) return null;
        el.value = option.value;
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.dispatchEvent(new Event('input', { bubbles: true }));
        return el.value;
      })()
    `;
  } else if (params.index !== undefined) {
    expression = `
      (() => {
        const el = document.querySelector(${JSON.stringify(params.selector)});
        if (!el) return null;
        if (${params.index} >= el.options.length) return null;
        el.selectedIndex = ${params.index};
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.dispatchEvent(new Event('input', { bubbles: true }));
        return el.value;
      })()
    `;
  } else {
    throw new Error("Must provide value, label, or index for dropdown selection");
  }

  const result = (await client.send("Runtime.evaluate", {
    expression,
    returnByValue: true,
  })) as { result: { value: string | null } };

  if (result.result.value === null) {
    throw new Error(`Could not select option in dropdown: ${params.selector}`);
  }

  return { selected: result.result.value, selector: params.selector };
}

export async function switchToFrame(client: CdpClient, params: SwitchToFrameParams) {
  const frameTree = (await client.send("Page.getFrameTree", {})) as {
    frameTree: {
      frame: { id: string; url: string; name?: string };
      childFrames?: Array<{
        frame: { id: string; url: string; name?: string };
        childFrames?: unknown[];
      }>;
    };
  };

  function findFrame(tree: typeof frameTree.frameTree, target: SwitchToFrameParams): string | null {
    if (target.frameId && tree.frame.id === target.frameId) return tree.frame.id;
    if (target.name && tree.frame.name === target.name) return tree.frame.id;
    if (target.url && tree.frame.url.includes(target.url)) return tree.frame.id;

    for (const child of tree.childFrames ?? []) {
      const found = findFrame(child as typeof frameTree.frameTree, target);
      if (found) return found;
    }
    return null;
  }

  let frameId: string | null = null;

  if (params.selector) {
    const result = (await client.send("Runtime.evaluate", {
      expression: `
        (() => {
          const el = document.querySelector(${JSON.stringify(params.selector)});
          if (!el || el.tagName !== 'IFRAME') return null;
          return el.src || el.name || el.id;
        })()
      `,
      returnByValue: true,
    })) as { result: { value: string | null } };

    if (result.result.value) {
      frameId = findFrame(frameTree.frameTree, { profileId: params.profileId, url: result.result.value });
      if (!frameId) {
        frameId = findFrame(frameTree.frameTree, { profileId: params.profileId, name: result.result.value });
      }
    }
  } else {
    frameId = findFrame(frameTree.frameTree, params);
  }

  if (!frameId) {
    throw new Error("Frame not found");
  }

  client.setActiveFrame(frameId);
  return { frameId, switched: true };
}

export async function switchToMainFrame(client: CdpClient) {
  client.setActiveFrame(null);
  return { switched: true };
}

export async function acceptAlert(client: CdpClient) {
  await client.send("Page.handleJavaScriptDialog", { accept: true });
  return { accepted: true };
}

export async function dismissAlert(client: CdpClient) {
  await client.send("Page.handleJavaScriptDialog", { accept: false });
  return { dismissed: true };
}

export async function delay(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
  return { waited: ms };
}

const sessionVariables = new Map<string, unknown>();

export async function setVariable(key: string, value: unknown) {
  sessionVariables.set(key, value);
  return { key, value };
}

export async function getVariable(key: string) {
  const value = sessionVariables.get(key);
  if (value === undefined) {
    throw new Error(`Variable "${key}" not found`);
  }
  return { key, value };
}
