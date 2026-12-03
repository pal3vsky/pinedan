import { describe, expect, it } from "bun:test";
import { devices, fitDevice, fitLabel } from "../../src/ui/devices.ts";

const byId = (id: string) => devices.find((device) => device.id === id)!;

describe("devices.ts", () => {
  describe("devices", () => {
    it("lists the presets from the plan in shortcut order", () => {
      expect(devices.map((device) => [device.id, device.width, device.height])).toEqual([
        ["responsive", undefined, undefined],
        ["desktop", 1920, 1080],
        ["laptop", 1366, 768],
        ["iphone", 390, 844],
        ["pixel", 412, 924],
      ]);
    });
  });

  describe("fitDevice", () => {
    it("fills the stage for responsive", () => {
      expect(fitDevice(byId("responsive"), { width: 1000.4, height: 700.6 })).toEqual({ width: 1000, height: 701, scale: 1 });
    });

    it("keeps a preset that fits at 100%", () => {
      expect(fitDevice(byId("iphone"), { width: 1400, height: 900 })).toEqual({ width: 390, height: 844, scale: 1 });
    });

    it("scales down by the tighter axis", () => {
      expect(fitDevice(byId("desktop"), { width: 960, height: 1080 }).scale).toBe(0.5);
      expect(fitDevice(byId("desktop"), { width: 1920, height: 540 }).scale).toBe(0.5);
    });

    it("keeps the true preset size when scaled", () => {
      const fit = fitDevice(byId("laptop"), { width: 683, height: 2000 });
      expect([fit.width, fit.height, fit.scale]).toEqual([1366, 768, 0.5]);
    });

    it("never returns a negative scale", () => {
      expect(fitDevice(byId("pixel"), { width: -10, height: 0 }).scale).toBe(0);
    });
  });

  describe("fitLabel", () => {
    it("shows size and rounded zoom", () => {
      expect(fitLabel({ width: 1920, height: 1080, scale: 0.7333 })).toBe("1920 × 1080 · 73%");
    });
  });
});
