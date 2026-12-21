import { describe, expect, it } from "vitest";
import { beatsFor } from "@/components/useLiveCheck";

const MIN = 60_000;

describe("ritmo das perguntas ao vivo", () => {
    it("no primeiro minuto sem mudança, cada parte pergunta no seu ritmo", () => {
        expect(beatsFor(1, 0)).toBe(1);
        expect(beatsFor(2, 59_999)).toBe(2);
        expect(beatsFor(4, 30_000)).toBe(4);
    });

    it("depois de 1 minuto sem mudança, ninguém pergunta mais que a cada 6 segundos", () => {
        expect(beatsFor(1, MIN)).toBe(2);
        expect(beatsFor(2, 2 * MIN)).toBe(2);
        expect(beatsFor(4, 2 * MIN)).toBe(4);
    });

    it("depois de 3 minutos sem mudança, a cada 12 segundos", () => {
        expect(beatsFor(1, 3 * MIN)).toBe(4);
        expect(beatsFor(2, 10 * MIN)).toBe(4);
        expect(beatsFor(4, 10 * MIN)).toBe(4);
    });

    it("as partes continuam perguntando juntas: os ritmos dividem uns aos outros", () => {
        for (const quiet of [0, MIN, 3 * MIN]) {
            const all = [1, 2, 4].map((b) => beatsFor(b, quiet));
            const slowest = Math.max(...all);
            all.forEach((b) => expect(slowest % b).toBe(0));
        }
    });
});
