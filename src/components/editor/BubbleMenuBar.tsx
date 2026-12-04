"use client";

import { BubbleMenu } from "@tiptap/react/menus";
import type { Editor } from "@tiptap/core";
import { clsx } from "clsx";

interface BubbleMenuBarProps {
  editor: Editor;
}

interface FormatButton {
  label: string;
  icon: string;
  isActive: () => boolean;
  action: () => void;
}

export function BubbleMenuBar({ editor }: BubbleMenuBarProps) {
  const buttons: FormatButton[] = [
    {
      label: "Negrito",
      icon: "B",
      isActive: () => editor.isActive("bold"),
      action: () => editor.chain().focus().toggleBold().run(),
    },
    {
      label: "Itálico",
      icon: "I",
      isActive: () => editor.isActive("italic"),
      action: () => editor.chain().focus().toggleItalic().run(),
    },
    {
      label: "Tachado",
      icon: "S̶",
      isActive: () => editor.isActive("strike"),
      action: () => editor.chain().focus().toggleStrike().run(),
    },
    {
      label: "Sublinhado",
      icon: "U̲",
      isActive: () => editor.isActive("underline"),
      action: () => editor.chain().focus().toggleUnderline().run(),
    },
    {
      label: "Código",
      icon: "<>",
      isActive: () => editor.isActive("code"),
      action: () => editor.chain().focus().toggleCode().run(),
    },
  ];

  const headings = [
    { level: 1, label: "H1" },
    { level: 2, label: "H2" },
    { level: 3, label: "H3" },
  ] as const;

  return (
    <BubbleMenu
      editor={editor}
      options={{ placement: "top", offset: 8 }}
      className="flex items-center gap-0.5 rounded-xl border border-neutral-200 bg-white p-1 shadow-lg dark:border-neutral-800 dark:bg-neutral-900"
    >
      {buttons.map((btn) => (
        <button
          key={btn.label}
          onClick={btn.action}
          title={btn.label}
          className={clsx(
            "flex h-7 min-w-7 items-center justify-center rounded-md px-1.5 text-sm font-medium transition-colors",
            btn.isActive()
              ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900"
              : "text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
          )}
        >
          {btn.icon}
        </button>
      ))}

      <div className="mx-1 h-5 w-px bg-neutral-200 dark:bg-neutral-700" />

      {headings.map(({ level, label }) => (
        <button
          key={label}
          onClick={() => editor.chain().focus().toggleHeading({ level }).run()}
          title={`Título ${level}`}
          className={clsx(
            "flex h-7 min-w-7 items-center justify-center rounded-md px-1.5 text-sm font-bold transition-colors",
            editor.isActive("heading", { level })
              ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900"
              : "text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
          )}
        >
          {label}
        </button>
      ))}

      <div className="mx-1 h-5 w-px bg-neutral-200 dark:bg-neutral-700" />

      <button
        onClick={() => editor.chain().focus().setBlockquote().run()}
        title="Citação"
        className={clsx(
          "flex h-7 min-w-7 items-center justify-center rounded-md px-1.5 text-sm transition-colors",
          editor.isActive("blockquote")
            ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900"
            : "text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
        )}
      >
        ❝
      </button>
    </BubbleMenu>
  );
}
