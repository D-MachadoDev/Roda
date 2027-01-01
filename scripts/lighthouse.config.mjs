import { desktopConfig } from "lighthouse";

export const devices = [
  { name: "mobile", width: 390, height: 844, mobile: true, deviceScaleFactor: 1.75 },
  { name: "desktop", width: 1440, height: 900, mobile: false, deviceScaleFactor: 1 },
];

export function auditOptions(device, { seo = false, mode = "navigation" } = {}) {
  const { width, height, mobile, deviceScaleFactor } = device;
  return {
    config: {
      extends: "lighthouse:default",
      settings: {
        ...(mobile ? {} : desktopConfig.settings),
        screenEmulation: { width, height, mobile, deviceScaleFactor, disabled: false },
        onlyCategories: [
          ...(mode === "snapshot" ? [] : ["performance"]),
          ...(mode === "timespan" ? [] : ["accessibility"]),
          "best-practices",
          ...(seo ? ["seo"] : []),
        ],
      },
    },
    flags: { logLevel: "error" },
  };
}
