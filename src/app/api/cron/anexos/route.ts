import { tidyFiles } from "@/lib/attachment-files";
import { refuseCron } from "@/lib/cron";
import { reportError } from "@/lib/error-alerts";

export const maxDuration = 60;

/** Deixa folga para terminar o arquivo que estiver no meio. */
const WORK_MS = 35_000;

/**
 * Uma vez por dia: move para o armazenamento os anexos que ainda estão no banco e apaga os arquivos
 * sem uso há um mês. Com muitos anexos, pode ser chamada várias vezes seguidas até `inDatabase` ser 0.
 */
export async function GET(req: Request) {
    const refused = refuseCron(req, "os anexos não foram movidos nem limpos");
    if (refused) return refused;
    try {
        const result = await tidyFiles(WORK_MS);
        console.log("Anexos:", result);
        return Response.json(result);
    } catch (e) {
        console.error("Falha ao cuidar dos anexos:", e);
        await reportError(e, { where: "mover ou limpar os anexos" });
        return Response.json({ error: "Falhou. O motivo está no log do servidor." }, { status: 500 });
    }
}
