import NextAuth, {CredentialsSignin} from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcrypt";
import {allowAttempt, clearAttempts} from "@/lib/login-attempts";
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
        async authorize(credentials){
            const parsed = loginSchema.safeParse(credentials);
            if(!parsed.success) return null;
            const {email, password} = parsed.data;
            if(!(await allowAttempt(email))) throw new TooManyAttempts();
            const user = await prisma.user.findUnique({
                where: {email},
            });
            if(!user) return null;
            const valid = await bcrypt.compare(password, user.password);
            if(!valid) return null;
            await clearAttempts(email);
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
        jwt({token, user}){
            if (user) token.id = user.id;
            return token;
        },
        session({session, token}){
            if (token.id) session.user.id = token.id as string;
            return session;
        },
    },
});