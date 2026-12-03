"use client";











/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useTranslations } from "next-intl";

import { PageTypeArtwork } from "@/components/notebook/PageTypeArtwork";
import { useWindowManagerActions } from "@/components/notebook/WindowManager";
import { FileText, Search, Sparkles, Table2 } from "@/components/office-ribbon/icons/houseIcons";
import { useRouter } from "@/i18n/navigation";
import { apiGet, apiPost } from "@/lib/api";
import { searchGlobal, type GlobalSearchHit } from "@/lib/notebook-sdk";
import { askAiQuestion } from "@/lib/mrnote-workspace/workspace/events";
import { QuickAnswerHost, useQuickAnswer } from "@/lib/mrnote-workspace/workspace/quick-answer-slot";
import { parseObjectAddress } from "@/lib/workspace-objects/address";
import { fuzzyRank } from "@/lib/workspace-objects/fuzzy";
import { revealObjectByLocate } from "@/lib/workspace-objects/references";

import styles from "./WorkspaceSidebarLate.module.css";
import own from "./QuickFind.module.css";
import { Select } from "@/components/ui/FieldControls";

export interface QuickFindPage {
  readonly id: string;
  readonly title: string;
  readonly page_type: string;
  readonly page_variant?: string | null;
  readonly last_edited_at?: string;
  readonly updated_at?: string;
}

interface RecordHit {
  readonly address: string;
  readonly title: string;
  readonly database_title: string;
  readonly notebook_title: string;
  readonly notebook_id: string;
}

interface PageMeta {
  readonly created_by: string | null;
  readonly created_by_name: string;
  readonly updated_at: string | null;
  readonly created_at?: string | null;
   
  readonly verified?: boolean;
}

type QuickRow =
  | { readonly key: string; readonly kind: "page"; readonly page: QuickFindPage }
  | { readonly key: string; readonly kind: "hit"; readonly hit: GlobalSearchHit; readonly title: string }
  | { readonly key: string; readonly kind: "record"; readonly record: RecordHit }
  | { readonly key: string; readonly kind: "file"; readonly hit: GlobalSearchHit }
  | { readonly key: string; readonly kind: "ask"; readonly question: string };

export type EditedWithin = "any" | "week" | "month" | "year";
 
export type QuickSort = "best" | "edited_new" | "edited_old" | "created_new" | "created_old";
export const QUICK_SORTS: readonly QuickSort[] = ["best", "edited_new", "edited_old", "created_new", "created_old"];
const EDITED_DAYS: Record<EditedWithin, number> = { any: 0, week: 7, month: 30, year: 365 };

/** Whether a page passes the Created by / Edited filters (a page whose maker or date is unknown passes no filter set). */
export function passesFilters(meta: PageMeta | undefined, creator: string, edited: EditedWithin, now = Date.now()): boolean {
  if (creator === "anyone" && edited === "any") return true;
  if (!meta) return false;
  if (creator !== "anyone" && meta.created_by !== creator) return false;
  if (edited !== "any") {
    const at = Date.parse(meta.updated_at ?? "");
    if (!Number.isFinite(at) || now - at > EDITED_DAYS[edited] * 86_400_000) return false;
  }
  return true;
}

const QUESTION_END = /[?？吗呢么]$/u;
const QUESTION_ZH = /(怎么|怎样|如何|为什么|为何|什么|哪些|哪个|哪里|哪儿|多少|几个|几天|是否|能否|能不能|可不可以|有没有|是不是)/u;
// an ask in the imperative ("帮我总结本周进展"), not a title that starts with the verb ("竞品对比", "总结报告")
const ASK_ZH = /^(帮我|帮忙|请你|请帮|请|告诉我|给我|总结一下|列出|解释一下)./u;
const QUESTION_EN = /^(what|why|how|when|where|who|whom|whose|which|can|could|should|would|is|are|was|were|do|does|did|will|has|have|summari[sz]e|list|compare|explain|tell|give|show me|find me)\b/i;

