import { Image } from "@tiptap/extension-image";
import { isPageImage } from "@/lib/attachments";

/**
 * Imagem do texto da página, só de arquivos enviados ao Planno. Uma imagem de outro site, colada de
 * uma página da internet, carregaria no navegador de cada colega e contaria ao dono do site quem
 * abriu a página, de onde e quando. Ao colar, ela fica de fora; num texto antigo, não aparece.
 */
export const PageImage = Image.extend({
    parseHTML() {
        return [{ tag: "img[src]", getAttrs: (el) => (isPageImage((el as HTMLElement).getAttribute("src")) ? null : false) }];
    },
    renderHTML({ HTMLAttributes }) {
        const { src, ...rest } = HTMLAttributes;
        return ["img", isPageImage(src) ? { ...rest, src } : { ...rest, alt: rest.alt ?? "Imagem de outro site, não exibida" }];
    },
}).configure({ inline: false });
