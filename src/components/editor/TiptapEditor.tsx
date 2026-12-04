"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { Image } from "@tiptap/extension-image";
import { Placeholder } from "@tiptap/extension-placeholder";
import { TaskList } from "@tiptap/extension-task-list";
import { TaskItem } from "@tiptap/extension-task-item";
import Suggestion, { type SuggestionProps, type SuggestionKeyDownProps } from "@tiptap/suggestion";
import { Extension } from "@tiptap/core";
import type { Editor, Range } from "@tiptap/core";
import { clsx } from "clsx";
import tippy, { type Instance } from "tippy.js";
import { createRoot } from "react-dom/client";
import { Callout } from "./extensions/Callout";
import { Toggle, ToggleSummary } from "./extensions/Toggle";
import { BubbleMenuBar } from "./BubbleMenuBar";
import { SlashMenu, buildSlashItems, type SlashMenuRef, type SlashItem } from "./SlashMenu";

type SlashCommandData = { command: (p: { editor: Editor; range: Range }) => void };

function buildSlashCommandExtension() {
  return Extension.create({
    name: "slashCommand",
    addProseMirrorPlugins() {
      return [
        Suggestion<SlashItem, SlashCommandData>({
          editor: this.editor,
          char: "/",
          startOfLine: false,
          command: ({ editor, range, props }) => {
            props.command({ editor, range });
          },
          items: ({ query }) => {
            const all = buildSlashItems();
            if (!query) return all;
            const q = query.toLowerCase();
            return all.filter(
              (item) =>
                item.title.toLowerCase().includes(q) ||
                item.keywords?.some((k) => k.includes(q))
            );
          },
          render: () => {
            let popup: Instance[] | null = null;
            let menuRef: SlashMenuRef | null = null;
            let container: HTMLDivElement | null = null;
            let root: ReturnType<typeof createRoot> | null = null;

            function renderMenu(props: SuggestionProps<SlashItem, SlashCommandData>) {
              if (!container) return;
              root?.render(
                <SlashMenu
                  ref={(r) => { menuRef = r; }}
                  items={props.items}
                  editor={props.editor as Editor}
                  range={props.range}
                />
              );
            }

            return {
              onStart(props: SuggestionProps<SlashItem, SlashCommandData>) {
                container = document.createElement("div");
                root = createRoot(container);
                renderMenu(props);

                popup = tippy("body", {
                  getReferenceClientRect: props.clientRect as () => DOMRect,
                  appendTo: () => document.body,
                  content: container,
                  showOnCreate: true,
                  interactive: true,
                  trigger: "manual",
                  placement: "bottom-start",
                });
              },
              onUpdate(props: SuggestionProps<SlashItem, SlashCommandData>) {
                renderMenu(props);
                popup?.[0]?.setProps({
                  getReferenceClientRect: props.clientRect as () => DOMRect,
                });
              },
              onKeyDown({ event }: SuggestionKeyDownProps) {
                if (event.key === "Escape") {
                  popup?.[0]?.hide();
                  return true;
                }
                return menuRef?.onKeyDown(event as never) ?? false;
              },
              onExit() {
                popup?.[0]?.destroy();
                // Defer unmount to avoid "synchronous unmount during render" React error
                const r = root;
                setTimeout(() => r?.unmount(), 0);
                container = null;
                popup = null;
                root = null;
              },
            };
          },
        }),
      ];
    },
  });
}

interface TiptapEditorProps {
  pageId: string;
  canEdit: boolean;
  initialContent: object | null;
}

type SaveStatus = "saved" | "saving" | "unsaved" | "error";

const SAVE_LABELS: Record<Exclude<SaveStatus, "saved">, string> = {
  saving: "Salvando…",
  unsaved: "Não salvo",
  error: "Não foi possível salvar. Tentar de novo",
};

export function TiptapEditor({ pageId, canEdit, initialContent }: TiptapEditorProps) {
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("saved");
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<object | null>(null);
  const saving = useRef(false);

  const putContent = useCallback(
    (content: object, keepalive = false) =>
      fetch(`/api/pages/${pageId}/content`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content }),
        keepalive,
      }),
    [pageId]
  );

  // Um salvamento por vez, para uma versão antiga nunca sobrescrever uma mais nova.
  const save = useCallback(async () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    if (saving.current) return;
    saving.current = true;
    while (pending.current) {
      const content = pending.current;
      pending.current = null;
      setSaveStatus("saving");
      const ok = await putContent(content).then((r) => r.ok, () => false);
      if (!ok) {
        pending.current ??= content;
        saving.current = false;
        setSaveStatus("error");
        return;
      }
    }
    saving.current = false;
    setSaveStatus("saved");
  }, [putContent]);

  const editor = useEditor({
    immediatelyRender: false,
    editable: canEdit,
    extensions: [
      StarterKit,
      TaskList,
      TaskItem.configure({ nested: true }),
      Image.configure({ inline: false }),
      Placeholder.configure({
        placeholder: "Escreva algo ou pressione / para inserir um bloco…",
      }),
      Callout,
      Toggle,
      ToggleSummary,
      ...(canEdit ? [buildSlashCommandExtension()] : []),
    ],
    content: initialContent ?? { type: "doc", content: [{ type: "paragraph" }] },
    onUpdate({ editor }) {
      if (!canEdit) return;
      setSaveStatus("unsaved");
      if (saveTimer.current) clearTimeout(saveTimer.current);
      pending.current = editor.getJSON();
      saveTimer.current = setTimeout(save, 800);
    },
  });

  useEffect(() => {
    // Fechar ou recarregar a aba: keepalive deixa a requisição terminar.
    function onPageHide() {
      if (pending.current) putContent(pending.current, true).catch(() => {});
    }
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      save();
    };
  }, [save, putContent]);

  return (
    <div className="relative">
      {canEdit && saveStatus !== "saved" && (
        <button
          onClick={save}
          disabled={saveStatus !== "error"}
          className={clsx(
            "absolute -top-6 right-0 text-xs",
            saveStatus === "error" ? "text-red-500 hover:underline" : "text-neutral-400"
          )}
        >
          {SAVE_LABELS[saveStatus]}
        </button>
      )}

      {editor && canEdit && <BubbleMenuBar editor={editor} />}

      <EditorContent
        editor={editor}
        className="taskflow-editor prose prose-neutral max-w-none dark:prose-invert"
      />
    </div>
  );
}
