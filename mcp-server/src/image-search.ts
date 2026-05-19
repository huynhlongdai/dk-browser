export interface ImageSearchResult {
  x: number;
  y: number;
  width: number;
  height: number;
  confidence: number;
}

export class ImageSearch {
  async findBySelector(
    client: { send: (method: string, params?: Record<string, unknown>) => Promise<unknown> },
    templateSelector: string,
    searchSelector?: string,
  ): Promise<ImageSearchResult | null> {
    try {
      const result = (await client.send("Runtime.evaluate", {
        expression: `
          (function() {
            const template = document.querySelector('${templateSelector}');
            if (!template) return { error: 'Template not found' };
            const searchArea = ${searchSelector ? `document.querySelector('${searchSelector}')` : "document.body"};
            if (!searchArea) return { error: 'Search area not found' };
            return {
              templateRect: template.getBoundingClientRect(),
              searchRect: searchArea.getBoundingClientRect(),
            };
          })()
        `,
        returnByValue: true,
      })) as { result?: { value?: { templateRect?: DOMRect; searchRect?: DOMRect; error?: string } } };

      const val = result?.result?.value;
      if (val?.error) return null;
      if (!val?.templateRect) return null;

      return {
        x: Math.round(val.templateRect.x + val.templateRect.width / 2),
        y: Math.round(val.templateRect.y + val.templateRect.height / 2),
        width: Math.round(val.templateRect.width),
        height: Math.round(val.templateRect.height),
        confidence: 1.0,
      };
    } catch {
      return null;
    }
  }

  async findByScreenshot(
    client: { send: (method: string, params?: Record<string, unknown>) => Promise<unknown> },
    _templateBase64: string,
  ): Promise<ImageSearchResult | null> {
    try {
      const result = (await client.send("Runtime.evaluate", {
        expression: `
          (function() {
            const all = document.querySelectorAll('button, a, input, [role="button"]');
            const visible = [];
            for (const el of all) {
              const r = el.getBoundingClientRect();
              if (r.width > 0 && r.height > 0 && r.top < window.innerHeight) {
                visible.push({
                  tag: el.tagName,
                  text: el.textContent?.trim().slice(0, 50),
                  x: Math.round(r.x + r.width / 2),
                  y: Math.round(r.y + r.height / 2),
                  width: Math.round(r.width),
                  height: Math.round(r.height),
                });
              }
            }
            return visible;
          })()
        `,
        returnByValue: true,
      })) as { result?: { value?: Array<{ tag: string; text: string; x: number; y: number; width: number; height: number }> } };

      const elements = result?.result?.value;
      if (!elements || elements.length === 0) return null;

      return {
        x: elements[0].x,
        y: elements[0].y,
        width: elements[0].width,
        height: elements[0].height,
        confidence: 0.5,
      };
    } catch {
      return null;
    }
  }
}

export const imageSearch = new ImageSearch();
