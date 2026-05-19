import type { BrowserType } from "./browser-adapter.js";

export interface BrowserProfile {
  id: string;
  name: string;
  browserType: BrowserType;
  debuggingPort: number;
  userDataDir: string;
  status: "running" | "stopped" | "unknown";
  activeTabId?: number;
  windowIds: number[];
}

export interface ProfileRegistry {
  [profileId: string]: BrowserProfile;
}

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id: number | string;
  method: string;
  params?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: number | string;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export interface JsonRpcNotification {
  jsonrpc: "2.0";
  method: string;
  params?: unknown;
}

export type JsonRpcMessage = JsonRpcRequest | JsonRpcResponse | JsonRpcNotification;

export interface NavigateParams {
  profileId: string;
  url: string;
  waitUntil?: "load" | "domcontentloaded" | "networkidle";
}

export interface ClickParams {
  profileId: string;
  selector?: string;
  x?: number;
  y?: number;
  button?: "left" | "right" | "middle";
}

export interface TypeParams {
  profileId: string;
  selector?: string;
  text: string;
  delay?: number;
}

export interface ScrollParams {
  profileId: string;
  x?: number;
  y?: number;
  deltaX?: number;
  deltaY?: number;
}

export interface ScreenshotParams {
  profileId: string;
  fullPage?: boolean;
  selector?: string;
}

export interface ExtractParams {
  profileId: string;
  selector?: string;
  attribute?: string;
}

export interface ParallelAction {
  profileId: string;
  method: string;
  params: Record<string, unknown>;
}

export interface KeyPressParams {
  profileId: string;
  key: string;
  modifiers?: number;
}

export interface WaitForElementParams {
  profileId: string;
  selector: string;
  timeout?: number;
}

export interface ScrollToElementParams {
  profileId: string;
  selector: string;
}

export interface GetCookiesParams {
  profileId: string;
  urls?: string[];
}

export interface SetCookiesParams {
  profileId: string;
  cookies: Array<{ name: string; value: string; domain?: string; path?: string; httpOnly?: boolean; secure?: boolean; sameSite?: "Strict" | "Lax" | "None"; expires?: number }>;
}

export interface DragParams {
  profileId: string;
  fromSelector?: string;
  toSelector?: string;
  fromX?: number;
  fromY?: number;
  toX?: number;
  toY?: number;
  steps?: number;
}

export interface FileUploadParams {
  profileId: string;
  selector: string;
  filePaths: string[];
}

export interface SelectDropdownParams {
  profileId: string;
  selector: string;
  value?: string;
  label?: string;
  index?: number;
}

export interface SwitchToFrameParams {
  profileId: string;
  selector?: string;
  frameId?: string;
  name?: string;
  url?: string;
}

export interface BridgeMessage {
  type: "command" | "event" | "pong" | "ping";
  requestId?: string;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: string;
  profiles?: BrowserProfile[];
}
