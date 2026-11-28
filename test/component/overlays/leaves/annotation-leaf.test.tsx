import { describe, expect, test } from "bun:test";
import { Sparkles } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import { createCommentThread, markCommentThreadAsResolved, type CommentThread } from "@/document";
import type { EditorPresence } from "@/editor";
import { AnnotationLeaf } from "@/component/overlays/leaves/AnnotationLeaf";
import { createStore, DocumintStoreProvider } from "@/component/store";
import { parseDocument } from "@/markdown";

const noop = () => {};

describe("AnnotationLeaf", () => {
  test("keeps read-only review chrome and host actions while disabling formatting", () => {
    const store = createStore(parseDocument("alpha\n"));
    const html = renderToStaticMarkup(
      <DocumintStoreProvider store={store}>
        <AnnotationLeaf
          actions={[{ icon: Sparkles, label: "Rewrite", onClick: noop }]}
          canMutateComments={true}
          formatting={{ marks: [], supported: true }}
          mode="create"
          onCreateThread={noop}
          readOnly={true}
        />
      </DocumintStoreProvider>,
    );

    expect(isButtonDisabled(html, "Add comment")).toBe(false);
    expect(isButtonDisabled(html, "Clipboard")).toBe(false);
    expect(isButtonDisabled(html, "Bold")).toBe(true);
    expect(isButtonDisabled(html, "Italic")).toBe(true);
    expect(isButtonDisabled(html, "More formatting")).toBe(true);
    expect(html).toContain('aria-label="Rewrite"');
  });

  test("pulses comment presence for unresolved threads", () => {
    const html = renderCommentPresence(false);

    expect(presenceDotClasses(html)).toContain("is-pulsing");
    expect(html).toContain("User is working on this");
  });

  test("keeps resolved thread presence visible without pulsing", () => {
    const html = renderCommentPresence(true);

    const classes = presenceDotClasses(html);

    expect(classes).toContain("comment-presence-dot");
    expect(classes).not.toContain("is-pulsing");
    expect(html).toContain("User is working on this");
  });
});

function presenceDotClasses(html: string) {
  return html.match(/class="([^"]*\bcomment-presence-dot\b[^"]*)"/)?.[1].split(" ") ?? [];
}

function renderCommentPresence(resolved: boolean) {
  const thread = createThread(resolved);
  const store = createStore(parseDocument("alpha\n"));

  return renderToStaticMarkup(
    <DocumintStoreProvider store={store}>
      <AnnotationLeaf
        canMutateComments={false}
        link={null}
        mode="thread"
        onDeleteComment={noop}
        onDeleteThread={noop}
        onEditComment={noop}
        onReply={noop}
        onToggleResolved={noop}
        presence={createPresence(thread)}
        readOnly={true}
        thread={thread}
      />
    </DocumintStoreProvider>,
  );
}

function isButtonDisabled(html: string, label: string) {
  const button = html.match(new RegExp(`<button(?=[^>]*aria-label="${label}")[^>]*>`))?.[0];

  if (!button) {
    throw new Error(`Expected button labelled "${label}"`);
  }

  return button.includes("disabled=");
}

function createThread(resolved: boolean): CommentThread {
  const thread = createCommentThread({
    anchor: { prefix: "alpha" },
    body: "Review this",
    createdAt: "2026-01-01T00:00:00.000Z",
    quote: "alpha",
  });

  return resolved ? markCommentThreadAsResolved(thread, true, "2026-01-01T00:01:00.000Z") : thread;
}

function createPresence(thread: CommentThread): EditorPresence {
  return {
    color: "#f97316",
    commentThreadIndex: 0,
    cursor: { threadId: thread.id },
    cursorPoint: null,
    id: "user",
    isOnUnresolvedCommentThread: true,
    username: "User",
    viewport: null,
  };
}
