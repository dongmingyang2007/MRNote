

import { apiPost } from "@/lib/api";
import { openAppPageHref } from "@/lib/answer-citation-links";
import { localizedAppHref } from "@/lib/chat-memory";
import { dispatchNotebookPagesChanged } from "@/lib/notebook-events";
import { MEETINGS_AS_PAGES, meetingLabels, meetingPagesApi } from "@/lib/mrnote-workspace/meetings/pages";

import { emptyMeetingNotes } from "./meetingBlockJson";

type Translate = (key: string, values?: Record<string, string | number>) => string;

export async function newMeetingNotesPage(notebookId: string, title: string, words?: { t: Translate; locale: string }): Promise<string> {
  const page = MEETINGS_AS_PAGES
    ? await meetingPagesApi.create({ notebook_id: notebookId, title: "", labels: words ? meetingLabels(words.t, words.locale) : undefined }).then((made) => ({ id: made.page_id }))
    : await apiPost<{ id: string }>(`/api/v1/notebooks/${encodeURIComponent(notebookId)}/pages`, {
      title,
      page_type: "document",
      content_json: { type: "doc", content: [emptyMeetingNotes()] },
    });
  dispatchNotebookPagesChanged(notebookId);

  // asked for, until the person presses it; the calendar's "Join and transcribe" still starts at once)
  const href = localizedAppHref(`/app/notebooks/${encodeURIComponent(notebookId)}?openPage=${encodeURIComponent(page.id)}`);
  if (!openAppPageHref(href)) window.location.assign(href);
  return page.id;
}
