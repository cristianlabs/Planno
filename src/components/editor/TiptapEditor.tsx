"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useEditor, EditorContent } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { PageImage } from "@/components/editor/extensions/PageImage";
import { Placeholder } from "@tiptap/extension-placeholder";
import { TaskList } from "@tiptap/extension-task-list";
import { TaskItem } from "@tiptap/extension-task-item";
import Suggestion, { type SuggestionProps, type SuggestionKeyDownProps } from "@tiptap/suggestion";
import { Extension } from "@tiptap/core";
import type { Editor, Range } from "@tiptap/core";
import { Selection } from "@tiptap/pm/state";
import { clsx } from "clsx";
import tippy, { type Instance } from "tippy.js";
import { createRoot } from "react-dom/client";
import { attachmentUrl, isImage, uploadFile, type AttachmentInfo } from "@/lib/attachments";
import { replaceChanged } from "@/lib/live-text";
import { Button } from "@/components/ui/Button";
import { ask, useLiveCheck } from "@/components/useLiveCheck";
import { usePagesStore } from "@/stores/pages";
import { Callout } from "./extensions/Callout";
import { Toggle, ToggleSummary } from "./extensions/Toggle";
import { BubbleMenuBar } from "./BubbleMenuBar";
import { SlashMenu, buildSlashItems, type SlashMenuRef, type SlashItem } from "./SlashMenu";

const CHECK_EVERY = 3_000;
/** Sem mudança nova neste tempo, o aviso de que alguém está escrevendo sai da tela. */
const EDITING_NOTICE = 10_000;

type SlashCommandData = { command: (p: { editor: Editor; range: Range }) => void };

