import nodemailer from "nodemailer";

interface Mail {
    to: string;
    subject: string;
    text: string;
    /** Versão formatada. Quem não lê HTML recebe o texto. */
    html?: string;
}

export async function sendMail({ to, subject, text, html }: Mail) {
    const url = process.env.SMTP_URL;
    if (!url) {
        if (process.env.NODE_ENV === "production") throw new Error("SMTP_URL não configurado");
        console.log(`[e-mail não enviado: SMTP_URL vazio]\nPara: ${to}\nAssunto: ${subject}\n\n${text}`);
        return;
    }
    await nodemailer.createTransport(url).sendMail({ from: process.env.EMAIL_FROM, to, subject, text, html });
}
