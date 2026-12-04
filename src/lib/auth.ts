import NextAuth from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcrypt";
import {prisma} from "@/lib/prisma";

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
            if(!credentials?.email || !credentials?.password) return null;
            const user = await prisma.user.findUnique({
                where: {email: credentials.email as string},
            });
            if(!user) return null;
            const valid = await bcrypt.compare(
                credentials.password as string,
                user.password
            );
            if(!valid) return null;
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