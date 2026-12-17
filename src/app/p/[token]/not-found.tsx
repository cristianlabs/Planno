import { MessageScreen } from "@/components/ui/MessageScreen";

export default function PublicPageNotFound() {
    return (
        <MessageScreen
            fullScreen
            title="Este link não está disponível"
            text="A página pode ter saído do ar, ou o endereço está incompleto. Peça um novo link a quem enviou."
        />
    );
}
