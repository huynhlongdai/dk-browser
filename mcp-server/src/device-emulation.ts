export interface DevicePreset {
  name: string;
  width: number;
  height: number;
  deviceScaleFactor: number;
  mobile: boolean;
  userAgent: string;
}

export const DEVICE_PRESETS: Record<string, DevicePreset> = {
  "iPhone 17": {
    name: "iPhone 17",
    width: 393,
    height: 852,
    deviceScaleFactor: 3,
    mobile: true,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Mobile/15E148 Safari/604.1",
  },
  "iPhone 17 Pro Max": {
    name: "iPhone 17 Pro Max",
    width: 440,
    height: 956,
    deviceScaleFactor: 3,
    mobile: true,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Mobile/15E148 Safari/604.1",
  },
  "iPhone 16": {
    name: "iPhone 16",
    width: 393,
    height: 852,
    deviceScaleFactor: 3,
    mobile: true,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  },
  "iPhone 15": {
    name: "iPhone 15",
    width: 393,
    height: 852,
    deviceScaleFactor: 3,
    mobile: true,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
  },
  "iPhone SE": {
    name: "iPhone SE",
    width: 375,
    height: 667,
    deviceScaleFactor: 2,
    mobile: true,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
  },
  "iPad": {
    name: "iPad",
    width: 810,
    height: 1080,
    deviceScaleFactor: 2,
    mobile: false,
    userAgent: "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
  },
  "Pixel 7": {
    name: "Pixel 7",
    width: 412,
    height: 915,
    deviceScaleFactor: 2.625,
    mobile: true,
    userAgent: "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/116.0.0.0 Mobile Safari/537.36",
  },
  "Galaxy S23": {
    name: "Galaxy S23",
    width: 360,
    height: 780,
    deviceScaleFactor: 3,
    mobile: true,
    userAgent: "Mozilla/5.0 (Linux; Android 13; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/116.0.0.0 Mobile Safari/537.36",
  },
  "Desktop 1080p": {
    name: "Desktop 1080p",
    width: 1920,
    height: 1080,
    deviceScaleFactor: 1,
    mobile: false,
    userAgent: "",
  },
  "Desktop 1440p": {
    name: "Desktop 1440p",
    width: 2560,
    height: 1440,
    deviceScaleFactor: 1,
    mobile: false,
    userAgent: "",
  },
};

export function getDevicePreset(name: string): DevicePreset | undefined {
  return DEVICE_PRESETS[name];
}

export function listDevicePresets(): { name: string; width: number; height: number; mobile: boolean }[] {
  return Object.values(DEVICE_PRESETS).map((d) => ({
    name: d.name,
    width: d.width,
    height: d.height,
    mobile: d.mobile,
  }));
}

export type WindowLayout = "grid" | "side-by-side" | "stacked" | "cascade";

export interface WindowBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Calculate window positions for N profiles given a layout strategy.
 * screenWidth/screenHeight default to 2560x1440 (adjustable).
 */
export function calculateLayout(
  count: number,
  layout: WindowLayout,
  screenWidth = 2560,
  screenHeight = 1440,
): WindowBounds[] {
  const bounds: WindowBounds[] = [];

  switch (layout) {
    case "side-by-side": {
      const w = Math.floor(screenWidth / count);
      for (let i = 0; i < count; i++) {
        bounds.push({ left: i * w, top: 0, width: w, height: screenHeight });
      }
      break;
    }
    case "stacked": {
      const h = Math.floor(screenHeight / count);
      for (let i = 0; i < count; i++) {
        bounds.push({ left: 0, top: i * h, width: screenWidth, height: h });
      }
      break;
    }
    case "cascade": {
      const offset = 40;
      const w = Math.floor(screenWidth * 0.6);
      const h = Math.floor(screenHeight * 0.7);
      for (let i = 0; i < count; i++) {
        bounds.push({ left: i * offset, top: i * offset, width: w, height: h });
      }
      break;
    }
    case "grid":
    default: {
      const cols = Math.ceil(Math.sqrt(count));
      const rows = Math.ceil(count / cols);
      const w = Math.floor(screenWidth / cols);
      const h = Math.floor(screenHeight / rows);
      for (let i = 0; i < count; i++) {
        const col = i % cols;
        const row = Math.floor(i / cols);
        bounds.push({ left: col * w, top: row * h, width: w, height: h });
      }
      break;
    }
  }

  return bounds;
}
