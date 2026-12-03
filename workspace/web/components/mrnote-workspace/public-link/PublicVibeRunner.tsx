"use client";

import { useMemo } from "react";

import { VibeWidgetSurface } from "@/components/notebook/windows/VibeWindow";
import { usePublicVibeState } from "@/hooks/usePublicVibeState";
import { createPublicVibeHost } from "@/lib/mrnote-workspace/vibe/public-host";
import type { VibeLanguage } from "@/lib/vibe-window/vibe-language";

export interface PublicVibeContext {
  readonly language: VibeLanguage;
  readonly source_code: string;
  readonly source_sha256: string;
  readonly frame_origin?: string;
}

const NO_HEALTH = () => undefined;
const NO_PHASE = () => undefined;

export default function PublicVibeRunner({ code, token, title, vibe }: {
  readonly code: string;
  readonly token: string;
  readonly title: string;
  readonly vibe: PublicVibeContext;
}) {
  const sharedCollab = usePublicVibeState(token);
  const publicHost = useMemo(() => createPublicVibeHost(token), [token]);
  const widget = useMemo(() => ({ language: vibe.language, source: vibe.source_code }), [vibe.language, vibe.source_code]);
  // "preview:" keeps the canvas's own window hosts (files, devices, connectors, the room, leaving) out of it
  const artifactId = `preview:public-${code}`;
  return (
    <div style={{ height: "100%", width: "100%" }} data-testid="public-link-window">
      <VibeWidgetSurface
        publicHost={publicHost}
        widget={widget}
        title={title}
        artifactVersionId={artifactId}
        packetId={null}
        capabilities={[]}
        sharedInstanceId={artifactId}
        instanceScope={null}
        sourceHash={vibe.source_sha256}
        localPreview={false}
        sharedCollab={sharedCollab}
        canPublishShared={false}
        onHealth={NO_HEALTH}
        onActionPhase={NO_PHASE}
        frameOrigin={vibe.frame_origin}
      />
    </div>
  );
}
