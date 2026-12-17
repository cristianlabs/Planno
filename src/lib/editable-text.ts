/** Troca o texto de um campo editável. Se a pessoa está com o cursor nele, o cursor continua na mesma altura. */
export function setEditableText(el: HTMLElement, text: string) {
    const selection = window.getSelection();
    const inside = document.activeElement === el && !!selection?.anchorNode && el.contains(selection.anchorNode);
    const offset = inside ? selection.anchorOffset : 0;
    el.textContent = text;
    if (!inside) return;
    if (el.firstChild) selection.collapse(el.firstChild, Math.min(offset, text.length));
    else selection.collapse(el, 0);
}
