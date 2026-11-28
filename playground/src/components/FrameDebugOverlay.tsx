import { useEffect, useRef } from "react";
import type { DocumentFrame } from "@/renderer";
import { RENDER_FRAME_EVENT, type RenderFrameEvent } from "@/component/lib/diagnostics";

type DebugRect = { height: number; left: number; top: number; width: number };

const debugColors = {
  activeBlock: {
    fill: "rgba(239, 68, 68, 0.12)",
    stroke: "rgba(239, 68, 68, 0.78)",
  },
  activeTableBand: {
    fill: "rgba(239, 68, 68, 0.10)",
    stroke: "rgba(239, 68, 68, 0.72)",
  },
  activeTableBorder: "rgba(239, 68, 68, 0.9)",
  blockquoteRule: {
    fill: "rgba(14, 165, 233, 0.14)",
    stroke: "rgba(14, 165, 233, 0.86)",
  },
  comment: {
    fill: "rgba(249, 115, 22, 0.18)",
    stroke: "rgba(249, 115, 22, 0.86)",
  },
  container: {
    fill: "rgba(34, 197, 94, 0.10)",
    stroke: "rgba(34, 197, 94, 0.72)",
  },
  dividerRule: "rgba(148, 163, 184, 0.82)",
  headingRule: {
    fill: "rgba(99, 102, 241, 0.12)",
    stroke: "rgba(99, 102, 241, 0.86)",
  },
  lineBounds: "rgba(14, 165, 233, 0.55)",
  listMarker: {
    fill: "rgba(22, 163, 74, 0.12)",
    stroke: "rgba(22, 163, 74, 0.86)",
  },
  selection: {
    fill: "rgba(234, 179, 8, 0.18)",
    stroke: "rgba(234, 179, 8, 0.86)",
  },
} as const;
const textSegmentStrokeByAtom = {
  image: "rgba(168, 85, 247, 0.86)",
  "inline-code": "rgba(99, 102, 241, 0.82)",
  mention: "rgba(236, 72, 153, 0.86)",
  resource: "rgba(20, 184, 166, 0.86)",
  text: "rgba(59, 130, 246, 0.44)",
} satisfies Record<DocumentFrame["lines"][number]["segments"][number]["atom"], string>;

export function FrameDebugOverlay({ enabled }: { enabled: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const latestRenderFrameRef = useRef<RenderFrameEvent | null>(null);

  useEffect(() => {
    const handleRenderFrame = (event: Event) => {
      const detail = (event as CustomEvent<RenderFrameEvent>).detail;

      latestRenderFrameRef.current = detail;
      paintDebugOverlay(canvasRef.current, detail);
    };

    window.addEventListener(RENDER_FRAME_EVENT, handleRenderFrame);

    return () => {
      window.removeEventListener(RENDER_FRAME_EVENT, handleRenderFrame);
    };
  }, []);

  useEffect(() => {
    if (enabled) {
      paintDebugOverlay(canvasRef.current, latestRenderFrameRef.current);
    }
  }, [enabled]);

  if (!enabled) {
    return null;
  }

  return <canvas aria-hidden="true" className="pointer-events-none fixed z-30" ref={canvasRef} />;
}

function paintDebugOverlay(canvas: HTMLCanvasElement | null, renderFrame: RenderFrameEvent | null) {
  if (!canvas || !renderFrame) {
    return;
  }

  const context = prepareDebugCanvas(canvas, renderFrame);
  const { chrome, lines } = renderFrame.frame;

  // Each layer paints across every line before the next one starts, so later
  // layers stay on top.
  for (const line of lines) {
    strokeDebugRect(context, debugColors.lineBounds, line.layoutLine);
  }

  for (const line of lines) {
    if (line.activeBlockBackground) {
      fillDebugRect(context, debugColors.activeBlock, line.activeBlockBackground.rect);
    }
  }

  for (const surface of chrome.codeBlockSurfaces) {
    if (surface.activeBlockBackground) {
      fillDebugRect(context, debugColors.activeBlock, surface.activeBlockBackground.rect);
    }
    fillDebugRect(context, debugColors.container, surface.rect);
  }

  for (const cell of chrome.tableCells) {
    fillDebugRect(context, debugColors.container, cell.rect);
  }

  for (const line of lines) {
    if (line.selectionHighlight) {
      fillDebugRect(context, debugColors.selection, line.selectionHighlight.rect);
    }
    for (const comment of line.commentHighlights) {
      fillDebugRect(context, debugColors.comment, comment.rect);
    }
  }

  for (const { layoutLine, segments } of lines) {
    for (const segment of segments) {
      strokeDebugRect(context, textSegmentStrokeByAtom[segment.atom], {
        height: layoutLine.height,
        left: segment.left,
        top: layoutLine.top,
        width: segment.right - segment.left,
      });
    }
  }

  for (const { listMarker: marker } of lines) {
    if (marker) {
      fillDebugRect(
        context,
        debugColors.listMarker,
        marker.kind === "ordered"
          ? { height: 14, left: marker.anchorX - 14, top: marker.textBaseline - 12, width: 14 }
          : marker.rect,
      );
    }
  }

  if (chrome.activeTableCellGeometry) {
    for (const band of chrome.activeTableCellGeometry.bands) {
      fillDebugRect(context, debugColors.activeTableBand, band);
    }
    strokeDebugRect(
      context,
      debugColors.activeTableBorder,
      chrome.activeTableCellGeometry.borderRect,
    );
  }

  for (const rule of chrome.dividerRules) {
    strokeDebugRect(context, debugColors.dividerRule, rule);
  }

  for (const rule of chrome.headingRules.values()) {
    fillDebugRect(context, debugColors.headingRule, rule);
  }

  for (const rule of chrome.blockquoteRules.values()) {
    fillDebugRect(context, debugColors.blockquoteRule, rule.rect);
  }
}

function prepareDebugCanvas(canvas: HTMLCanvasElement, renderFrame: RenderFrameEvent) {
  const sourceCanvas = renderFrame.canvas;
  const bounds = sourceCanvas.getBoundingClientRect();
  const width = Math.max(1, bounds.width);
  const height = Math.max(1, bounds.height);

  if (canvas.width !== sourceCanvas.width || canvas.height !== sourceCanvas.height) {
    canvas.width = sourceCanvas.width;
    canvas.height = sourceCanvas.height;
  }

  canvas.style.left = `${bounds.left}px`;
  canvas.style.top = `${bounds.top}px`;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;

  const context = canvas.getContext("2d")!;

  context.setTransform(sourceCanvas.width / width, 0, 0, sourceCanvas.height / height, 0, 0);
  context.clearRect(0, 0, width, height);
  context.translate(0, -renderFrame.frame.layer.paintTop);
  context.lineWidth = 1;

  return context;
}

function fillDebugRect(
  context: CanvasRenderingContext2D,
  colors: { fill: string; stroke: string },
  rect: DebugRect,
) {
  context.fillStyle = colors.fill;
  context.fillRect(rect.left, rect.top, rect.width, rect.height);
  strokeDebugRect(context, colors.stroke, rect);
}

function strokeDebugRect(context: CanvasRenderingContext2D, strokeStyle: string, rect: DebugRect) {
  context.strokeStyle = strokeStyle;
  context.strokeRect(rect.left, rect.top, rect.width, rect.height);
}
