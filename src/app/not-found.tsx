import { HomeLink, MessageScreen } from "@/components/ui/MessageScreen";

export const metadata = { title: "Página não encontrada — Litto Planno" };

export default function NotFound() {
    return (
        <MessageScreen
            fullScreen
            title="Página não encontrada"
            text="O endereço pode estar errado, ou a página não existe mais."
        >
            <HomeLink primary />
        </MessageScreen>
    );
}
