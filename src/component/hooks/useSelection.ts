import {
  setSelection,
  type EditorPoint,
  type EditorSelectionPoint,
  type NormalizedEditorSelection,
  updateSelectionFromDrag,
} from "@/editor";
import { type PointerEvent, useEffectEvent, useRef, useState } from "react";
import {
  normalizedSelectionSprig,
  selectionHandlesSprig,
  selectionRangeSprig,
  useDocumintStore,
  useEditorCommand,
  useSprig,
} from "../store";
import {
  selectionLeafSprig,
  type PromotedSelectionThread,
  type SelectionLeaf,
} from "../overlays/leaves/sprigs";
import { equalShallowObject } from "../store/core/equality";
import type { FocusInput } from "./useInput";

type SelectionHandleKind = "start" | "end";

// The drag handles at both ends of a selection or a selected image.
export type ResizeHandle = {
  end: { left: number; props: ResizeHandleProps; top: number };
  start: { left: number; props: ResizeHandleProps; top: number };
};

export type ResizeHandleProps = {
  onPointerCancel: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerDown: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerMove: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerUp: (event: PointerEvent<HTMLDivElement>) => void;
};

type UseSelectionOptions = {
  resolvePoint: (event: PointerEvent<HTMLElement>) => EditorPoint | null;
  showLeaf: boolean;

  // Host callbacks the hook invokes.
  autoScrollDuringDrag: (event: PointerEvent<HTMLElement>) => void;
  focusInput: FocusInput;
  onActivity: () => void;
};

type SelectionController = {
  handle: ResizeHandle | null;
  leaf: SelectionLeaf | null;
  promoteLeafToThread: (threadIndex: number) => void;
};

export function useSelection({
  autoScrollDuringDrag,
  focusInput,
  onActivity,
  resolvePoint,
  showLeaf,
}: UseSelectionOptions): SelectionController {
  /* Derived selection state */

  const store = useDocumintStore();
  const normalizedSelection = useSprig(normalizedSelectionSprig);
  const selectionHandles = useSprig(selectionHandlesSprig);
  const setEditorSelection = useEditorCommand(setSelection);
  const dragSelectionHandle = useEditorCommand(updateSelectionFromDrag);

  /* Selection leaf */

  const selectionRange = useSprig(selectionRangeSprig);
  const [promotedThread, setPromotedThread] = useState<PromotedSelectionThread | null>(null);

  // A promotion ends when the selection moves, so selecting the same range
  // again later shows the selection toolbar instead of replaying the thread.
  if (promotedThread && !equalShallowObject(promotedThread.selection, selectionRange)) {
    setPromotedThread(null);
  }

  const selectionLeaf = useSprig(selectionLeafSprig, promotedThread);

  const promoteLeafToThread = useEffectEvent((threadIndex: number) => {
    const thread = store.editor.getState().documentIndex.document.comments[threadIndex];

    if (selectionLeaf?.kind !== "annotation" || !thread) {
      return;
    }

    setPromotedThread({ selection: selectionLeaf.selection, threadId: thread.id });
  });

  /* Handle drag */

  const stationarySelectionPointRef = useRef<EditorSelectionPoint | null>(null);
  const dragPointerIdRef = useRef<number | null>(null);

  const clearDrag = useEffectEvent((event: PointerEvent<HTMLDivElement>) => {
    if (
      dragPointerIdRef.current === event.pointerId &&
      event.currentTarget.hasPointerCapture(event.pointerId)
    ) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    stationarySelectionPointRef.current = null;
    dragPointerIdRef.current = null;
  });

  // Pointer capture routes a drag's events to the handle that started it, and
  // the pointer-id check ignores any other pointer.
  const updateSelectionFromHandle = useEffectEvent((event: PointerEvent<HTMLDivElement>) => {
    const stationarySelectionPoint = stationarySelectionPointRef.current;
    if (!stationarySelectionPoint || dragPointerIdRef.current !== event.pointerId) {
      return;
    }

    const point = resolvePoint(event);
    const layout = store.layout.peekRendered();
    if (!point || !layout) {
      return;
    }

    const transition = dragSelectionHandle(layout, point, stationarySelectionPoint);

    if (!transition) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    onActivity();
    autoScrollDuringDrag(event);
  });

  const createHandleProps = (kind: SelectionHandleKind): ResizeHandleProps => ({
    onPointerCancel: clearDrag,
    onPointerDown: (event) => {
      const stationarySelectionPoint = resolveStationarySelectionPoint(normalizedSelection, kind);
      const draggedSelectionPoint =
        kind === "start" ? normalizedSelection.start : normalizedSelection.end;

      if (!selectionHandles) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      dragPointerIdRef.current = event.pointerId;
      stationarySelectionPointRef.current = stationarySelectionPoint;
      event.currentTarget.setPointerCapture(event.pointerId);
      onActivity();
      // Refocus the input bridge so the iOS keyboard stays visible while
      // the user drags the handle — without this, focus drifts to the
      // handle's host element and the keyboard dismisses mid-gesture.
      focusInput();
      setEditorSelection({
        anchor: stationarySelectionPoint,
        focus: draggedSelectionPoint,
      });
    },
    onPointerMove: updateSelectionFromHandle,
    onPointerUp: (event) => {
      updateSelectionFromHandle(event);
      clearDrag(event);
    },
  });

  /* Public API */

  const handle: ResizeHandle | null = selectionHandles
    ? {
        start: { ...selectionHandles.start, props: createHandleProps("start") },
        end: { ...selectionHandles.end, props: createHandleProps("end") },
      }
    : null;

  return {
    handle,
    leaf: showLeaf ? selectionLeaf : null,
    promoteLeafToThread,
  };
}

function resolveStationarySelectionPoint(
  selection: NormalizedEditorSelection,
  handleKind: SelectionHandleKind,
) {
  return handleKind === "start" ? selection.end : selection.start;
}
