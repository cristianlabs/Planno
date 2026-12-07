import Link from "next/link";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { hashToken } from "@/lib/token";
import { InviteAnswer } from "@/components/invites/InviteAnswer";

// O endereço contém o código do convite: não o repassa a outros sites.
export const metadata = { title: "Convite — Litto Planno", referrer: "no-referrer" as const };

const NOTE = "mb-4 rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-800 dark:bg-blue-950 dark:text-blue-300";
const LINK = "flex w-full items-center justify-center rounded-lg px-4 py-2 text-sm font-medium";

/**
 * Página do link do convite. Mostra o mesmo para quem tem e para quem não tem conta: quem só tem o
 * link, como quem convidou, não descobre se o e-mail já está cadastrado.
 */
export default async function ConvitePage({ params }: { params: Promise<{ token: string }> }) {
    const { token } = await params;
    const [invite, session] = await Promise.all([
        prisma.invite.findFirst({
            where: { tokenHash: hashToken(token), expiresAt: { gt: new Date() } },
            select: { id: true, email: true, workspace: { select: { name: true } } },
        }),
        auth(),
    ]);

    if (!invite) {
        return (
            <>
                <h2 className="mb-4 text-xl font-semibold text-neutral-900 dark:text-neutral-100">Convite</h2>
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                    Este convite expirou, já foi usado ou foi cancelado. Peça um novo a quem convidou você.
                </p>
            </>
        );
    }

    const title = (
        <h2 className="mb-4 text-xl font-semibold text-neutral-900 dark:text-neutral-100">
            Convite para &quot;{invite.workspace.name}&quot;
        </h2>
    );
    const back = encodeURIComponent(`/convite/${token}`);

    if (!session?.user) {
        return (
            <>
                {title}
                <p className={NOTE}>O convite foi enviado para {invite.email}.</p>
                <div className="flex flex-col gap-2">
                    <Link href={`/login?voltar=${back}`} className={`${LINK} bg-blue-600 text-white hover:bg-blue-700`}>
                        Já tenho conta: entrar
                    </Link>
                    <Link href={`/cadastro?convite=${encodeURIComponent(token)}`} className={`${LINK} border border-neutral-200 text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800`}>
                        Criar conta
                    </Link>
                </div>
            </>
        );
    }

    if (session.user.email?.toLowerCase() !== invite.email) {
        return (
            <>
                {title}
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                    Este convite é para {invite.email}, mas você entrou como {session.user.email}. Saia e entre com a conta
                    certa para aceitar.
                </p>
                <Link href="/api/auth/signout" className="mt-4 block text-sm font-medium text-blue-600 hover:underline">
                    Sair
                </Link>
            </>
        );
    }

    return (
        <>
            {title}
            <p className={NOTE}>Aceite para ver as páginas e os quadros desse workspace.</p>
            <InviteAnswer inviteId={invite.id} />
        </>
    );
}
