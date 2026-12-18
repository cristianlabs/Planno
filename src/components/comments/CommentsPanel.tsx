"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { MessageSquare, Trash2 } from "lucide-react";
import { clsx } from "clsx";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Popover } from "@/components/ui/Popover";
import { useLiveCheck } from "@/components/useLiveCheck";
import { useLiveList } from "@/components/useLiveList";
import { commentsVersion } from "@/lib/comments-version";

/** Nos comentários da página. Os de um card acompanham o quadro, que avisa quando buscar de novo. */
const CHECK_EVERY = 5_000;

interface Member {
    id: string;
    name: string;
    avatarColor?: string | null;
}

interface Comment {
    id: string;
    body: string;
    createdAt: string;
    /** null: a conta foi excluída. */
    author: (Member & { avatar: string | null }) | null;
    mentions: { user: Member }[];
}

export interface CommentsPanelProps {
    pageId: string;
    /** Mostra os comentários deste card em vez dos da página. */
    rowId?: string;
    currentUserId: string;
    canComment: boolean;
    canModerate: boolean;
    members: Member[];
    /** Num card: muda quando os comentários podem ter mudado no servidor, para buscar de novo. */
    refresh?: number;
}

export function CommentsPanel({ pageId, rowId, currentUserId, canComment, canModerate, members, refresh }: CommentsPanelProps) {
    const url = `/api/pages/${pageId}/comments`;
    const [changes, setChanges] = useState(0);
    const { items: comments, failed, add, remove } = useLiveList<Comment>(rowId ? `${url}?rowId=${rowId}` : url, (refresh ?? 0) + changes);

    useLiveCheck(url, CHECK_EVERY, async (isClosed) => {
        if (rowId || !comments) return true;
        const res = await fetch(`${url}?since=${commentsVersion(comments.length, comments.at(-1)?.createdAt)}`).catch(() => null);
        if (res?.status === 200 && !isClosed()) setChanges((n) => n + 1);
        return res?.ok ?? false;
    });
    const [error, setError] = useState("");

    /** Devolve se o comentário foi salvo, para o texto não se perder em caso de falha. */
    async function addComment(body: string, mentionIds: string[]) {
        setError("");
        const res = await fetch(`/api/pages/${pageId}/comments`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ body, mentionIds, rowId }),
        }).catch(() => null);
        const data = await res?.json().catch(() => null);
        if (!res?.ok) {
            setError(data?.error ?? "Não foi possível enviar o comentário.");
            return false;
        }
        add(data);
        return true;
    }

    async function deleteComment(id: string) {
        if (!confirm("Excluir este comentário?")) return;
        setError("");
        const res = await fetch(`/api/comments/${id}`, { method: "DELETE" }).catch(() => null);
        if (res?.ok) remove(id);
        else setError("Não foi possível excluir o comentário.");
    }

    return (
        <section aria-label="Comentários" className="mt-10 border-t border-neutral-100 pt-8 dark:border-neutral-800">
            <h3 className="mb-4 flex items-center gap-2 font-semibold text-neutral-800 dark:text-neutral-200">
                <MessageSquare className="h-5 w-5 text-blue-600" />
                Comentários
            </h3>

            <ul className="flex flex-col gap-4">
                {comments?.map((comment) => (
                    <li key={comment.id} className="group flex gap-3">
                        <Avatar name={comment.author?.name ?? "?"} src={comment.author?.avatar} color={comment.author?.avatarColor} />
                        <div className="min-w-0 flex-1">
                            <p className="text-sm">
                                <span className="font-medium">{comment.author?.name ?? "Conta excluída"}</span>
                                <span className="ml-2 text-xs text-neutral-400">
                                    {new Date(comment.createdAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
                                </span>
                            </p>
                            <p className="whitespace-pre-wrap break-words text-sm text-neutral-700 dark:text-neutral-300">
                                <CommentBody body={comment.body} mentions={comment.mentions.map((m) => m.user.name)} />
                            </p>
                        </div>
                        {(comment.author?.id === currentUserId || canModerate) && (
                            <button
                                onClick={() => deleteComment(comment.id)}
                                aria-label="Excluir comentário"
                                className="h-fit rounded p-1 text-neutral-300 opacity-0 hover:text-red-500 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"
                            >
                                <Trash2 className="h-4 w-4" />
                            </button>
                        )}
                    </li>
                ))}
            </ul>

            {comments?.length === 0 && <p className="text-sm text-neutral-400">Nenhum comentário ainda.</p>}
            {failed && <p role="alert" className="mt-3 text-sm text-red-500">Não foi possível carregar os comentários.</p>}
            {error && <p role="alert" className="mt-3 text-sm text-red-500">{error}</p>}

            {canComment && <CommentForm members={members.filter((m) => m.id !== currentUserId)} onSubmit={addComment} />}
        </section>
    );
}

/** Destaca os "@Nome" das pessoas mencionadas. */
function CommentBody({ body, mentions }: { body: string; mentions: string[] }) {
    if (mentions.length === 0) return body;
    // Nomes mais longos primeiro, para "@Ana Paula" não virar "@Ana" + " Paula".
    const names = [...mentions].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    return body.split(new RegExp(`(@(?:${names.join("|")}))`)).map((part, i) =>
        i % 2 === 1 ? <span key={i} className="font-medium text-blue-600 dark:text-blue-400">{part}</span> : part
    );
}

function CommentForm({ members, onSubmit }: { members: Member[]; onSubmit: (body: string, mentionIds: string[]) => Promise<boolean> }) {
    const [text, setText] = useState("");
    const [mentioned, setMentioned] = useState<Member[]>([]);
    const [query, setQuery] = useState<string | null>(null);
    const [selected, setSelected] = useState(0);
    const [sending, setSending] = useState(false);
    const boxRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);

    const suggestions = query === null
        ? []
        : members.filter((m) => m.name.toLowerCase().includes(query.toLowerCase())).slice(0, 6);

    function onChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
        const { value, selectionStart } = e.target;
        setText(value);
        // "@" no começo ou depois de um espaço, para não disparar em e-mails.
        setQuery(value.slice(0, selectionStart).match(/(?:^|\s)@([^\s@]*)$/)?.[1] ?? null);
        setSelected(0);
    }

    function mention(member: Member) {
        const input = inputRef.current;
        if (!input) return;
        const caret = input.selectionStart;
        const start = text.lastIndexOf("@", caret - 1);
        const before = `${text.slice(0, start)}@${member.name} `;
        // O texto entra na tela já, para o cursor ir ao lugar antes da próxima tecla. Deixar para depois
        // embaralhava as letras de quem digita rápido.
        flushSync(() => {
            setText(before + text.slice(caret));
            setMentioned((prev) => [...prev, member]);
            setQuery(null);
        });
        input.focus();
        input.setSelectionRange(before.length, before.length);
    }

    async function submit() {
        if (!text.trim() || sending) return;
        setSending(true);
        const ids = mentioned.filter((m) => text.includes(`@${m.name}`)).map((m) => m.id);
        if (await onSubmit(text, ids)) {
            setText("");
            setMentioned([]);
            setQuery(null);
        }
        setSending(false);
    }

    function onKeyDown(e: React.KeyboardEvent) {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            submit();
        } else if (suggestions.length > 0) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const step = e.key === "ArrowDown" ? 1 : -1;
                setSelected((s) => (s + step + suggestions.length) % suggestions.length);
            } else if (e.key === "Enter" || e.key === "Tab") {
                e.preventDefault();
                mention(suggestions[selected]);
            }
        }
    }

    return (
        <div className="mt-6">
            <div ref={boxRef}>
                <textarea
                    ref={inputRef}
                    value={text}
                    onChange={onChange}
                    onKeyDown={onKeyDown}
                    rows={3}
                    aria-label="Novo comentário"
                    placeholder="Escreva um comentário. Use @ para mencionar alguém."
                    className="block w-full resize-y rounded-lg border border-neutral-200 bg-transparent px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-neutral-700"
                />
            </div>

            {suggestions.length > 0 && (
                <Popover anchorRef={boxRef} onClose={() => setQuery(null)} className="w-60 p-1">
                    {suggestions.map((member, i) => (
                        <button
                            key={member.id}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => mention(member)}
                            className={clsx(
                                "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm",
                                i === selected ? "bg-blue-50 dark:bg-blue-950" : "hover:bg-neutral-100 dark:hover:bg-neutral-800"
                            )}
                        >
                            <Avatar name={member.name} color={member.avatarColor} size="sm" />
                            <span className="truncate">{member.name}</span>
                        </button>
                    ))}
                </Popover>
            )}

            <div className="mt-2 flex justify-end">
                <Button size="sm" onClick={submit} loading={sending} disabled={!text.trim()}>
                    Comentar
                </Button>
            </div>
        </div>
    );
}
