import { HomeLink, MessageScreen } from "@/components/ui/MessageScreen";

/** Não diz se a página existe: pode ser de um workspace do qual a pessoa não participa. */
export default function DashboardNotFound() {
    return (
        <MessageScreen
            title="Página não encontrada"
            text="Ela pode ter sido excluída, ou você não tem acesso ao workspace dela."
        >
            <HomeLink primary />
        </MessageScreen>
    );
}
