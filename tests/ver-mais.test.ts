import { describe, expect, it } from "vitest";
import { splitColumn } from "@/lib/cards";

const ids = ["a", "b", "c", "d", "e"];
const split = (limit: number, ...keep: string[]) => splitColumn(ids, limit, new Set(keep));

describe("cards à vista em cada coluna", () => {
    it("mostra todos, sem Ver mais, quando cabem no limite", () => {
        expect(split(5)).toEqual({ top: ids, bottom: [], hidden: 0 });
        expect(splitColumn([], 5, new Set())).toEqual({ top: [], bottom: [], hidden: 0 });
    });

    it("mostra os primeiros e conta os ocultos", () => {
        expect(split(2)).toEqual({ top: ["a", "b"], bottom: [], hidden: 3 });
    });

    it("um card criado no fim aparece depois dos ocultos", () => {
        expect(split(2, "e")).toEqual({ top: ["a", "b"], bottom: ["e"], hidden: 2 });
    });

    it("um card arrastado para o meio não esconde nenhum dos que já estavam à vista", () => {
        expect(split(2, "b")).toEqual({ top: ["a", "b", "c"], bottom: [], hidden: 2 });
        expect(split(2, "c")).toEqual({ top: ["a", "b", "c"], bottom: [], hidden: 2 });
    });
});
