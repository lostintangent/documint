import {
  documentNodeAnchorKey,
  documentNodeAnchorLocationKey,
  resolveDocumentNodeAnchors,
  type DocumentChange,
  type DocumentNodeAnchorResolution,
} from "@/document";
import {
  selectionIntersectsBlockPath,
  selectionIntersectsPath,
  type EditorState,
} from "@/editor/state";

export type UnacknowledgedDocumentChange = DocumentChange & {
  // Stable lifecycle identity for animation and merge bookkeeping.
  changeKey: string;
};

export type UnacknowledgedDocumentChangeMerge = {
  changes: readonly UnacknowledgedDocumentChange[];
  newChanges: readonly UnacknowledgedDocumentChange[];
};

export function acknowledgeUnacknowledgedDocumentChanges(
  current: readonly UnacknowledgedDocumentChange[],
  state: EditorState,
  options: { retarget?: boolean } = {},
): readonly UnacknowledgedDocumentChange[] {
  if (current.length === 0) {
    return current;
  }

  const anchorMatches = resolveChangeAnchorMatches(state, current);
  const changes: UnacknowledgedDocumentChange[] = [];
  let didChange = false;

  for (const [index, change] of current.entries()) {
    const visible = resolveVisibleDocumentChange(
      change,
      state,
      anchorMatches[index] ?? { status: "absent" },
      { changeKey: change.changeKey, retarget: options.retarget ?? false },
    );

    // An unmoved change keeps its identity so an unchanged list keeps its own.
    if (visible?.anchor.path === change.anchor.path) {
      changes.push(change);
    } else {
      didChange = true;
      if (visible) {
        changes.push(visible);
      }
    }
  }

  return didChange ? changes : current;
}

export function mergeUnacknowledgedDocumentChanges(
  current: readonly UnacknowledgedDocumentChange[],
  changes: readonly DocumentChange[],
  state: EditorState,
): UnacknowledgedDocumentChangeMerge {
  const byKey = new Map<string, UnacknowledgedDocumentChange>();
  const consumedIncoming = new Set<number>();
  const resolvedIncoming = resolveVisibleDocumentChanges(changes, state, { retarget: false });
  const resolvedCurrent = resolveVisibleDocumentChanges(current, state, {
    changeKeys: current.map((change) => change.changeKey),
    retarget: true,
  });
  const newChanges: UnacknowledgedDocumentChange[] = [];

  for (const [index, active] of current.entries()) {
    const retargeted = resolvedCurrent[index] ?? null;
    if (retargeted) {
      consumeIncomingForExistingTarget(retargeted, resolvedIncoming, consumedIncoming);
      byKey.set(documentNodeAnchorLocationKey(retargeted.anchor), retargeted);
      continue;
    }

    const refreshed = refreshExistingDocumentChange(active, resolvedIncoming, consumedIncoming);
    if (refreshed) {
      byKey.set(documentNodeAnchorLocationKey(refreshed.anchor), refreshed);
    }
  }

  for (const [index, unacknowledgedChange] of resolvedIncoming.entries()) {
    if (consumedIncoming.has(index)) {
      continue;
    }

    if (unacknowledgedChange) {
      byKey.set(documentNodeAnchorLocationKey(unacknowledgedChange.anchor), unacknowledgedChange);
      newChanges.push(unacknowledgedChange);
    }
  }

  return {
    changes: [...byKey.values()],
    newChanges,
  };
}

function resolveVisibleDocumentChanges(
  changes: readonly DocumentChange[],
  state: EditorState,
  options: {
    readonly changeKeys?: readonly string[];
    readonly retarget: boolean;
  },
): readonly (UnacknowledgedDocumentChange | null)[] {
  const anchorMatches = resolveChangeAnchorMatches(state, changes);

  return changes.map((change, index) =>
    resolveVisibleDocumentChange(change, state, anchorMatches[index] ?? { status: "absent" }, {
      changeKey: options.changeKeys?.[index] ?? documentNodeAnchorKey(change.anchor),
      retarget: options.retarget,
    }),
  );
}

function resolveVisibleDocumentChange(
  change: DocumentChange,
  state: EditorState,
  anchorMatch: DocumentNodeAnchorResolution,
  options: {
    readonly changeKey: string;
    readonly retarget: boolean;
  },
): UnacknowledgedDocumentChange | null {
  const resolvedChange = resolveDocumentChange(change, anchorMatch, options.retarget);
  if (!resolvedChange || isSelectionOnDocumentChange(state, resolvedChange)) {
    return null;
  }

  return {
    ...resolvedChange,
    changeKey: options.changeKey,
  };
}

function consumeIncomingForExistingTarget(
  active: UnacknowledgedDocumentChange,
  incoming: readonly (UnacknowledgedDocumentChange | null)[],
  consumedIncoming: Set<number>,
) {
  for (const [index, candidate] of incoming.entries()) {
    if (
      !candidate ||
      consumedIncoming.has(index) ||
      documentNodeAnchorLocationKey(active.anchor) !==
        documentNodeAnchorLocationKey(candidate.anchor)
    ) {
      continue;
    }

    consumedIncoming.add(index);
    return;
  }
}

function refreshExistingDocumentChange(
  active: UnacknowledgedDocumentChange,
  incoming: readonly (UnacknowledgedDocumentChange | null)[],
  consumedIncoming: Set<number>,
): UnacknowledgedDocumentChange | null {
  if (active.kind === "deleted") {
    return null;
  }

  for (const [index, candidate] of incoming.entries()) {
    if (
      !candidate ||
      consumedIncoming.has(index) ||
      candidate.kind !== "modified" ||
      documentNodeAnchorKey(active.anchor) !== documentNodeAnchorKey(candidate.previousAnchor)
    ) {
      continue;
    }

    consumedIncoming.add(index);
    return active.kind === "added"
      ? {
          anchor: candidate.anchor,
          changeKey: active.changeKey,
          kind: "added",
        }
      : {
          anchor: candidate.anchor,
          changeKey: active.changeKey,
          kind: "modified",
          previousAnchor: active.previousAnchor,
        };
  }

  return null;
}

function resolveChangeAnchorMatches(
  state: EditorState,
  changes: readonly DocumentChange[],
): readonly DocumentNodeAnchorResolution[] {
  const matches = resolveDocumentNodeAnchors(
    state.documentIndex.document,
    changes.map((change) => change.anchor),
  );

  return changes.map(
    (change) => matches.get(documentNodeAnchorKey(change.anchor)) ?? { status: "absent" },
  );
}

function resolveDocumentChange(
  change: DocumentChange,
  anchorMatch: DocumentNodeAnchorResolution,
  retarget: boolean,
): DocumentChange | null {
  if (
    anchorMatch.status !== "matched" ||
    anchorMatch.anchor.kind !== change.anchor.kind ||
    (!retarget && anchorMatch.path !== change.anchor.path)
  ) {
    return null;
  }

  return retarget ? { ...change, anchor: anchorMatch.anchor } : change;
}

function isSelectionOnDocumentChange(state: EditorState, change: DocumentChange) {
  return change.anchor.kind === "block"
    ? selectionIntersectsBlockPath(state, change.anchor.path)
    : selectionIntersectsPath(state, change.anchor.path);
}
