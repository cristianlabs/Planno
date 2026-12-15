"use client";

import { useEditor, EditorContent } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { Image } from "@tiptap/extension-image";
import { TaskList } from "@tiptap/extension-task-list";
import { TaskItem } from "@tiptap/extension-task-item";
import { Callout } from "@/components/editor/extensions/Callout";
import { Toggle, ToggleSummary } from "@/components/editor/extensions/Toggle";

/** O texto da página, só para ler, com a mesma aparência do editor. Usado no link público e na versão para imprimir. */
export function PublicContent({ content, className = "dark:prose-invert" }: { content: object; className?: string }) {
    const editor = useEditor({
        immediatelyRender: false,
        editable: false,
        extensions: [StarterKit, TaskList, TaskItem.configure({ nested: true }), Image.configure({ inline: false }), Callout, Toggle, ToggleSummary],
        content,
    });
    return <EditorContent editor={editor} className={`planno-editor prose prose-neutral max-w-none ${className}`} />;
}
