import NextAuth, {CredentialsSignin} from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcrypt";
import {allowAttempt, clearAttempts, clientAddress} from "@/lib/login-attempts";
import {prisma} from "@/lib/prisma";
import {loginSchema} from "@/lib/validations/auth";

class TooManyAttempts extends CredentialsSignin {
    code = "too_many_attempts";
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
        },
        async authorize(credentials, request){
            const parsed = loginSchema.safeParse(credentials);
            if(!parsed.success) return null;
            const {email, password} = parsed.data;
            const address = clientAddress(request.headers);
            if(!(await allowAttempt(email, address))) throw new TooManyAttempts();
            const user = await prisma.user.findUnique({
                where: {email},
            });
            if(!user) return null;
            const valid = await bcrypt.compare(password, user.password);
            if(!valid) return null;
            await clearAttempts(email, address);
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