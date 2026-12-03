"use client";

import { Extension, type Editor, type JSONContent, type Range } from "@tiptap/core";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Placeholder } from "@tiptap/extensions";
import Suggestion, { type SuggestionProps } from "@tiptap/suggestion";
import { PluginKey } from "@tiptap/pm/state";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import {
  CheckSquare, Code2, FileText, Sparkles, Heading1, Heading2, Heading3, List, ListOrdered, Minus, Pilcrow, Quote, Table,
} from "@/components/office-ribbon/icons/houseIcons";
import { officeContextMenuClassName } from "@/lib/office-context-menu";
import { parse as parseMarkdown, serialize as serializeMarkdown } from "@/lib/markdown";
import { agentSkills, grantOptions, type GrantOption } from "@/lib/mrnote-workspace/agents";

import type { T } from "./agentForm";
import styles from "./InstructionsEditor.module.css";

const NODES = new Set(["doc", "paragraph", "text", "heading", "bulletList", "orderedList", "listItem", "taskList", "taskItem", "blockquote", "codeBlock", "horizontalRule", "hardBreak"]);
const MARKS = new Set(["bold", "italic", "strike", "code", "link", "underline"]);

/** A parsed Markdown document cut down to the blocks this editor has: anything else keeps its text. */
export function keepKnown(node: JSONContent): JSONContent | JSONContent[] | null {
  if (node.type === "text") {
    return { ...node, marks: node.marks?.filter((mark) => MARKS.has(mark.type)) };
  }
  const children = (node.content ?? []).flatMap((child) => {
    const kept = keepKnown(child);
    return kept === null ? [] : Array.isArray(kept) ? kept : [kept];
  });
  if (NODES.has(node.type ?? "")) {
    const out: JSONContent = { ...node };
    if (node.content) out.content = children;
    return out;
  }
  // an unknown block: its blocks stay; an unknown inline: its text stays
  if (children.length > 0) return children;
  const text = typeof node.attrs?.text === "string" ? node.attrs.text : typeof node.attrs?.label === "string" ? node.attrs.label : "";
  return text ? { type: "text", text } : null;
}

function blocksOf(markdown: string): JSONContent[] | null {
  try {
    const kept = keepKnown(parseMarkdown(markdown) as JSONContent);
    const blocks = Array.isArray(kept) ? kept : kept?.content ?? [];
    // inline nodes straight under the document are wrapped in a paragraph
    return blocks.map((child) => (child.type === "text" ? { type: "paragraph", content: [child] } : child));
  } catch {
    return null;
  }
}

export function markdownToDoc(markdown: string): JSONContent {
  if (!markdown.trim()) return { type: "doc", content: [{ type: "paragraph" }] };
  // the whole text at once; when the engine refuses a part (a list mixing bullets and to-dos), block by block,
  // and a block it still refuses stays as its text
  const whole = blocksOf(markdown);
  const content = whole && whole.length > 0 ? whole : markdown.split(/\n{2,}/).flatMap((block) => (
    blocksOf(block) ?? [{ type: "paragraph", content: block ? [{ type: "text", text: block }] : [] }]
  ));
  return { type: "doc", content: content.length > 0 ? content : [{ type: "paragraph" }] };
}

export function docToMarkdown(editor: Editor): string {
  try {
    return serializeMarkdown(editor.getJSON() as never).replace(/\n+$/, "");
  } catch {
    return editor.getText({ blockSeparator: "\n\n" });
  }
}

interface Block { id: string; icon: ReactNode; run(editor: Editor, range: Range): void }

const BLOCKS: readonly Block[] = [
  { id: "text", icon: <Pilcrow size={15} />, run: (e, r) => e.chain().focus().deleteRange(r).setParagraph().run() },
  { id: "h1", icon: <Heading1 size={15} />, run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 1 }).run() },
  { id: "h2", icon: <Heading2 size={15} />, run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 2 }).run() },
  { id: "h3", icon: <Heading3 size={15} />, run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 3 }).run() },
  { id: "bullet", icon: <List size={15} />, run: (e, r) => e.chain().focus().deleteRange(r).toggleBulletList().run() },
  { id: "numbered", icon: <ListOrdered size={15} />, run: (e, r) => e.chain().focus().deleteRange(r).toggleOrderedList().run() },
  { id: "todo", icon: <CheckSquare size={15} />, run: (e, r) => e.chain().focus().deleteRange(r).toggleTaskList().run() },
  { id: "quote", icon: <Quote size={15} />, run: (e, r) => e.chain().focus().deleteRange(r).toggleBlockquote().run() },
  { id: "code", icon: <Code2 size={15} />, run: (e, r) => e.chain().focus().deleteRange(r).toggleCodeBlock().run() },
  { id: "divider", icon: <Minus size={15} />, run: (e, r) => e.chain().focus().deleteRange(r).setHorizontalRule().run() },
];

