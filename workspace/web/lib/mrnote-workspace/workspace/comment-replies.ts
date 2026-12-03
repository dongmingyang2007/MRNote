/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { apiPost, isApiRequestError } from "@/lib/api";

/** Ask again after these waits while the server does not find the comment yet (the editor's save on its way). */
export const COMMENT_NOTICE_RETRIES_MS = [3_000, 10_000, 30_000, 90_000] as const;

/** POST a comment notice, asking again on 404 (not saved yet) at the waits above; anything else ends it. */
export function postCommentNotice(path: string, body: Record<string, unknown>, attempt = 0): Promise<void> {
  return apiPost(path, body).then(
    () => undefined,
    (error: unknown) => {
      if (!isApiRequestError(error) || error.status !== 404 || attempt >= COMMENT_NOTICE_RETRIES_MS.length) return undefined;
      return new Promise<void>((resolve) => {
        setTimeout(() => resolve(postCommentNotice(path, body, attempt + 1)), COMMENT_NOTICE_RETRIES_MS[attempt]);
      });
    },
  );
}

export interface ThreadReply {
  readonly pageId: string;
  readonly threadRef: string;
  /** The reply's own id when the editor has one (else the server takes the caller's last in the thread). */
  readonly messageRef?: string | null;
  /** The thread's comments' authors (user ids): whether to ask at all (a thread of one tells nobody); the server takes
   * the people from the saved thread. */
  readonly participantIds: ReadonlyArray<string | null | undefined>;
  readonly excerpt: string;
}

export function tellThreadOfReply(reply: ThreadReply): Promise<void> {
  const participant_ids = [...new Set(reply.participantIds.filter((id): id is string => Boolean(id)))];
  if (!reply.pageId || !reply.threadRef || participant_ids.length === 0) return Promise.resolve();
  return postCommentNotice("/api/v1/mrnote-workspace/inbox/comment-replies", {
    page_id: reply.pageId, thread_ref: reply.threadRef, message_ref: reply.messageRef ?? null,
  });
}



export function tellThreadOfReplyInLab(reply: Omit<ThreadReply, "pageId"> & { readonly pageId: string | null | undefined }): void {
  if (process.env.NEXT_PUBLIC_MRNOTE_WORKSPACE !== "1" || !reply.pageId) return;
  void tellThreadOfReply({ ...reply, pageId: reply.pageId });
}
