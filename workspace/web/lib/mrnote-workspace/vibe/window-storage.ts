
import { apiPost } from "@/lib/api";
import { MRNOTE_WORKSPACE_ENABLED } from "@/lib/feature-flags";
import type { WindowDbRequest, WindowStorageRequest } from "@/lib/vibe-window/capability-bridge";

/** `post` asks the person before a window that read their accounts shares what it writes (window-share.tsx). */
export function vibeWindowStorage(
  pageId: string,
  post: <T>(url: string, body: Record<string, unknown>) => Promise<T> = apiPost,
  instance?: WindowInstanceLocator | null,
): ((request: WindowStorageRequest) => Promise<unknown>) | undefined {
  if (!MRNOTE_WORKSPACE_ENABLED || !pageId || pageId.startsWith("preview:") || !instance) return undefined;
  return (request) => post(`/api/v1/mrnote-workspace/vibe-windows/${encodeURIComponent(pageId)}/storage`, { ...request, window: windowLocatorBody(instance) });
}

export interface WindowInstanceLocator {
  readonly descriptorId: string;
  readonly instanceId: string;
  readonly authorityEpoch: number;
}

export function windowLocatorBody(instance: WindowInstanceLocator): Record<string, unknown> {
  return { descriptor_id: instance.descriptorId, instance_id: instance.instanceId, authority_epoch: instance.authorityEpoch };
}

export function vibeWindowDb(
  pageId: string,
  post: <T>(url: string, body: Record<string, unknown>) => Promise<T> = apiPost,
  instance?: WindowInstanceLocator | null,
): ((request: WindowDbRequest) => Promise<unknown>) | undefined {
  if (!MRNOTE_WORKSPACE_ENABLED || !pageId || pageId.startsWith("preview:") || !instance) return undefined;
  return (request) => post(`/api/v1/mrnote-workspace/vibe-windows/${encodeURIComponent(pageId)}/db`, { ...request, window: windowLocatorBody(instance) });
}
