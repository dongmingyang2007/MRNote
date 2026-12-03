"use client";

import { useEffect, useRef, useState } from "react";

import { EmbeddedConversation } from "@/components/console/editor/ai-panel/EmbeddedConversation";

import { SCENE_HEIGHT, SCENE_WIDTH, StarterScene, type StarterSceneId } from "@/components/console/ai/StarterCards";
import { ConceptArtwork } from "@/components/notebook/art/ConceptArtwork";
import { ALL_TEMPLATES, type T } from "./agentForm";
import styles from "./AgentNewHome.module.css";

import "@/styles/ai-composer.css";
import "@/styles/ai-panel-docked.css";

const NO_TURNS: readonly never[] = [];

// each template's own small looping scene, drawn and paced as the home's New tiles (StarterScene)
const TEMPLATE_SCENES: Record<(typeof ALL_TEMPLATES)[number], StarterSceneId> = {
  qa: "agentQa", assign: "agentAssign", status: "agentStatus", feedback: "agentFeedback",
  kb: "agentKb", brief: "agentBrief", meeting: "agentMeeting",
  standup: "agentStandup", comments: "agentComments", overdue: "agentOverdue", dashboard: "agentDashboard",
  translate: "agentTranslate", review: "agentReview", quality: "agentQuality", followup: "agentFollowup",
};

export function AgentNewHome({ t, onDescribe, onTemplate, onManual, notice }: {
  t: T;
  onDescribe(request: string): void;
  onTemplate(id: string): void;
  onManual(): void;
  /** Above the templates: a question about the draft held (replace it with a template?). */
  notice?: React.ReactNode;
}) {
  return (
    <div className={styles.home} data-testid="agent-new-home">
      <div className={styles.column}>
        <header className={styles.head}>
          <ConceptArtwork kind="agent" className={styles.headArt} />
          <div>
            <h2 className={styles.question}>{t("mrnoteWorkspace.agents.homeQuestion")}</h2>
            <p className={styles.lead}>{t("mrnoteWorkspace.agents.newLead")}</p>
          </div>
        </header>
        {/* the AI chat's own composer (AIPanelComposer through EmbeddedConversation), alone: the request goes to
            the setup assistant beside the settings */}
        <EmbeddedConversation messages={NO_TURNS} transcript={false} className={styles.composer} testId="agent-new-composer"
          placeholder={t("mrnoteWorkspace.agents.draftPlaceholder")} onSend={(request) => onDescribe(request)} />

        {notice}

        <section className={styles.section}>
          <h3 className={styles.sectionHead}>{t("mrnoteWorkspace.agents.fromTemplate")}</h3>
          <div className={styles.grid} data-testid="agent-templates">
            {ALL_TEMPLATES.map((id, index) => (
              <button key={id} type="button" className={styles.template} style={{ animationDelay: `${index * 24}ms` }} onClick={() => onTemplate(id)} data-testid={`agent-template-${id}`}>
                <TemplateScene id={TEMPLATE_SCENES[id]} />
                <b>{t(`mrnoteWorkspace.agents.template.${id}.name`)}</b>
                <span>{t(`mrnoteWorkspace.agents.template.${id}.description`)}</span>
              </button>
            ))}
            <button type="button" className={`${styles.template} ${styles.blank}`} style={{ animationDelay: `${ALL_TEMPLATES.length * 24}ms` }} onClick={onManual} data-testid="agent-manual">
              <ConceptArtwork kind="blank" className={styles.art} />
              <b>{t("mrnoteWorkspace.agents.manual")}</b>
              <span>{t("mrnoteWorkspace.agents.blankHint")}</span>
            </button>
          </div>
        </section>

      </div>
    </div>
  );
}

function TemplateScene({ id }: { id: StarterSceneId }) {
  const box = useRef<HTMLSpanElement | null>(null);
  const [scale, setScale] = useState(1.6);
  useEffect(() => {
    const node = box.current;
    if (!node) return undefined;
    const fit = () => {
      const width = node.clientWidth;
      if (width > 0) setScale(Math.min(width / SCENE_WIDTH, (width * 0.5) / SCENE_HEIGHT));
    };
    fit();
    if (typeof ResizeObserver === "undefined") return undefined;
    const watch = new ResizeObserver(fit);
    watch.observe(node);
    return () => watch.disconnect();
  }, []);
  return <span ref={box} className={styles.scene}><StarterScene id={id} scale={scale} play="visible" /></span>;
}
