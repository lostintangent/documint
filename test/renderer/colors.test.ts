import { describe, expect, test } from "bun:test";
import { blendCanvasColors, resolveContrastingCanvasColor } from "@/renderer/effects/colors";

describe("Canvas color blending", () => {
  test("preserves numeric blending for existing theme colors", () => {
    expect(blendCanvasColors("#000000", "#ffffff", 0.5)).toBe("rgba(128, 128, 128, 1)");
  });

  test("uses native CSS mixing for OKLCH theme colors", () => {
    expect(blendCanvasColors("#c2185b", "oklch(0.556 0 0)", 0.5)).toBe(
      "color-mix(in srgb, #c2185b 50%, oklch(0.556 0 0) 50%)",
    );
  });

  test("blends CSS Color 4 rgb() numerically and leaves invalid hex to native mixing", () => {
    expect(blendCanvasColors("rgb(0 0 0 / 50%)", "rgba(255, 255, 255, 1)", 0.5)).toBe(
      "rgba(128, 128, 128, 0.75)",
    );
    expect(blendCanvasColors("#zzzzzz", "#ffffff", 0.5)).toBe(
      "color-mix(in srgb, #zzzzzz 50%, #ffffff 50%)",
    );
  });
});

describe("Canvas color contrast", () => {
  test("adjusts only low-contrast text toward the readable side, keeping alpha and host-only colors", () => {
    expect(resolveContrastingCanvasColor("#111827", "#fde047", 4.5)).toBe("#111827");
    expect(resolveContrastingCanvasColor("rgba(156, 163, 175, 0.5)", "#ffffff", 4.5)).toBe(
      "rgba(109, 114, 123, 0.5)",
    );
    expect(resolveContrastingCanvasColor("#1f2937", "#1e3a8a", 4.5)).toBe("rgba(177, 180, 185, 1)");
    expect(resolveContrastingCanvasColor("oklch(0.5 0 0)", "#ffffff", 4.5)).toBe("oklch(0.5 0 0)");
  });
});
