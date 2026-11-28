type VisualViewportMetrics = {
  height: number;
  offsetLeft: number;
  offsetTop: number;
  width: number;
};

export function getVisualViewportMetrics(): VisualViewportMetrics {
  const visualViewport = window.visualViewport;

  return {
    height: visualViewport?.height ?? window.innerHeight,
    offsetLeft: visualViewport?.offsetLeft ?? 0,
    offsetTop: visualViewport?.offsetTop ?? 0,
    width: visualViewport?.width ?? window.innerWidth,
  };
}

// `anchorViewportLeft` is relative to the visual viewport's left edge.
export function resolveHorizontalOffset({
  anchorViewportLeft,
  floatingWidth,
}: {
  anchorViewportLeft: number;
  floatingWidth: number;
}): number {
  const viewport = getVisualViewportMetrics();

  return Math.max(
    -anchorViewportLeft,
    Math.min(0, viewport.width - anchorViewportLeft - floatingWidth),
  );
}

// `anchorViewportTop` is where the floating element starts when placed below,
// relative to the visual viewport's top edge. `floatingHeight` includes the
// gap between the anchor and the floating element.
export function resolveVerticalPlacement({
  anchorViewportTop,
  floatingHeight,
}: {
  anchorViewportTop: number;
  floatingHeight: number;
}): "above" | "below" {
  const viewport = getVisualViewportMetrics();

  return floatingHeight > viewport.height - anchorViewportTop ? "above" : "below";
}
