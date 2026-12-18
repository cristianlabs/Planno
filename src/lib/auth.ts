import NextAuth, {CredentialsSignin} from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import {checkLogin, type LoginProblem} from "@/lib/login";
import {clientAddress} from "@/lib/login-attempts";
import {checkSession, endSession, startSession} from "@/lib/sessions";
import {loginSchema} from "@/lib/validations/auth";

/** A tela de login recebe o `code` e decide o que mostrar. */
class LoginRefused extends CredentialsSignin {
    constructor(problem: LoginProblem){
        super();
        this.code = problem;
    }
}

export const{
    handlers: {GET, POST},
    auth,
    signIn,
    signOut,
} = NextAuth({
    session: {strategy: "jwt"},
    pages:{
        signIn: "/login",
    },
    providers:[
        CredentialsProvider({
            name: "Credentials",
            credentials: {
                email: {label: "Email", type: "email"},
                password: {label: "Senha", type: "password"},
                code: {label: "Código", type: "text"},
        },
        async authorize(credentials, request){
            const parsed = loginSchema.safeParse(credentials);
            if(!parsed.success) return null;
            const {user, problem} = await checkLogin(parsed.data, clientAddress(request.headers));
            if(problem) throw new LoginRefused(problem);
            if(!user) return null;
            return{
                id: user.id,
                name: user.name,
                email: user.email,
                image: user.avatar,
            };
        },
    }),
    ],
    events: {
        /** Sair apaga a sessão: o cookie deixa de valer mesmo que alguém tenha guardado uma cópia. */
        async signOut(message){
            const sessionId = "token" in message ? message.token?.sessionId : undefined;
            if (typeof sessionId === "string") await endSession(sessionId);
        },
    },
    callbacks: {
        /** A cada acesso, confere se a sessão ainda existe no banco. Se não existe, a pessoa sai. */
        async jwt({token, user}){
            const id = (user?.id ?? token.id) as string | undefined;
            if (!id) return null;
            if (user) {
                const sessionId = await startSession(id);
                const profile = await checkSession(sessionId, id);
                if (!profile) return null;
                return {...token, id, sessionId, name: profile.name, avatarColor: profile.avatarColor};
            }
            // Cookies de antes das sessões no banco não têm como ser encerrados: valem como saída.
            if (typeof token.sessionId !== "string") return null;
            let profile;
            try {
                profile = await checkSession(token.sessionId, id);
            } catch (e) {
                // Banco fora do ar por um instante: a sessão continua, senão todos seriam desconectados.
                console.error("Não foi possível conferir a sessão:", e);
                return token;
            }
            if (!profile) return null;
            // Nome e cor do avatar acompanham o Perfil sem precisar entrar de novo.
            return {...token, name: profile.name, avatarColor: profile.avatarColor};
        },
        session({session, token}){
            if (token.id) session.user.id = token.id as string;
            session.user.avatarColor = (token.avatarColor as string | null | undefined) ?? null;
            if (typeof token.sessionId === "string") session.sessionId = token.sessionId;
            return session;
        },
    },
});
