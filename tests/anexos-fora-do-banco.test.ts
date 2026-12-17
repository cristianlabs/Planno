import { existsSync } from "node:fs";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as attachment from "@/app/api/attachments/[attachmentId]/route";
import * as attachments from "@/app/api/pages/[pageId]/attachments/route";
import * as cron from "@/app/api/cron/anexos/route";
import * as duplicate from "@/app/api/databases/[dbId]/rows/[rowId]/duplicate/route";
import * as publicFile from "@/app/api/public/[token]/attachments/[attachmentId]/route";
import * as trash from "@/app/api/databases/[dbId]/rows/[rowId]/trash/route";
import { KEEP_UNUSED_DAYS, tidyFiles } from "@/lib/attachment-files";
import { prisma } from "@/lib/prisma";
import { storeAt } from "@/lib/storage";
import { call, flushAfter, loginAs, makeBoard, makeUser } from "./helpers";
import { state } from "./state";

// Para rodar contra um serviço de verdade: S3_ENDPOINT=... S3_TESTE_BUCKET=... S3_ACCESS_KEY_ID=... S3_SECRET_ACCESS_KEY=... npm test -- anexos
const REAL_BUCKET = process.env.S3_TESTE_BUCKET;

let folder: string;
let server: Server;
const inBucket = new Map<string, Buffer>();

beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), "planno-anexos-"));
    server = createServer(async (req, res) => {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk);
        const fail = (status: number, code: string) => res.writeHead(status).end(`<Error><Code>${code}</Code></Error>`);
        const [, bucket, ...key] = req.url!.split("/");
        if (!req.headers.authorization?.startsWith("AWS4-HMAC-SHA256 Credential=chave/")) return fail(403, "AccessDenied");
        if (bucket !== "planno") return fail(404, "NoSuchBucket");
        const name = key.join("/");
        if (req.method === "PUT") inBucket.set(name, Buffer.concat(chunks));
        else if (req.method === "DELETE") inBucket.delete(name);
        else if (!inBucket.has(name)) return fail(404, "NoSuchKey");
        res.writeHead(200).end(req.method === "GET" ? inBucket.get(name) : undefined);
    }).listen(0, "127.0.0.1");
    await new Promise((done) => server.once("listening", done));
});
afterAll(async () => {
    server.close();
    await rm(folder, { recursive: true, force: true });
});

