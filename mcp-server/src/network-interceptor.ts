export interface NetworkRule {
  pattern: string;
  type: "block" | "mock" | "redirect" | "modify_header";
  mockResponse?: { status: number; body: string; headers?: Record<string, string> };
  redirectUrl?: string;
  modifyHeaders?: Record<string, string>;
}

export class NetworkInterceptor {
  private rules: NetworkRule[] = [];

  addRule(rule: NetworkRule) {
    this.rules.push(rule);
  }

  removeRule(pattern: string) {
    this.rules = this.rules.filter((r) => r.pattern !== pattern);
  }

  clearRules() {
    this.rules = [];
  }

  getRules(): NetworkRule[] {
    return [...this.rules];
  }

  matchRule(url: string): NetworkRule | null {
    for (const rule of this.rules) {
      try {
        if (new RegExp(rule.pattern).test(url)) return rule;
      } catch {
        if (url.includes(rule.pattern)) return rule;
      }
    }
    return null;
  }

  generateCdpCommands(rule: NetworkRule): { method: string; params: Record<string, unknown> }[] {
    const cmds: { method: string; params: Record<string, unknown> }[] = [];

    switch (rule.type) {
      case "block":
        cmds.push({
          method: "Network.setBlockedURLs",
          params: { urls: [rule.pattern] },
        });
        break;
      case "mock":
        if (rule.mockResponse) {
          cmds.push({
            method: "Fetch.enable",
            params: { patterns: [{ urlPattern: rule.pattern, requestStage: "Response" }] },
          });
        }
        break;
      case "redirect":
        if (rule.redirectUrl) {
          cmds.push({
            method: "Fetch.enable",
            params: { patterns: [{ urlPattern: rule.pattern, requestStage: "Request" }] },
          });
        }
        break;
      case "modify_header":
        cmds.push({
          method: "Fetch.enable",
          params: { patterns: [{ urlPattern: rule.pattern, requestStage: "Request" }] },
        });
        break;
    }

    return cmds;
  }
}

export const networkInterceptor = new NetworkInterceptor();
