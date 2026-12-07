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
            const current = await prisma.user.findUnique({where: {id}, select: {sessionVersion: true}});
            if (!current) return null;
            if (user) return {...token, id, sessionVersion: current.sessionVersion};
            // Sessões abertas antes desta conferência existir não têm versão e valem como a primeira.
            if (current.sessionVersion !== ((token.sessionVersion as number | undefined) ?? 0)) return null;
            return token;
        },
        session({session, token}){
            if (token.id) session.user.id = token.id as string;
            return session;
        },
    },
});