const usePlace = (place: string) => {
    if (place === "DISK") return void vi.stubEnv("ATTACHMENTS_DIR", folder);
    vi.stubEnv("S3_BUCKET", REAL_BUCKET ?? "planno");
    if (REAL_BUCKET) return;
    vi.stubEnv("S3_ENDPOINT", `http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
    vi.stubEnv("S3_ACCESS_KEY_ID", "chave");
    vi.stubEnv("S3_SECRET_ACCESS_KEY", "segredo");
};

const CONTENT = new Uint8Array(1000).map((_, i) => i % 256);
const days = (n: number) => new Date(Date.now() + n * 24 * 60 * 60 * 1000);

let ana: Awaited<ReturnType<typeof makeUser>>;
let board: Awaited<ReturnType<typeof makeBoard>>;
beforeEach(async () => {
    ana = await makeUser("Ana");
    board = await makeBoard(ana.workspace.id, ana.user, 1);
    loginAs(ana.user);
    vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

async function upload(rowId?: string) {
    const body = new FormData();
    body.set("file", new File([CONTENT], "relatório.pdf", { type: "application/pdf" }));
    if (rowId) body.set("rowId", rowId);
    const res = await attachments.POST(new Request("http://localhost/api", { method: "POST", body }), { params: Promise.resolve({ pageId: board.page.id }) });
    expect(res.status).toBe(201);
    return (await res.json()).id as string;
}
const open = (attachmentId: string) => attachment.GET(new Request("http://localhost"), { params: Promise.resolve({ attachmentId }) });
const bytes = async (id: string) => new Uint8Array(await (await open(id)).arrayBuffer());
const saved = (id: string) => prisma.attachment.findUniqueOrThrow({ where: { id }, include: { file: true } });
const card = () => ({ dbId: board.db.id, rowId: board.rows[0].id });

describe.each(["DISK", "S3"])("guardado em %s", (place) => {
    beforeEach(() => usePlace(place));

    it("guarda fora do banco e entrega igual, só a quem pode ver", async () => {
        const id = await upload(card().rowId);
        const record = await saved(id);
        expect(record.data).toBeNull();
        expect(record.file!.place).toBe(place);
        expect(record.fileKey).not.toContain("relat");

        const res = await open(id);
        expect(res.headers.get("content-disposition")).toBe("attachment; filename*=UTF-8''relat%C3%B3rio.pdf");
        expect(new Uint8Array(await res.arrayBuffer())).toEqual(CONTENT);

        loginAs((await makeUser("Bia")).user);
        expect((await open(id)).status).toBe(404);
    });

    it("sai pelo link público quando está no texto da página", async () => {
        const id = await upload();
        await prisma.page.update({
            where: { id: board.page.id },
            data: {
                shareToken: "TOK",
                blocks: { create: { type: "TEXT", order: 0, content: { type: "doc", content: [{ type: "image", attrs: { src: `/api/attachments/${id}` } }] } } },
            },
        });
        loginAs(null);
        const res = await publicFile.GET(new Request("http://localhost"), { params: Promise.resolve({ token: "TOK", attachmentId: id }) });
        expect(res.status).toBe(200);
        expect(new Uint8Array(await res.arrayBuffer())).toEqual(CONTENT);
    });

    it("a cópia do card usa o mesmo arquivo, que só é apagado um mês depois de ninguém mais usar", async () => {
        const id = await upload(card().rowId);
        const key = (await saved(id)).fileKey!;
        const copy = (await call(duplicate.POST, { params: card() })).json;
        const copied = await prisma.attachment.findFirstOrThrow({ where: { rowId: copy.id } });
        expect(copied.fileKey).toBe(key);

        // Um anexo removido na mão, e o outro junto com o card apagado de vez.
        await call(attachment.DELETE, { method: "DELETE", params: { attachmentId: id } });
        await tidyFiles(60_000, days(2));
        expect(await bytes(copied.id)).toEqual(CONTENT);
        await prisma.databaseRow.update({ where: { id: copy.id }, data: { deletedAt: new Date() } });
        expect((await call(trash.DELETE, { method: "DELETE", params: { dbId: board.db.id, rowId: copy.id } })).status).toBe(200);

        expect((await tidyFiles(60_000)).deleted).toBe(0);
        await tidyFiles(60_000, days(2));
        expect((await tidyFiles(60_000, days(1 + KEEP_UNUSED_DAYS))).deleted).toBe(0);
        expect(await storeAt(place).get(key)).toEqual(CONTENT);
        expect((await tidyFiles(60_000, days(3 + KEEP_UNUSED_DAYS))).deleted).toBe(1);
        expect(await storeAt(place).get(key)).toBeNull();
        expect(await prisma.storedFile.count()).toBe(0);
    });

    it("um arquivo que volta a ser usado não é apagado", async () => {
        const id = await upload();
        await prisma.storedFile.updateMany({ data: { unusedSince: days(-90) } });
        expect((await tidyFiles(60_000)).deleted).toBe(0);
        expect((await saved(id)).file!.unusedSince).toBeNull();
        expect(await bytes(id)).toEqual(CONTENT);
    });

    it("a rotina diária move os que estavam no banco", async () => {
        vi.unstubAllEnvs();
        const old = await upload(card().rowId);
        expect((await saved(old)).data).not.toBeNull();
        expect((await tidyFiles(60_000)).inDatabase).toBe(1);

        usePlace(place);
        vi.stubEnv("CRON_SECRET", "segredo");
        expect((await cron.GET(new Request("http://localhost"))).status).toBe(401);
        const res = await cron.GET(new Request("http://localhost", { headers: { authorization: "Bearer segredo" } }));
        expect(await res.json()).toEqual({ moved: 1, inDatabase: 0, deleted: 0 });
        expect(await saved(old)).toMatchObject({ data: null, file: { place } });
        expect(await bytes(old)).toEqual(CONTENT);
    });

    it("arquivo que sumiu do armazenamento mostra erro e avisa", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        vi.stubEnv("ERROR_EMAIL", "ti@litto.test");
        const id = await upload();
        await storeAt(place).delete((await saved(id)).fileKey!);
        expect((await open(id)).status).toBe(502);
        await flushAfter();
        expect(state.mails).toHaveLength(1);
    });
});

it("com o armazenamento fora do ar, o envio dá certo e fica no banco", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    usePlace("S3");
    vi.stubEnv("S3_BUCKET", "nao-existe");
    const id = await upload();
    expect(Buffer.from((await saved(id)).data!)).toEqual(Buffer.from(CONTENT));
    expect(await bytes(id)).toEqual(CONTENT);
    expect(String(log.mock.calls[0][1])).toContain("PUT 404 NoSuchBucket");
});

it("sem tempo, a rotina para e deixa o resto para a próxima vez", async () => {
    await upload();
    usePlace("DISK");
    expect(await tidyFiles(-1)).toEqual({ moved: 0, inDatabase: 1, deleted: 0 });
});

it("no disco, não deixa arquivo pela metade", async () => {
    usePlace("DISK");
    const { fileKey } = await saved(await upload());
    expect(existsSync(join(folder, fileKey!))).toBe(true);
    const files = await readdir(folder, { recursive: true });
    expect(files.filter((name) => name.endsWith(".parcial"))).toEqual([]);
});
