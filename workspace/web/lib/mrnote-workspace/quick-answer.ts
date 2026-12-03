
import { apiPost } from "@/lib/api";
import { durableAIStream } from "@/lib/durable-ai-stream";
import { workspaceRequestInit } from "@/components/console/editor/ai-panel/stream-helpers";
import { titleFromMessage } from "@/components/console/editor/ai-panel/chat-message";

export interface QuickAnswerRequest {
  query: string;
  notebookId?: string;
  workspaceId?: string;
  signal?: AbortSignal;
}

/** What the turn has said so far: `conversation` first (its id), then the panel's own stream events. */
export type QuickAnswerEvent =
  | { kind: "conversation"; id: string }
  | { kind: "event"; event: string; data: Record<string, unknown> };

export async function* askQuickAnswer({ query, notebookId, workspaceId, signal }: QuickAnswerRequest): AsyncGenerator<QuickAnswerEvent> {
  const content = query.trim();
  if (!content) return;
  const created = await apiPost<{ id: string }>(
    "/api/v1/chat/conversations",
    notebookId
      ? { notebook_id: notebookId, title: titleFromMessage(content) }
      : { scope_type: "workspace", title: titleFromMessage(content) },
    workspaceRequestInit(workspaceId, { signal }),
  );
  if (!created?.id) throw new Error("quick answer: the conversation was not created");
  yield { kind: "conversation", id: created.id };
  const stream = notebookId
    ? durableAIStream("notebook-ai", created.id, { notebook_id: notebookId, conversation_id: created.id, content }, signal, { workspaceId })
    : durableAIStream("boss-ai", created.id, { content }, signal, { workspaceId });
  for await (const item of stream) yield { kind: "event", event: item.event, data: item.data };
}