type MenuItem = { id: string; label: string; detail?: string; icon: ReactNode; pick(): void };
interface MenuState { items: MenuItem[]; active: number; rect: DOMRect | null; empty: string }

/** Where the plugins' callbacks go: the component hands its current handlers over after each render. */
class SuggestBridge implements SuggestHost {
  private host: SuggestHost | null = null;
  private onChange: (markdown: string) => void = () => undefined;
  private menu: MenuState | null = null;
  attach(host: SuggestHost, onChange: (markdown: string) => void, menu: MenuState | null): void { this.host = host; this.onChange = onChange; this.menu = menu; }
  open(char: string, props: SuggestionProps): void { this.host?.open(char, props); }
  key(event: KeyboardEvent): boolean { return this.host?.key(event) ?? false; }
  close(): void { this.host?.close(); }
  changed(markdown: string): void { this.onChange(markdown); }
  currentMenu(): MenuState | null { return this.menu; }
}

/** A "/" or "@" suggestion as a React-drawn list: the plugin says what is typed; the component draws and picks. */
function suggestion(name: string, char: string, host: SuggestBridge) {
  return Extension.create({
    name,
    addProseMirrorPlugins() {
      return [Suggestion({
        editor: this.editor,
        char,
        pluginKey: new PluginKey(name),
        allowSpaces: char === "@",
        items: () => [],
        command: () => undefined,
        render: () => ({
          onStart: (props) => host.open(char, props),
          onUpdate: (props) => host.open(char, props),
          onKeyDown: ({ event }) => host.key(event),
          onExit: () => host.close(),
        }),
      })];
    },
  });
}

interface SuggestHost {
  open(char: string, props: SuggestionProps): void;
  key(event: KeyboardEvent): boolean;
  close(): void;
}

