
import { apiPost } from "@/lib/api";
import { MRNOTE_WORKSPACE_ENABLED } from "@/lib/feature-flags";
import type { WindowRoomRequest } from "@/lib/vibe-window/capability-bridge";
import { windowLocatorBody, type WindowInstanceLocator } from "@/lib/mrnote-workspace/vibe/window-storage";
import type { WindowDataChange } from "@/lib/collaboration-windows/content-realtime-client";

export const ROOM_POLL_MS = 1000;

interface RoomAnswer {
  readonly seq: number;
  readonly messages: readonly unknown[];
  readonly members: readonly unknown[];
}

export function createWindowRoom(
  pageId: string,
  getIframe: () => HTMLIFrameElement | null,
  // a message the others will see: asks the person first when the window read their accounts (window-share.tsx)
  sharePost: <T>(url: string, body: Record<string, unknown>) => Promise<T> = apiPost,

  instance?: WindowInstanceLocator | null,
): {
  readonly windowRoom?: (request: WindowRoomRequest) => Promise<unknown>;

  readonly wake?: () => void;
  readonly dispose: () => void;
} {
  if (!MRNOTE_WORKSPACE_ENABLED || !pageId || pageId.startsWith("preview:") || !instance) return { dispose: () => undefined };
  const instanceBody = windowLocatorBody(instance);
  const url = `/api/v1/mrnote-workspace/vibe-windows/${encodeURIComponent(pageId)}/room`;
  let joined = false;
  let since: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let polling = false;
  const hand = (answer: RoomAnswer) => {
    const frame = getIframe()?.contentWindow;
    if (frame && (answer.messages.length || answer.members)) frame.postMessage({ type: "mrai_room_event", messages: answer.messages, members: answer.members }, "*");
  };
  const poll = async () => {
    timer = null;
    if (!joined || polling) return;
    if (typeof document === "undefined" || document.visibilityState === "visible") {
      polling = true;
      try {
        const answer = await apiPost<RoomAnswer>(url, since === null ? { op: "poll", window: instanceBody } : { op: "poll", since, window: instanceBody });
        since = answer.seq;
        if (joined) hand(answer);
      } catch {
        /* a missed poll: the next one asks from the same place */
      } finally {
        polling = false;
      }
    }
    if (joined) timer = setTimeout(() => void poll(), ROOM_POLL_MS);
  };
  const stop = () => {
    joined = false;
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const windowRoom = async (request: WindowRoomRequest): Promise<unknown> => {
    if (request.op === "send") return sharePost(url, { op: "send", data: request.data, window: instanceBody });
    if (request.op === "leave") {
      const was = joined;
      stop();
      return was ? apiPost(url, { op: "leave", window: instanceBody }) : { ok: true };
    }
    if (!joined) {
      joined = true;
      since = null;
      const answer = await apiPost<RoomAnswer>(url, { op: "poll", window: instanceBody });
      since = answer.seq;
      timer = setTimeout(() => void poll(), ROOM_POLL_MS);
      return { members: answer.members, seq: answer.seq };
    }
    return { ok: true };
  };
  return {
    windowRoom,
    wake: () => {
      if (!joined || polling) return;
      if (timer) clearTimeout(timer);
      void poll();
    },
    dispose: () => {
      if (joined) void apiPost(url, { op: "leave", window: instanceBody }).catch(() => undefined);
      stop();
    },
  };
}

export function relayWindowData(
  change: WindowDataChange,
  getIframe: () => HTMLIFrameElement | null,
  room: { readonly wake?: () => void },
): void {
  if (!MRNOTE_WORKSPACE_ENABLED) return;
  if ("resync" in change || change.kind === "room") room.wake?.();
  if (!("resync" in change) && change.kind === "room") return;
  getIframe()?.contentWindow?.postMessage({ type: "mrai_data_event", ...change }, "*");
}
