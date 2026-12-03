
import { apiFetchRaw, createApiResponseError } from "@/lib/api";
import type { WindowAiRequest, WindowDbRequest, WindowStorageRequest } from "@/lib/vibe-window/capability-bridge";

export interface PublicVibeHost {
  readonly storage: (request: WindowStorageRequest) => Promise<unknown>;
  readonly db: (request: WindowDbRequest) => Promise<unknown>;
  readonly ai: (request: WindowAiRequest) => Promise<unknown>;
}

/** A write a visitor's window asked for: refused here as the server would, never sent. */
export class PublicWindowRefusal extends Error {
  constructor(readonly code: "read_only" | "unavailable" | "visitor_ai_daily_limit") {
    super(code);
    this.name = "PublicWindowRefusal";
  }
}

async function publicCall(path: string, body: Record<string, unknown>): Promise<unknown> {
  const response = await apiFetchRaw(
    path,
    { method: "POST", body: JSON.stringify(body), cache: "no-store", credentials: "omit" },
    { requireCsrf: false, contentType: "application/json", suppressUnauthorizedHandling: true },
  );
  if (!response.ok) {
    const answer = await response.json().catch(() => null);
    const code = (answer as { error?: { code?: string } } | null)?.error?.code;
    if (code === "read_only" || code === "visitor_ai_daily_limit") throw new PublicWindowRefusal(code);
    if (response.status === 404) throw new PublicWindowRefusal("unavailable");
    throw createApiResponseError(response, answer);
  }
  return response.json();
}

type Request = Record<string, unknown>;

/** The visitor's own data: in this page's memory only. */
function personalStore() {
  const values = new Map<string, unknown>();
  return (request: Request): unknown => {
    const key = typeof request.key === "string" ? request.key : "";
    switch (request.op) {
      case "get":
        return { value: values.has(key) ? values.get(key) : null, exists: values.has(key), version: null };
      case "set":
        values.set(key, request.value);
        return { version: null };
      case "delete":
        return { deleted: values.delete(key) };
      case "list":
        return { keys: [...values.keys()].sort() };
      default:
        throw new PublicWindowRefusal("read_only");
    }
  };
}

export function createPublicVibeHost(token: string): PublicVibeHost {
  const personal = personalStore();
  return {
    storage: async (request) => {
      const body = request as unknown as Request;
      if ((body.scope ?? "personal") !== "shared") return personal(body);
      return publicCall("/api/v1/public-links/window-storage", { token, request: body });
    },
    db: async (request) => publicCall("/api/v1/public-links/window-db", { token, request: request as unknown as Request }),
    ai: async (request) => publicCall("/api/v1/public-links/window-ai", { token, request: request as unknown as Request }),
  };
}