export function InstructionsEditor({ t, value, onChange, disabled, placeholder, testId }: {
  t: T;
  value: string;
  onChange(markdown: string): void;
  disabled?: boolean;
  placeholder: string;
  testId?: string;
}) {
  // what the "/" and "@" plugins and the editor's updates talk to (handed over after each render)
  const [bridge] = useState(() => new SuggestBridge());
  const emitted = useRef(value);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [skills, setSkills] = useState<string[]>([]);
  useEffect(() => { void agentSkills().then((found) => setSkills(found.map((item) => item.name))).catch(() => setSkills([])); }, []);
  const extensions = useMemo(() => [
    StarterKit.configure({ link: { openOnClick: false, autolink: true }, underline: false }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Placeholder.configure({ placeholder }),
    suggestion("agentSlash", "/", bridge),
    suggestion("agentMention", "@", bridge),
  ], [placeholder, bridge]);
  const editor = useEditor({
    extensions,
    content: markdownToDoc(value),
    editable: !disabled,
    immediatelyRender: false,
    editorProps: { attributes: { class: styles.prose, "aria-label": placeholder, ...(testId ? { "data-testid": testId } : {}) } },
    onUpdate: ({ editor: current }) => {
      const markdown = docToMarkdown(current);
      emitted.current = markdown;
      bridge.changed(markdown);
    },
  }, [extensions]);
  // the assistant (or a restored version) wrote new instructions: shown as they are now
  useEffect(() => {
    if (!editor || value === emitted.current) return;
    emitted.current = value;
    editor.commands.setContent(markdownToDoc(value), { emitUpdate: false });
  }, [editor, value]);
  // no update event: switching editability is not an edit (Tiptap emits one by default, which marked a saved agent unsaved)
  useEffect(() => { editor?.setEditable(!disabled, false); }, [editor, disabled]);

  const query = useRef(0);
  const suggestHost: SuggestHost = {
    open(char, props) {
      const rect = props.clientRect?.() ?? null;
      if (char === "/") {
        const words = props.query.trim().toLocaleLowerCase();
        const items: MenuItem[] = BLOCKS
          .map((block) => ({ block, label: t(`mrnoteWorkspace.agents.block.${block.id}`) }))
          .filter(({ block, label }) => !words || label.toLocaleLowerCase().includes(words) || block.id.includes(words))
          .map(({ block, label }) => ({ id: block.id, label, icon: block.icon, pick: () => block.run(props.editor, props.range) }));
        // the skills an agent may read: inserted as skill:<name>, which the run reads with read_skill
        // the group's own name ("/技能", "/skills") lists every skill
        const group = t("mrnoteWorkspace.agents.skills").toLocaleLowerCase();
        const wholeGroup = Boolean(words) && (group.includes(words) || "skills".startsWith(words));
        for (const name of skills) {
          const label = t(`mrnoteWorkspace.agents.skill.${name}`);
          if (words && !wholeGroup && !label.toLocaleLowerCase().includes(words) && !name.includes(words)) continue;
          items.push({
            id: `skill:${name}`, label, detail: t("mrnoteWorkspace.agents.skills"), icon: <Sparkles size={15} />,
            pick: () => props.editor.chain().focus().deleteRange(props.range)
              .insertContent([{ type: "text", text: `skill:${name}`, marks: [{ type: "code" }] }, { type: "text", text: " " }]).run(),
          });
        }
        setMenu({ items, active: 0, rect, empty: t("mrnoteWorkspace.agents.block.none") });
        return;
      }
      const asked = ++query.current;
      setMenu((held) => ({ items: held?.items ?? [], active: 0, rect, empty: t("mrnoteWorkspace.agents.mentionNone") }));
      void grantOptions(props.query).then((options: GrantOption[]) => {
        if (asked !== query.current) return;
        const items = options.slice(0, 8).map((option) => ({
          id: `${option.type}:${option.id}`, label: option.title, detail: t(`mrnoteWorkspace.agents.grantType.${option.type}`),
          icon: option.type === "database" ? <Table size={15} /> : <FileText size={15} />,
          pick: () => {
            const href = option.notebook_id ? `/app/notebooks/${option.notebook_id}?page=${option.id}` : `/app/notebooks?page=${option.id}`;
            props.editor.chain().focus().deleteRange(props.range)
              .insertContent([{ type: "text", text: `@${option.title}`, marks: [{ type: "link", attrs: { href } }] }, { type: "text", text: " " }])
              .run();
          },
        }));
        setMenu((held) => (held ? { ...held, items, active: 0 } : held));
      }).catch(() => undefined);
    },
    key(event) {
      const current = bridge.currentMenu();
      if (!current) return false;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const step = event.key === "ArrowDown" ? 1 : -1;
        setMenu({ ...current, active: (current.active + step + Math.max(1, current.items.length)) % Math.max(1, current.items.length) });
        return true;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        const item = current.items[current.active];
        if (!item) return false;
        item.pick();
        setMenu(null);
        return true;
      }
      if (event.key === "Escape") {
        setMenu(null);
        return true;
      }
      return false;
    },
    close() { query.current += 1; setMenu(null); },
  };
  useLayoutEffect(() => { bridge.attach(suggestHost, onChange, menu); });

  return (
    <div className={styles.frame} data-disabled={disabled || undefined}>
      <EditorContent editor={editor} />
      {menu ? <SuggestMenu menu={menu} onPick={(item) => { item.pick(); setMenu(null); }} onHover={(index) => setMenu({ ...menu, active: index })} /> : null}
    </div>
  );
}

function SuggestMenu({ menu, onPick, onHover }: { menu: MenuState; onPick(item: MenuItem): void; onHover(index: number): void }) {
  const panel = useRef<HTMLDivElement | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const rect = menu.rect;
    const card = panel.current;
    if (!rect || !card) return;
    const height = card.offsetHeight;
    const width = card.offsetWidth;
    const below = rect.bottom + 6;
    const top = below + height > window.innerHeight - 8 ? Math.max(8, rect.top - height - 6) : below;
    setPlace({ left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)), top });
  }, [menu.rect, menu.items.length]);
  useEffect(() => {
    panel.current?.querySelector(`[data-index="${menu.active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [menu.active]);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      ref={panel}
      role="listbox"
      className={`docs-cupertino-menu ${officeContextMenuClassName()} ${styles.menu}`}
      style={{ left: place?.left ?? -9999, top: place?.top ?? -9999 }}
      data-testid="agent-instructions-menu"
      onMouseDown={(event) => event.preventDefault()}
    >
      {menu.items.length === 0 ? <div className={styles.empty}>{menu.empty}</div> : menu.items.map((item, index) => (
        <button key={item.id} type="button" role="option" aria-selected={index === menu.active} data-index={index} className={styles.item}
          data-active={index === menu.active || undefined} onMouseEnter={() => onHover(index)} onClick={() => onPick(item)}>
          <span className={styles.icon} aria-hidden>{item.icon}</span>
          <span className={styles.label}>{item.label}</span>
          {item.detail ? <span className={styles.detail}>{item.detail}</span> : null}
        </button>
      ))}
    </div>,
    document.body,
  );
}
