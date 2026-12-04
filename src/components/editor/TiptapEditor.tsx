"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { Image } from "@tiptap/extension-image";
import { Placeholder } from "@tiptap/extension-placeholder";
import { TaskList } from "@tiptap/extension-task-list";
import { TaskItem } from "@tiptap/extension-task-item";
import { Underline } from "@tiptap/extension-underline";
import Suggestion, { type SuggestionProps, type SuggestionKeyDownProps } from "@tiptap/suggestion";
import { Extension } from "@tiptap/core";
import type { Editor, Range } from "@tiptap/core";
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
  onSave?: (content: object) => void;
}

export function TiptapEditor({ pageId, canEdit, initialContent, onSave }: TiptapEditorProps) {
  const [saveStatus, setSaveStatus] = useState<"saved" | "saving" | "unsaved">("saved");
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const save = useCallback(
    async (content: object) => {
      setSaveStatus("saving");
      await fetch(`/api/pages/${pageId}/content`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content }),
      });
      setSaveStatus("saved");
      onSave?.(content);
    },
    [pageId, onSave]
  );

  const editor = useEditor({
    immediatelyRender: false,
    editable: canEdit,
    extensions: [
      StarterKit.configure({ undoRedo: false }),
      Underline,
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
      saveTimer.current = setTimeout(() => save(editor.getJSON()), 800);
    },
  });

  useEffect(() => {
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, []);

  return (
    <div className="relative">
      {canEdit && saveStatus !== "saved" && (
        <div className="absolute right-0 top-0 text-xs text-neutral-400">
          {saveStatus === "saving" ? "Salvando…" : "Não salvo"}
        </div>
      )}

      {editor && canEdit && <BubbleMenuBar editor={editor} />}

      <EditorContent
        editor={editor}
        className="taskflow-editor"
      />
    </div>
  );
}
