"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { QrCode } from "@/components/ui/QrCode";

interface Props {
    enabled: boolean;
    /** Códigos de recuperação que ainda não foram usados. */
    recoveryLeft: number;
    onToggle: (enabled: boolean) => void;
}

type Step =
    | { name: "idle" }
    | { name: "password" }
    | { name: "scan"; secret: string; uri: string }
    | { name: "codes"; codes: string[] }
    | { name: "change"; action: "off" | "renew" };

async function request(method: string, path: string, body: object) {
    const res = await fetch(`/api/two-factor${path}`, {
        method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    return res?.ok && data ? { data } : { error: (data?.error as string) ?? "Não foi possível concluir. Tente de novo." };
}

/** Login em duas etapas, na aba Segurança do Perfil: ligar, guardar os códigos de recuperação e desligar. */
export function TwoFactorCard({ enabled: initialEnabled, recoveryLeft, onToggle }: Props) {
    const [enabled, setEnabled] = useState(initialEnabled);
    const [left, setLeft] = useState(recoveryLeft);
    const [step, setStep] = useState<Step>({ name: "idle" });
    const [password, setPassword] = useState("");
    const [code, setCode] = useState("");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [copied, setCopied] = useState(false);

    function go(next: Step) {
        setStep(next);
        setPassword("");
        setCode("");
        setError("");
        setCopied(false);
    }

    function showCodes(codes: string[]) {
        setEnabled(true);
        onToggle(true);
        setLeft(codes.length);
        go({ name: "codes", codes });
    }

    async function submit(e: React.FormEvent) {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        setError("");
        if (step.name === "password") {
            const { data, error } = await request("POST", "", { password });
            if (data) go({ name: "scan", ...data });
            else setError(error!);
        } else if (step.name === "scan") {
            const { data, error } = await request("PUT", "", { code });
            if (data) showCodes(data.recoveryCodes);
            else setError(error!);
        } else if (step.name === "change") {
            const off = step.action === "off";
            const { data, error } = await request(off ? "DELETE" : "POST", off ? "" : "/recovery", { password, code });
            if (!data) setError(error!);
            else if (off) {
                setEnabled(false);
                onToggle(false);
                go({ name: "idle" });
            } else showCodes(data.recoveryCodes);
        }
        setBusy(false);
    }

    const passwordField = (
        <Input label="Sua senha" id="two-factor-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
    );
    const buttons = (label: string, danger = false) => (
        <div className="flex gap-2">
            <Button type="submit" loading={busy} variant={danger ? "danger" : "primary"}>{label}</Button>
            <Button type="button" variant="ghost" onClick={() => go({ name: "idle" })}>Cancelar</Button>
        </div>
    );
    const problem = error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-400">{error}</p>
    );

    return (
        <div className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
            <div className="mb-1 flex items-center gap-2">
                <h3 className="font-semibold text-neutral-800 dark:text-neutral-200">Login em duas etapas</h3>
                {enabled && <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700 dark:bg-green-950/40 dark:text-green-400">Ligado</span>}
            </div>
            <p className="mb-4 text-sm text-neutral-500">
                Além da senha, o login pede um código do seu celular. Quem descobrir sua senha não consegue entrar só com ela.
            </p>

            {step.name === "idle" && !enabled && <Button onClick={() => go({ name: "password" })}>Ligar</Button>}

            {step.name === "idle" && enabled && (
                <div className="flex flex-col gap-3">
                    <p className={left <= 2 ? "text-sm text-amber-700 dark:text-amber-400" : "text-sm text-neutral-500"}>
                        Códigos de recuperação restantes: {left}.{left <= 2 && " Gere novos para não ficar sem acesso se perder o celular."}
                    </p>
                    <div className="flex flex-wrap gap-2">
                        <Button variant="outline" onClick={() => go({ name: "change", action: "renew" })}>Gerar novos códigos</Button>
                        <Button variant="ghost" onClick={() => go({ name: "change", action: "off" })}>Desligar</Button>
                    </div>
                </div>
            )}

            {step.name === "password" && (
                <form onSubmit={submit} className="flex max-w-sm flex-col gap-4">
                    {passwordField}
                    {problem}
                    {buttons("Continuar")}
                </form>
            )}

            {step.name === "scan" && (
                <form onSubmit={submit} className="flex flex-col gap-4 text-sm text-neutral-700 dark:text-neutral-300">
                    <p>1. No celular, abra um aplicativo autenticador, como Google Authenticator, Microsoft Authenticator ou 1Password, e leia este QR code:</p>
                    <QrCode text={step.uri} label="QR code para o aplicativo autenticador" />
                    <div>
                        <p>Está no próprio celular ou não consegue ler? Digite esta chave no aplicativo:</p>
                        <code className="mt-1 block break-all font-mono text-neutral-900 select-all dark:text-neutral-100">{step.secret.match(/.{4}/g)!.join(" ")}</code>
                    </div>
                    <div className="max-w-sm">
                        <Input label="2. Digite o código de 6 números que apareceu" id="two-factor-code" inputMode="numeric" autoComplete="one-time-code" required value={code} onChange={(e) => setCode(e.target.value)} />
                    </div>
                    {problem}
                    {buttons("Ligar")}
                </form>
            )}

            {step.name === "codes" && (
                <div className="flex flex-col gap-4 text-sm text-neutral-700 dark:text-neutral-300">
                    <p role="status">
                        <strong>Guarde estes códigos de recuperação.</strong> Se você perder o celular, cada um deles serve para entrar uma vez.
                        Eles não aparecem de novo. Não guarde só no celular.
                    </p>
                    <ul className="grid max-w-md grid-cols-1 gap-1 rounded-lg bg-neutral-50 p-3 font-mono text-neutral-900 sm:grid-cols-2 dark:bg-neutral-800 dark:text-neutral-100">
                        {step.codes.map((c) => <li key={c}>{c}</li>)}
                    </ul>
                    <div className="flex gap-2">
                        <Button
                            variant="outline"
                            onClick={() => navigator.clipboard.writeText(step.codes.join("\n")).then(() => setCopied(true), () => alert("Não foi possível copiar. Selecione os códigos e copie."))}
                        >
                            {copied ? "Copiados" : "Copiar"}
                        </Button>
                        <Button onClick={() => go({ name: "idle" })}>Já guardei</Button>
                    </div>
                </div>
            )}

            {step.name === "change" && (
                <form onSubmit={submit} className="flex max-w-sm flex-col gap-4">
                    <p className="text-sm text-neutral-700 dark:text-neutral-300">
                        {step.action === "off" ? "Para desligar, confirme que é você." : "Os códigos de recuperação anteriores deixam de valer."}
                    </p>
                    {passwordField}
                    <Input label="Código do aplicativo ou de recuperação" id="two-factor-code" autoComplete="one-time-code" autoCapitalize="none" required value={code} onChange={(e) => setCode(e.target.value)} />
                    {problem}
                    {step.action === "off" ? buttons("Desligar", true) : buttons("Gerar novos códigos")}
                </form>
            )}
        </div>
    );
}
