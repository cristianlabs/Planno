import NextAuth, {CredentialsSignin} from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import {checkLogin, type LoginProblem} from "@/lib/login";
import {clientAddress} from "@/lib/login-attempts";
import {prisma} from "@/lib/prisma";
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
    callbacks: {
        /** Confere a cada acesso se a senha mudou desde o login. Se mudou, a sessão acaba. */
        async jwt({token, user}){
            const id = (user?.id ?? token.id) as string | undefined;
            if (!id) return null;
            let current;
            try {
                current = await prisma.user.findUnique({
                    where: {id},
                    select: {sessionVersion: true, name: true, avatarColor: true},
                });
            } catch (e) {
                // Banco fora do ar por um instante: a sessão continua, senão todos seriam desconectados.
                console.error("Não foi possível conferir a sessão:", e);
                if (user) throw e;
                return token;
            }
            if (!current) return null;
            // Nome e cor do avatar acompanham o Perfil sem precisar entrar de novo.
            const profile = {name: current.name, avatarColor: current.avatarColor};
            if (user) return {...token, ...profile, id, sessionVersion: current.sessionVersion};
            // Sessões abertas antes desta conferência existir não têm versão e valem como a primeira.
            if (current.sessionVersion !== ((token.sessionVersion as number | undefined) ?? 0)) return null;
            return {...token, ...profile};
        },
        session({session, token}){
            if (token.id) session.user.id = token.id as string;
            session.user.avatarColor = (token.avatarColor as string | null | undefined) ?? null;
            return session;
        },
    },
});