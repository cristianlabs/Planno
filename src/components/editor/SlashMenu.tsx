"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useState,
  type KeyboardEvent,
} from "react";
import type { Editor, Range } from "@tiptap/core";
import { clsx } from "clsx";

export interface SlashItem {
  title: string;
  description: string;
  icon: string;
  keywords?: string[];
  command: (p: { editor: Editor; range: Range }) => void;
}

export function buildSlashItems(pickFile: () => void): SlashItem[] {
  return [
    {
      title: "Texto",
      description: "Parágrafo comum",
      icon: "¶",
      keywords: ["texto", "paragráfo", "p"],
      command: ({ editor, range }) =>
        editor.chain().focus().deleteRange(range).setParagraph().run(),
    },
    {
      title: "Título 1",
      description: "Seção principal",
      icon: "H1",
      keywords: ["titulo", "h1", "heading"],
      command: ({ editor, range }) =>
        editor.chain().focus().deleteRange(range).setHeading({ level: 1 }).run(),
    },
    {
      title: "Título 2",
      description: "Subseção",
      icon: "H2",
      keywords: ["titulo", "h2", "heading"],
      command: ({ editor, range }) =>
        editor.chain().focus().deleteRange(range).setHeading({ level: 2 }).run(),
    },
    {
      title: "Título 3",
      description: "Título menor",
      icon: "H3",
      keywords: ["titulo", "h3", "heading"],
      command: ({ editor, range }) =>
        editor.chain().focus().deleteRange(range).setHeading({ level: 3 }).run(),
    },
    {
      title: "Lista com marcador",
      description: "Lista não ordenada",
      icon: "•",
      keywords: ["lista", "bullet", "ul"],
      command: ({ editor, range }) =>
        editor.chain().focus().deleteRange(range).toggleBulletList().run(),
    },
    {
      title: "Lista numerada",
      description: "Lista ordenada",
      icon: "1.",
      keywords: ["lista", "numerada", "ol", "ordered"],
      command: ({ editor, range }) =>
        editor.chain().focus().deleteRange(range).toggleOrderedList().run(),
    },
    {
      title: "Checklist",
      description: "Lista de tarefas",
      icon: "☑",
      keywords: ["check", "tarefa", "todo", "task"],
      command: ({ editor, range }) =>
        editor.chain().focus().deleteRange(range).toggleTaskList().run(),
    },
    {
      title: "Citação",
      description: "Destaque de texto",
      icon: "❝",
      keywords: ["quote", "citação", "blockquote"],
      command: ({ editor, range }) =>
        editor.chain().focus().deleteRange(range).setBlockquote().run(),
    },
    {
      title: "Código",
      description: "Bloco de código",
      icon: "</>",
      keywords: ["code", "codigo", "bloco"],
      command: ({ editor, range }) =>
        editor.chain().focus().deleteRange(range).setCodeBlock().run(),
    },
    {
      title: "Imagem ou arquivo",
      description: "Enviar do seu computador",
      icon: "📎",
      keywords: ["imagem", "foto", "arquivo", "anexo", "upload"],
      command: ({ editor, range }) => {
        editor.chain().focus().deleteRange(range).run();
        pickFile();
      },
    },
    {
      title: "Divisor",
      description: "Linha horizontal",
      icon: "—",
      keywords: ["divisor", "hr", "linha"],
      command: ({ editor, range }) =>
        editor.chain().focus().deleteRange(range).setHorizontalRule().run(),
    },
    {
      title: "Callout",
      description: "Nota de destaque",
      icon: "💡",
      keywords: ["callout", "nota", "aviso", "info"],
      command: ({ editor, range }) =>
        editor.chain().focus().deleteRange(range).setCallout({ emoji: "💡", color: "blue" }).run(),
    },
    {
      title: "Toggle",
      description: "Conteúdo expansível",
      icon: "▶",
      keywords: ["toggle", "expandir", "detalhe"],
      command: ({ editor, range }) =>
        editor.chain().focus().deleteRange(range).setToggle().run(),
    },
  ];
}

export interface SlashMenuRef {
  onKeyDown: (e: KeyboardEvent) => boolean;
}

interface SlashMenuProps {
  items: SlashItem[];
  editor: Editor;
  range: Range;
}

export const SlashMenu = forwardRef<SlashMenuRef, SlashMenuProps>(
  ({ items, editor, range }, ref) => {
    const [selected, setSelected] = useState(0);

    useEffect(() => setSelected(0), [items]);

    useImperativeHandle(ref, () => ({
      onKeyDown(e: KeyboardEvent) {
        if (e.key === "ArrowUp") {
          setSelected((s) => (s - 1 + items.length) % items.length);
          return true;
        }
        if (e.key === "ArrowDown") {
          setSelected((s) => (s + 1) % items.length);
          return true;
        }
        if (e.key === "Enter") {
          items[selected]?.command({ editor, range });
          return true;
        }
        return false;
      },
    }));

    if (items.length === 0) return null;

    return (
      <div className="z-50 w-72 overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl dark:border-neutral-800 dark:bg-neutral-900">
        <div className="max-h-80 overflow-y-auto p-1">
          {items.map((item, i) => (
            <button
              key={item.title}
              onClick={() => item.command({ editor, range })}
              className={clsx(
                "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors",
                i === selected
                  ? "bg-blue-50 dark:bg-blue-950"
                  : "hover:bg-neutral-50 dark:hover:bg-neutral-800"
              )}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-neutral-200 bg-neutral-50 font-mono text-sm font-bold text-neutral-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                {item.icon}
              </span>
              <div>
                <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                  {item.title}
                </p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  {item.description}
                </p>
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  }
);

SlashMenu.displayName = "SlashMenu";