function buildSlashCommandExtension(pickFile: () => void) {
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
            const all = buildSlashItems(pickFile);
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

function insertAttachments(editor: Editor, files: AttachmentInfo[]) {
  const link = (file: AttachmentInfo) => [
    { type: "text", text: file.name, marks: [{ type: "link", attrs: { href: attachmentUrl(file.id) } }] },
    { type: "text", text: " " },
  ];
  const { $to } = editor.state.selection;
  if (!files.some((f) => isImage(f.mimeType))) {
    editor.commands.insertContentAt($to.pos, files.flatMap(link));
    return;
  }

  // Imagens vão depois do parágrafo, para não cortar o texto ao meio.
  const position = $to.parent.isTextblock && $to.parent.content.size > 0 ? $to.after() : $to.pos;
  editor.commands.insertContentAt(
    position,
    files.map((file) =>
      isImage(file.mimeType)
        ? { type: "image", attrs: { src: attachmentUrl(file.id), alt: file.name } }
        : { type: "paragraph", content: link(file) }
    )
  );
  // A imagem fica selecionada, e digitar em seguida a apagaria.
  editor.commands.command(({ tr }) => {
    const next = Selection.findFrom(tr.doc.resolve(tr.selection.to), 1, true);
    if (next) tr.setSelection(next);
    return true;
  });
}

interface TiptapEditorProps {
  pageId: string;
  canEdit: boolean;
  initialContent: object | null;
  contentVersion: string | null;
  editorId: string;
  /** Recebe uma função que salva o texto pendente e diz se ficou tudo salvo. */
  flushRef?: React.RefObject<(() => Promise<boolean>) | null>;
}

type SaveStatus = "saved" | "saving" | "unsaved" | "error" | "tooLarge" | "conflict";

const SAVE_LABELS: Record<Exclude<SaveStatus, "saved" | "conflict">, string> = {
  saving: "Salvando…",
  unsaved: "Não salvo",
  error: "Não foi possível salvar. Tentar de novo",
  tooLarge: "Página grande demais para salvar: até 1 MB de texto. Divida em mais páginas",
};

export function TiptapEditor({ pageId, canEdit, initialContent, contentVersion, editorId, flushRef }: TiptapEditorProps) {
  const router = useRouter();
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("saved");
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<object | null>(null);
  const saving = useRef(false);
  const leaving = useRef(false);
  /** Versão do texto que está na tela, sem contar o que foi digitado aqui. */
  const version = useRef(contentVersion);
  /** Conta o que foi digitado aqui, para descartar uma resposta que chegou no meio da digitação. */
  const edits = useRef(0);
  const [editing, setEditing] = useState<string | null>(null);
  const editingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const putContent = useCallback(
    (content: object, { copyOnConflict = false, keepalive = false } = {}) =>
      fetch(`/api/pages/${pageId}/content`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, version: version.current, editorId, copyOnConflict }),
        keepalive,
      }),
    [pageId, editorId]
  );

  /** Salva e, se a página mudou em outro lugar, guarda o texto em uma cópia. */
  const saveOrCopy = useCallback(
    async (content: object) => {
      const res = await putContent(content, { copyOnConflict: true });
      const { copy } = res.ok ? await res.json() : {};
      const { pages, addPage } = usePagesStore.getState();
      // A barra lateral pode já estar mostrando outro workspace.
      if (copy && pages.some((p) => p.id === pageId)) addPage({ ...copy, _count: { children: 0, blocks: 1 } });
      return res;
    },
    [pageId, putContent]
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
      const res = await (leaving.current ? saveOrCopy(content) : putContent(content)).catch(() => null);
      if (!res?.ok) {
        pending.current ??= content;
        const conflict = res?.status === 409;
        // Saiu da página durante o salvamento: não há mais onde perguntar, então guarda em uma cópia.
        if (conflict && leaving.current) continue;
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saving.current = false;
        setSaveStatus(conflict ? "conflict" : res?.status === 413 ? "tooLarge" : "error");
        return;
      }
    }
    saving.current = false;
    setSaveStatus("saved");
  }, [putContent, saveOrCopy]);

  useEffect(() => {
    if (!flushRef) return;
    flushRef.current = async () => {
      await save();
      // Um salvamento que já estava em andamento termina antes.
      while (saving.current) await new Promise((r) => setTimeout(r, 50));
      return !pending.current;
    };
    return () => { flushRef.current = null; };
  }, [flushRef, save]);

  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<Editor | null>(null);

  /** Envia os arquivos e os insere onde o cursor estiver: imagens aparecem, os outros viram links. */
  async function insertFiles(files: File[]) {
    setUploadError("");
    setUploading(true);
    const errors: string[] = [];
    const saved: AttachmentInfo[] = [];
    for (const file of files) {
      try {
        saved.push(await uploadFile(pageId, file));
      } catch (e) {
        errors.push((e as Error).message);
      }
    }

    const editor = editorRef.current;
    if (!editor || editor.isDestroyed) return;
    if (saved.length > 0 && editor.isEditable) insertAttachments(editor, saved);
    else if (saved.length > 0) errors.push("A página mudou durante o envio. Envie os arquivos de novo.");
    setUploadError(errors.join(" "));
    setUploading(false);
  }

  const editor = useEditor({
    onCreate({ editor }) {
      editorRef.current = editor;
    },
    editorProps: {
      handlePaste(_view, event) {
        const files = [...(event.clipboardData?.files ?? [])];
        // Word e planilhas mandam uma imagem junto com o texto; nesse caso, vale o texto.
        if (files.length === 0 || event.clipboardData?.getData("text/plain")) return false;
        insertFiles(files);
        return true;
      },
      handleDrop(view, event, _slice, moved) {
        const files = [...(event.dataTransfer?.files ?? [])];
        if (moved || files.length === 0) return false;
        event.preventDefault();
        const target = view.posAtCoords({ left: event.clientX, top: event.clientY });
        if (target) editorRef.current?.commands.setTextSelection(target.pos);
        insertFiles(files);
        return true;
      },
    },
    immediatelyRender: false,
    editable: canEdit,
    extensions: [
      StarterKit,
      TaskList,
      TaskItem.configure({ nested: true }),
      PageImage,
      Placeholder.configure({
        placeholder: "Escreva algo ou pressione / para inserir um bloco…",
      }),
      Callout,
      Toggle,
      ToggleSummary,
      // O ref só é lido quando a pessoa escolhe "Arquivo" no menu de barra, e não durante a renderização.
      // eslint-disable-next-line react-hooks/refs
      ...(canEdit ? [buildSlashCommandExtension(() => fileInputRef.current?.click())] : []),
    ],
    content: initialContent ?? { type: "doc", content: [{ type: "paragraph" }] },
    onUpdate({ editor }) {
      if (!canEdit) return;
      edits.current++;
      setSaveStatus("unsaved");
      if (saveTimer.current) clearTimeout(saveTimer.current);
      pending.current = editor.getJSON();
      saveTimer.current = setTimeout(save, 800);
    },
  });

  // Texto ao vivo: pergunta se alguém mudou a página e troca só o trecho diferente. Com algo digitado
  // aqui que ainda não foi salvo, espera: quem decide o que fazer com os dois textos é o salvamento.
  useLiveCheck(pageId, CHECK_EVERY, async (isClosed) => {
    const busy = () => !editor || editor.isDestroyed || editor.view.composing || saving.current || pending.current !== null;
    if (busy()) return true;
    const changed = await ask({ kind: "content", pageId, since: version.current ?? "", editorId });
    if (changed !== true) return changed === false;
    if (isClosed() || busy()) return true;
    const before = edits.current;
    const query = new URLSearchParams({ since: version.current ?? "", editorId });
    const res = await fetch(`/api/pages/${pageId}/content?${query}`).catch(() => null);
    if (res?.status === 204) return true;
    const fresh = res?.ok ? await res.json().catch(() => null) : null;
    if (!fresh) return false;
    if (isClosed() || busy() || !editor || edits.current !== before) return true;
    try {
      const next = editor.schema.nodeFromJSON(fresh.content ?? { type: "doc", content: [{ type: "paragraph" }] });
      const tr = replaceChanged(editor.state.tr, next);
      // Não é uma edição desta pessoa: não salva de novo, nem entra no desfazer dela.
      editor.view.dispatch(tr.setMeta("preventUpdate", true).setMeta("addToHistory", false));
    } catch (e) {
      // Um bloco que esta tela não conhece, de uma versão mais nova do app: continua com o texto antigo.
      console.error("Não foi possível atualizar o texto:", e);
      return false;
    }
    version.current = fresh.version;
    setEditing(fresh.editing);
    if (editingTimer.current) clearTimeout(editingTimer.current);
    editingTimer.current = setTimeout(() => setEditing(null), EDITING_NOTICE);
    return true;
  });
  useEffect(() => () => { if (editingTimer.current) clearTimeout(editingTimer.current); }, []);

  const conflict = saveStatus === "conflict";
  useEffect(() => {
    editor?.setEditable(canEdit && !conflict, false);
  }, [editor, canEdit, conflict]);

  async function resolveConflict(keepCopy: boolean) {
    if (keepCopy && pending.current) {
      const res = await saveOrCopy(pending.current).catch(() => null);
      if (!res?.ok) return alert("Não foi possível guardar a cópia. Tente de novo.");
    }
    pending.current = null;
    router.refresh();
  }

  useEffect(() => {
    leaving.current = false;
    // Fechar ou recarregar a aba: keepalive deixa a requisição terminar.
    function onPageHide() {
      if (pending.current) putContent(pending.current, { copyOnConflict: true, keepalive: true }).catch(() => {});
    }
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      leaving.current = true;
      save();
    };
  }, [save, putContent]);

  return (
    <div className="relative">
      {conflict && (
        <div role="alert" className="sticky top-4 z-10 mb-6 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          <p className="font-medium">Esta página foi alterada por outra pessoa ou em outra aba.</p>
          <p className="mt-1">Suas últimas alterações ainda não foram salvas. O que fazer com o seu texto?</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => resolveConflict(true)}>Guardar em uma cópia</Button>
            <Button size="sm" variant="ghost" onClick={() => resolveConflict(false)}>Descartar</Button>
          </div>
        </div>
      )}

      {canEdit && saveStatus !== "saved" && saveStatus !== "conflict" && (
        <button
          onClick={save}
          disabled={saveStatus !== "error"}
          className={clsx(
            "absolute -top-6 right-0 text-xs",
            saveStatus === "error" ? "text-red-500 hover:underline" : saveStatus === "tooLarge" ? "text-red-500" : "text-neutral-400"
          )}
        >
          {SAVE_LABELS[saveStatus]}
        </button>
      )}

      {editing && !conflict && (
        <p role="status" className="fixed bottom-4 left-1/2 z-40 w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs shadow-lg text-blue-900 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-200">
          {editing} está escrevendo nesta página.{canEdit && " Espere terminar para escrever também."}
        </p>
      )}

      {uploading && <p role="status" className="mb-2 text-xs text-neutral-400">Enviando arquivo…</p>}
      {uploadError && <p role="alert" className="mb-2 text-sm text-red-500">{uploadError}</p>}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        hidden
        aria-label="Inserir imagem ou arquivo"
        onChange={(e) => {
          insertFiles([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />

      {editor && canEdit && <BubbleMenuBar editor={editor} />}

      <EditorContent
        editor={editor}
        className="planno-editor prose prose-neutral max-w-none dark:prose-invert"
      />
    </div>
  );
}
