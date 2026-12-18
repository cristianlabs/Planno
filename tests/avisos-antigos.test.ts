import { describe, expect, it } from "vitest";
import { deleteOldNotifications } from "@/lib/old-notifications";
import { prisma } from "@/lib/prisma";
import { makeUser } from "./helpers";

describe("avisos antigos do sino", () => {
    it("apaga os lidos depois de 30 dias e os não lidos depois de 90", async () => {
        const { user } = await makeUser("Ana");
        const now = new Date("2026-12-18T12:00:00Z");
        const daysAgo = (n: number) => new Date(now.getTime() - n * 24 * 60 * 60 * 1000);
        const make = (body: string, read: boolean, days: number) =>
            prisma.notification.create({ data: { userId: user.id, type: "MENTION", read, data: { body }, createdAt: daysAgo(days) } });
        await make("lido recente", true, 29);
        await make("lido antigo", true, 31);
        await make("não lido de 2 meses", false, 60);
        await make("não lido antigo", false, 91);

        expect(await deleteOldNotifications(now)).toBe(2);
        const left = await prisma.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } });
        expect(left.map((n) => (n.data as { body: string }).body)).toEqual(["lido recente", "não lido de 2 meses"]);
    });
});
