import { beforeEach, describe, expect, it } from "vitest";
import { checkLogin } from "@/lib/login";
import { makeUser, PASSWORD } from "./helpers";

const OFFICE = "200.1.1.1";
let ana: Awaited<ReturnType<typeof makeUser>>;

const login = (email: string, password: string, address = OFFICE) => checkLogin({ email, password }, address);
const enters = async (email: string, address = OFFICE) => (await login(email, PASSWORD, address)).user !== null;
const wrong = (email: string, address = OFFICE) => login(email, "Errada123", address);

beforeEach(async () => {
    ana = await makeUser("Ana");
});

describe("limite de tentativas de login", () => {
    it("um escritório inteiro entra pela mesma internet, sem esbarrar no limite", async () => {
        const team = await Promise.all(Array.from({ length: 60 }, (_, i) => makeUser(`Pessoa ${i}`)));
        for (const { user } of team) expect(await enters(user.email)).toBe(true);
        // E entra de novo depois, como num dia de trabalho com várias abas e aparelhos.
        for (const { user } of team.slice(0, 10)) expect(await enters(user.email)).toBe(true);
    });

    it("10 senhas erradas bloqueiam a conta naquele lugar, mesmo com a senha certa depois", async () => {
        for (let i = 0; i < 10; i++) expect((await wrong(ana.user.email)).problem).toBeUndefined();
        expect((await wrong(ana.user.email)).problem).toBe("too_many_attempts");
        expect((await login(ana.user.email, PASSWORD)).problem).toBe("too_many_attempts");
        // De outro lugar, a dona da conta continua entrando.
        expect(await enters(ana.user.email, "177.2.2.2")).toBe(true);
    });

    it("acertar a senha esquece os erros da própria conta", async () => {
        for (let i = 0; i < 9; i++) await wrong(ana.user.email);
        expect(await enters(ana.user.email)).toBe(true);
        for (let i = 0; i < 9; i++) await wrong(ana.user.email);
        expect(await enters(ana.user.email)).toBe(true);
    });

    it("quem testa muitos e-mails é bloqueado depois de 50 erros, e entrar com uma conta própria não zera isso", async () => {
        const others = await Promise.all(Array.from({ length: 7 }, (_, i) => makeUser(`Alvo ${i}`)));
        let errors = 0;
        for (const { user } of others) {
            for (let i = 0; i < 8 && errors < 49; i++, errors++) expect((await wrong(user.email)).problem).toBeUndefined();
        }
        expect(errors).toBe(49);
        // A conta do próprio atacante entra e sai à vontade, mas cada entrada não apaga erro nenhum.
        for (let i = 0; i < 5; i++) expect(await enters(ana.user.email)).toBe(true);
        expect((await wrong(others[6].user.email)).problem).toBeUndefined(); // 50º erro
        expect((await wrong(others[6].user.email)).problem).toBe("too_many_attempts");
        expect((await login(ana.user.email, PASSWORD)).problem).toBe("too_many_attempts");
        // Outro lugar não é afetado.
        expect(await enters(others[0].user.email, "177.2.2.2")).toBe(true);
    });
});
