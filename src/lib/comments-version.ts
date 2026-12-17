/**
 * Resumo de uma lista de comentários, para saber se ela mudou sem buscar tudo. Comentário não é
 * editado: só entra, o que muda o mais recente, ou sai, o que muda a quantidade.
 */
export const commentsVersion = (count: number, latest: Date | string | null | undefined) =>
    `${count}-${latest ? new Date(latest).getTime() : 0}`;