/** Whether ⌘K's text reads as a question for the AI rather than a name to find (asked on a pause only then). */
export function looksLikeQuestion(text: string): boolean {
  const value = text.trim();
  if (value.length < 4) return false;
  return QUESTION_END.test(value) || QUESTION_ZH.test(value) || (ASK_ZH.test(value) && value.length >= 6) || QUESTION_EN.test(value);
}

export function QuickFind({
  notebookId,
  initialQuery,
  pages,
  onOpenPage,
  onClose,
}: {
  readonly notebookId: string;
  readonly initialQuery: string;
  readonly pages: readonly QuickFindPage[];
  readonly onOpenPage: (page: QuickFindPage) => void;
  readonly onClose: () => void;
}) {
  const t = useTranslations("console-notebooks");
  const router = useRouter();
  const { openWindow } = useWindowManagerActions();
  const answerer = Boolean(useQuickAnswer());
  const [query, setQuery] = useState(initialQuery);
  const [hits, setHits] = useState<GlobalSearchHit[]>([]);
  const [files, setFiles] = useState<GlobalSearchHit[]>([]);
  const [records, setRecords] = useState<RecordHit[]>([]);
  const [meta, setMeta] = useState<Record<string, PageMeta>>({});
  const [me, setMe] = useState<string | null>(null);
  // the highlighted row, by its key: results that come in later arrive around it, never in its place
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  
  // sorts (best matches, last edited or created, newest or oldest first)
  const [kind, setKind] = useState<"all" | "document" | "spreadsheet" | "presentation" | "pdf" | "database">("all");
  const [hereOnly, setHereOnly] = useState(false);
  const [titleOnly, setTitleOnly] = useState(false);
  const [sort, setSort] = useState<QuickSort>("best");
  const [creator, setCreator] = useState<string>("anyone");
  const [edited, setEdited] = useState<EditedWithin>("any");
  const inputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => inputRef.current?.focus(), []);
  const trimmed = query.trim();
  const filtered = creator !== "anyone" || edited !== "any";
  // a sort by creation reads every page's date, as a filter does
  const metaForAll = filtered || sort === "created_new" || sort === "created_old";

  useEffect(() => {
    if (trimmed.length < 2) {
      setHits([]);
      setFiles([]);
      setRecords([]);
      return undefined;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      searchGlobal(trimmed, { scope: "pages,blocks,files", limit: 8, signal: controller.signal })
        .then((answer) => {
          setHits([...(answer.results.pages ?? []), ...(answer.results.blocks ?? [])]);
          setFiles((answer.results as { files?: GlobalSearchHit[] }).files ?? []);
        })
        .catch(() => undefined);
      const here = hereOnly ? `&notebook_id=${encodeURIComponent(notebookId)}` : "";
      apiGet<{ records?: RecordHit[] }>(`/api/v1/mrnote-workspace/search/records?q=${encodeURIComponent(trimmed)}${here}`, { signal: controller.signal })
        .then((answer) => setRecords(answer.records ?? []))
        .catch(() => undefined);
    }, 180);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [trimmed, hereOnly, notebookId]);

  // the AI's answer in the box: after a pause of 600 ms on what reads as a question (or Enter on "Ask AI"). A name
  // looked for ("客户反馈", "budget plan") is a search, not a question: asking the AI on it spent a charged turn on
  
  useEffect(() => {
    if (!answerer || !looksLikeQuestion(trimmed)) {
      setAsked(null);
      return undefined;
    }
    const timer = window.setTimeout(() => setAsked(trimmed), 600);
    return () => window.clearTimeout(timer);
  }, [answerer, trimmed]);

  // the makers and dates the Created by / Edited filters read, asked once a filter is set
  const hitIds = useMemo(() => hits.map((hit) => hit.page_id || hit.id || "").filter(Boolean), [hits]);
  // the local pages the box shows carry the same mark as the server's hits (a verified page in this 工作区 is a local row)
  const localIds = useMemo(() => {
    if (!trimmed) return [];
    return fuzzyRank(pages, trimmed, (page) => ({ label: page.title || "" })).slice(0, 8).map((page) => page.id);
  }, [pages, trimmed]);
  const candidateIds = useMemo(() => (metaForAll ? [...new Set([...pages.map((page) => page.id), ...hitIds])] : [...new Set([...localIds, ...hitIds])]).slice(0, 100), [metaForAll, hitIds, localIds, pages]);
  useEffect(() => {
    // the hits' makers, dates and verification always (their mark); every page's once a filter is set
    const missing = candidateIds.filter((id) => !(id in meta));
    if (missing.length === 0) return;
    void apiPost<{ pages?: Record<string, PageMeta> }>("/api/v1/mrnote-workspace/search/pages-meta", { page_ids: missing })
      .then((answer) => setMeta((known) => ({ ...known, ...Object.fromEntries(missing.map((id) => [id, answer.pages?.[id] ?? { created_by: null, created_by_name: "", updated_at: null }])) })))
      .catch(() => undefined);
  }, [candidateIds, filtered, meta]);
  useEffect(() => {
    if (creator === "anyone" || me) return;
    void apiGet<{ id?: string }>("/api/v1/auth/me").then((answer) => setMe(answer.id ?? null), () => undefined);
  }, [creator, me]);
  const creators = useMemo(() => {
    const named = new Map<string, string>();
    for (const item of Object.values(meta)) if (item.created_by) named.set(item.created_by, item.created_by_name);
    return [...named.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [meta]);
  const creatorId = creator === "me" ? me ?? "-" : creator;

  const rows = useMemo<QuickRow[]>(() => {
    const stamp = (page: QuickFindPage) => Date.parse(page.last_edited_at || page.updated_at || "") || 0;
    const editedOf = (id: string) => Date.parse(meta[id]?.updated_at ?? "") || 0;
    const createdOf = (id: string) => Date.parse(meta[id]?.created_at ?? "") || 0;
    // the chosen order, by a page's id (a page whose date is not known yet goes last)
    const order = (a: string, b: string, editedA = editedOf(a), editedB = editedOf(b)) =>
      sort === "edited_new" ? editedB - editedA
        : sort === "edited_old" ? (editedA || Infinity) - (editedB || Infinity)
          : sort === "created_new" ? createdOf(b) - createdOf(a)
            : sort === "created_old" ? (createdOf(a) || Infinity) - (createdOf(b) || Infinity)
              : 0;
    
    const needle = trimmed.toLocaleLowerCase();
    const inTitle = (title: string | null | undefined) => !titleOnly || String(title ?? "").toLocaleLowerCase().includes(needle);
    const ofKind = (pageType: string | null | undefined, variant?: string | null) =>
      kind === "all" || (kind === "database" ? variant === "database" : variant !== "database" && pageType === kind);
    const keep = (pageId: string) => passesFilters(meta[pageId], creatorId, edited);
    const candidates = pages.filter((page) => ofKind(page.page_type, page.page_variant) && keep(page.id));
    const ranked = trimmed ? fuzzyRank(candidates, trimmed, (page) => ({ label: page.title || "" })) : [...candidates].sort((a, b) => stamp(b) - stamp(a));
    const local = (sort === "best" ? ranked : [...ranked].sort((a, b) => order(a.id, b.id, stamp(a), stamp(b)))).slice(0, 8);
    const seen = new Set(local.map((page) => page.id));
    const remote = hits
      .filter((hit) => (!hereOnly || !hit.notebook_id || hit.notebook_id === notebookId) && ofKind(hit.page_type ?? "document") && inTitle(hit.title))
      .filter((hit) => {
        const id = hit.page_id || hit.id || "";
        if (!id || seen.has(id) || !keep(id)) return false;
        seen.add(id);
        return true;
      })
      .sort((a, b) => Number(Boolean(meta[b.page_id || b.id || ""]?.verified)) - Number(Boolean(meta[a.page_id || a.id || ""]?.verified))
        || order(a.page_id || a.id || "", b.page_id || b.id || ""))
      .slice(0, 8)
      .map<QuickRow>((hit) => ({ key: `hit:${hit.page_id || hit.id}`, kind: "hit", hit, title: String(hit.title || "") || t("common.untitled") }));
    const tableRows = kind === "all" || kind === "database" || kind === "spreadsheet"
      ? records.filter((record) => (!hereOnly || record.notebook_id === notebookId) && inTitle(record.title)).slice(0, 6).map<QuickRow>((record) => ({ key: `record:${record.address}`, kind: "record", record }))
      : [];
    const fileRows = kind === "all" && !filtered
      ? files.filter((hit) => (!hereOnly || !hit.notebook_id || hit.notebook_id === notebookId) && inTitle(hit.title)).slice(0, 4).map<QuickRow>((hit) => ({ key: `file:${hit.attachment_id || hit.id}`, kind: "file", hit }))
      : [];
    const ask: QuickRow[] = trimmed ? [{ key: "ask", kind: "ask", question: trimmed }] : [];
    const found: QuickRow[] = [
      ...local.map<QuickRow>((page) => ({ key: `page:${page.id}`, kind: "page", page })),
      ...remote,
      ...tableRows,
      ...fileRows,
    ];
    
    
    // workspace's meeting page)
    return looksLikeQuestion(trimmed) ? [...ask, ...found] : [...found, ...ask];
  }, [creatorId, edited, files, filtered, hereOnly, hits, kind, meta, notebookId, pages, records, sort, t, titleOnly, trimmed]);
  const keptIndex = activeKey ? rows.findIndex((row) => row.key === activeKey) : -1;
  const active = keptIndex >= 0 ? keptIndex : 0;
  // a new query highlights its first row; that row stays the one highlighted (Enter takes what the person saw) when
  // the server's results come in after it
  const [highlightFor, setHighlightFor] = useState(trimmed);
  const firstKey = rows[0]?.key ?? null;
  if (highlightFor !== trimmed) {
    setHighlightFor(trimmed);
    setActiveKey(firstKey);
  } else if (keptIndex < 0 && firstKey && activeKey !== firstKey) {
    setActiveKey(firstKey);
  }
  const setActive = (next: (index: number) => number) => {
    const row = rows[next(active)];
    if (row) setActiveKey(row.key);
  };

  const openInAi = useCallback((question: string) => {
    askAiQuestion(notebookId, question);
    openWindow({ type: "ai_panel", title: t("sidebar.aiNotebookTitle"), meta: { notebookId } });
  }, [notebookId, openWindow, t]);

  // the answer's own conversation, opened in the AI window as the sidebar opens a conversation (not asked again)
  const continueInAi = useCallback((conversationId: string) => {
    openWindow({ type: "ai_panel", title: t("sidebar.aiNotebookTitle"), meta: { notebookId, conversationId } });
  }, [notebookId, openWindow, t]);

  const choose = useCallback(
    (row: QuickRow | undefined) => {
      if (!row) return;
      if (row.kind === "ask" && answerer) {
        setAsked(row.question); // answered here; "continue" goes on in the AI window
        return;
      }
      onClose();
      if (row.kind === "page") {
        onOpenPage(row.page);
      } else if (row.kind === "hit" || row.kind === "file") {
        const pageId = row.hit.page_id || row.hit.id || "";
        const hitNotebook = row.hit.notebook_id || notebookId;
        const local = pages.find((page) => page.id === pageId);
        if (local && hitNotebook === notebookId) onOpenPage(local);
        else router.push(`/app/notebooks/${encodeURIComponent(hitNotebook)}?openPage=${encodeURIComponent(pageId)}`);
      } else if (row.kind === "record") {
        const address = parseObjectAddress(row.record.address);
        if (address) revealObjectByLocate(address, { mode: "classic", select: true });
      } else {
        openInAi(row.question);
      }
    },
    [answerer, notebookId, onClose, onOpenPage, openInAi, pages, router],
  );
  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => Math.min(rows.length - 1, index + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(0, index - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(rows[active]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  };
  return (
    // in and out with the dialogs' shared motion (lib/surface-motion: the scrim fades, the card zooms, 220 / 160 ms)
    <div className={styles.quickFindLayer} role="presentation" data-motion-surface="dim" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className={styles.quickFind} role="dialog" aria-modal="true" aria-label={t("mrnoteWorkspace.workspace.searchOrAsk")} data-motion-surface="dialog" data-testid="workspace-quick-find">
        <div className={styles.quickFindField}>
          <Search size={16} strokeWidth={1.8} aria-hidden="true" />
          <input
            ref={inputRef}
            value={query}
            maxLength={300}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder={t("mrnoteWorkspace.workspace.searchOrAsk")}
            aria-label={t("mrnoteWorkspace.workspace.searchOrAsk")}
            role="combobox"
            aria-expanded="true"
            aria-controls="workspace-quick-find-results"
            aria-activedescendant={rows[active] ? `workspace-quick-find-${active}` : undefined}
            data-testid="workspace-quick-find-input"
          />
        </div>
        <div className={styles.quickFindFilters} role="group" aria-label={t("mrnoteWorkspace.workspace.quickFind.filters")}>
          {(["all", "document", "spreadsheet", "presentation", "pdf", "database"] as const).map((option) => (
            <button key={option} type="button" className={styles.chip} aria-pressed={kind === option} onClick={() => setKind(option)} data-testid={`workspace-quick-find-kind-${option}`}>
              {option === "all" ? t("mrnoteWorkspace.workspace.quickFind.all") : option === "database" ? t("db.createDatabase") : t(`pageLibrary.types.${option}` as never)}
            </button>
          ))}
          <button type="button" className={styles.chip} aria-pressed={hereOnly} onClick={() => setHereOnly(!hereOnly)}>
            {t("mrnoteWorkspace.workspace.quickFind.hereOnly")}
          </button>
          <button type="button" className={styles.chip} aria-pressed={titleOnly} onClick={() => setTitleOnly(!titleOnly)} data-testid="workspace-quick-find-title-only">
            {t("mrnoteWorkspace.workspace.quickFind.titleOnly")}
          </button>
          <Select className={styles.chip} aria-label={t("mrnoteWorkspace.workspace.quickFind.sort")} value={sort} data-testid="workspace-quick-find-sort"
            onChange={(event) => setSort(event.target.value as QuickSort)}>
            {QUICK_SORTS.map((option) => (
              <option key={option} value={option}>{t(`mrnoteWorkspace.workspace.quickFind.sorts.${option}` as never)}</option>
            ))}
          </Select>
          <Select className={styles.chip} aria-label={t("mrnoteWorkspace.workspace.quickFind.creator")} value={creator} data-testid="workspace-quick-find-creator"
            onChange={(event) => setCreator(event.target.value)}>
            <option value="anyone">{t("mrnoteWorkspace.workspace.quickFind.creator")}: {t("mrnoteWorkspace.workspace.quickFind.anyone")}</option>
            <option value="me">{t("mrnoteWorkspace.workspace.quickFind.creator")}: {t("mrnoteWorkspace.workspace.quickFind.me")}</option>
            {creators.filter(([id]) => id !== me).map(([id, name]) => <option key={id} value={id}>{t("mrnoteWorkspace.workspace.quickFind.creator")}: {name}</option>)}
          </Select>
          <Select className={styles.chip} aria-label={t("mrnoteWorkspace.workspace.quickFind.edited")} value={edited} data-testid="workspace-quick-find-edited"
            onChange={(event) => setEdited(event.target.value as EditedWithin)}>
            {(["any", "week", "month", "year"] as const).map((option) => (
              <option key={option} value={option}>{t("mrnoteWorkspace.workspace.quickFind.edited")}: {t(`mrnoteWorkspace.workspace.quickFind.within.${option}` as never)}</option>
            ))}
          </Select>
        </div>
        {answerer && asked ? (
          <div className={own.answer} data-testid="workspace-quick-find-answer">
            <QuickAnswerHost query={asked} notebookId={notebookId} onContinue={(conversationId) => { onClose(); continueInAi(conversationId); }} />
          </div>
        ) : null}
        <div className={styles.quickFindHeading}>{trimmed ? t("mrnoteWorkspace.workspace.quickFind.results") : t("mrnoteWorkspace.workspace.quickFind.recent")}</div>
        <ul id="workspace-quick-find-results" role="listbox" className={styles.quickFindList}>
          {rows.map((row, index) => (
            <li
              key={row.key}
              id={`workspace-quick-find-${index}`}
              role="option"
              aria-selected={index === active}
              className={styles.quickFindRow}
              data-active={index === active || undefined}
              data-kind={row.kind}
              onPointerEnter={() => setActive(() => index)}
              onClick={() => choose(row)}
              data-testid={row.kind === "ask" ? "workspace-quick-find-ask" : "workspace-quick-find-row"}
            >
              {row.kind === "page" ? (
                <>
                  <PageTypeArtwork pageType={row.page.page_type} variant={row.page.page_variant} className={styles.quickFindArt} />
                  <span className={styles.quickFindTitle}>{row.page.title || t("common.untitled")}</span>
                  {meta[row.page.id]?.verified ? (
                    <span className={own.verified} data-testid="workspace-quick-find-verified">{t("mrnoteWorkspace.workspace.quickFind.verified")}</span>
                  ) : null}
                </>
              ) : row.kind === "hit" ? (
                <>
                  <PageTypeArtwork pageType={row.hit.page_type || "document"} className={styles.quickFindArt} />
                  <span className={styles.quickFindTitle}>{row.title}</span>
                  {meta[row.hit.page_id || row.hit.id || ""]?.verified ? (
                    <span className={own.verified} data-testid="workspace-quick-find-verified">{t("mrnoteWorkspace.workspace.quickFind.verified")}</span>
                  ) : null}
                  {row.hit.notebook_title ? <span className={styles.quickFindWhere}>{row.hit.notebook_title}</span> : null}
                </>
              ) : row.kind === "record" ? (
                <>
                  <Table2 size={16} strokeWidth={1.8} aria-hidden="true" className={styles.quickFindArt} />
                  <span className={styles.quickFindTitle}>{row.record.title || t("common.untitled")}</span>
                  <span className={styles.quickFindWhere}>{[t("mrnoteWorkspace.workspace.quickFind.record"), row.record.database_title, row.record.notebook_title].filter(Boolean).join(" · ")}</span>
                </>
              ) : row.kind === "file" ? (
                <>
                  <FileText size={16} strokeWidth={1.8} aria-hidden="true" className={styles.quickFindArt} />
                  <span className={styles.quickFindTitle}>{row.hit.title || t("common.untitled")}</span>
                  <span className={styles.quickFindWhere}>{t("mrnoteWorkspace.workspace.quickFind.file")}</span>
                </>
              ) : (
                <>
                  <Sparkles size={16} strokeWidth={1.8} aria-hidden="true" className={styles.quickFindArt} />
                  <span className={styles.quickFindTitle}>{t("mrnoteWorkspace.workspace.quickFind.ask", { question: row.question })}</span>
                </>
              )}
            </li>
          ))}
        </ul>
        {rows.length === 0 ? <p className={styles.note}>{t("mrnoteWorkspace.workspace.quickFind.empty")}</p> : null}
      </div>
    </div>
  );
}
