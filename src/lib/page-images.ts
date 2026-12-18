import { isPageImage } from "@/lib/attachments";
import type { EditorNode } from "@/lib/markdown";

/**
 * O texto da página sem imagens de outros sites. O editor já não aceita colá-las; isto vale para
 * quem grava direto pela API.
 */
export function withoutOutsideImages<T extends EditorNode>(node: T): T {
    if (!node.content) return node;
    const content = node.content
        .filter((child) => child.type !== "image" || isPageImage(child.attrs?.src))
        .map(withoutOutsideImages);
    return { ...node, content };
}
