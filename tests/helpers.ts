import bcrypt from "bcrypt";
import type { WorkspaceRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { state } from "./state";

export const PASSWORD = "Senha1234";
const passwordHash = bcrypt.hashSync(PASSWORD, 4);

type User = { id: string; email: string; name: string };

/** Conta com o workspace pessoal dela, como o cadastro cria. */
export async function makeUser(name: string) {
    const email = `${name.toLowerCase().replace(/\W+/g, ".")}@litto.test`;
    const user = await prisma.user.create({
        data: { name, email, password: passwordHash },
        select: { id: true, email: true, name: true },
    });
    const workspace = await prisma.workspace.create({
        data: { name: `Workspace de ${name}`, ownerId: user.id, members: { create: { userId: user.id, role: "OWNER" } } },
    });
    return { user, workspace };
}

export const addMember = (workspaceId: string, user: User, role: WorkspaceRole = "MEMBER") =>
    prisma.workspaceMember.create({ data: { workspaceId, userId: user.id, role } });

export const makePage = (workspaceId: string, user: User, title = "Página") =>
    prisma.page.create({ data: { title, workspaceId, createdById: user.id } });

/** Quadro com título e Status (A fazer, Fazendo, Feito), e cards na ordem 0, 1, 2… */
export async function makeBoard(workspaceId: string, user: User, cards = 0) {
    const page = await prisma.page.create({
        data: { title: "Quadro", workspaceId, createdById: user.id, isDatabase: true },
    });
    const db = await prisma.database.create({ data: { pageId: page.id } });
    const title = await prisma.databaseProperty.create({ data: { databaseId: db.id, name: "Nome", type: "TITLE" } });
    const status = await prisma.databaseProperty.create({
        data: {
            databaseId: db.id,
            name: "Status",
            type: "SELECT",
            order: 1,
            config: {
                options: [
                    { id: "todo", name: "A fazer", color: "gray" },
                    { id: "doing", name: "Fazendo", color: "blue" },
                    { id: "done", name: "Feito", color: "green", done: true },
                ],
            },
        },
    });
    const rows = [];
    for (let i = 0; i < cards; i++) {
        rows.push(await prisma.databaseRow.create({
            data: { databaseId: db.id, order: i, values: { create: [{ propertyId: title.id, value: `Card ${i}` }] } },
        }));
    }
    return { page, db, title, status, rows };
}

export function loginAs(user: User | null, sessionId?: string) {
    state.session = user ? { user: { id: user.id, email: user.email, name: user.name }, ...(sessionId && { sessionId }) } : null;
}

/** Chama o handler de uma rota como o Next chamaria e devolve o status e o JSON. */
export async function call<P = Record<string, never>>(
    handler: (req: Request, ctx: { params: Promise<P> }) => Promise<Response>,
    { body, params = {} as P, url = "http://localhost/api", method = "POST" }: {
        body?: unknown; params?: P; url?: string; method?: string;
    } = {}
) {
    const req = new Request(url, {
        method,
        headers: { "content-type": "application/json" },
        body: body === undefined || method === "GET" ? undefined : JSON.stringify(body),
    });
    const res = await handler(req, { params: Promise.resolve(params) });
    const text = await res.text();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const json: any = text ? JSON.parse(text) : null;
    return { status: res.status, json };
}

/** Espera o que as rotas deixaram para depois da resposta, como o envio de e-mail. */
export async function flushAfter() {
    await Promise.all(state.pending.splice(0));
}

export const mails = () => state.mails;
