export type Device = { id: string; name: string; width?: number; height?: number };

export type Size = { width: number; height: number };

export type Fit = Size & { scale: number };

export const devices: Device[] = [
  { id: "responsive", name: "Responsive" },
  { id: "desktop", name: "Desktop 16:9", width: 1920, height: 1080 },
  { id: "laptop", name: "Laptop", width: 1366, height: 768 },
  { id: "iphone", name: "iPhone 16e", width: 390, height: 844 },
  { id: "pixel", name: "Pixel 9", width: 412, height: 924 },
];

export function fitDevice(device: Device, stage: Size): Fit {
  if (!device.width || !device.height) return { width: Math.round(stage.width), height: Math.round(stage.height), scale: 1 };
  const scale = Math.min(1, stage.width / device.width, stage.height / device.height);
  return { width: device.width, height: device.height, scale: Math.max(0, scale) };
}

export function fitLabel(fit: Fit): string {
  return `${fit.width} × ${fit.height} · ${Math.round(fit.scale * 100)}%`;
}
