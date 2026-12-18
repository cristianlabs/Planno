/** Tamanho máximo do texto de uma página, contado como fica guardado. Dá para centenas de páginas impressas. */
export const MAX_PAGE_CONTENT_BYTES = 1024 * 1024;
export const PAGE_TOO_LARGE = "Esta página passou do limite de 1 MB de texto. Divida o conteúdo em mais páginas.";

/** Tamanho máximo do valor de um campo do card, como a descrição. */
export const MAX_CELL_BYTES = 100 * 1024;
export const CELL_TOO_LARGE = "Texto longo demais para um campo do card (até 100 KB).";

/** Espaço dos anexos de cada workspace. Muda com WORKSPACE_STORAGE_MB; o padrão é 1 GB. */
export function workspaceStorageBytes() {
    const mb = Number(process.env.WORKSPACE_STORAGE_MB);
    return (Number.isFinite(mb) && mb > 0 ? mb : 1024) * 1024 * 1024;
}

export const STORAGE_FULL = "O espaço de anexos deste workspace acabou. Apague anexos que não usa mais, ou peça para aumentar o limite.";

/** Bytes de um valor guardado como JSON. */
export const jsonBytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value) ?? "", "utf8");
