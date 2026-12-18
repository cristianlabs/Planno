import { refuseCron } from "@/lib/cron";
import { deleteExpiredWorkspaces } from "@/lib/delete-workspace";
import { reportError } from "@/lib/error-alerts";

export const maxDuration = 60;

/** Uma vez por dia, apaga os workspaces em que o prazo para desistir da exclusão acabou. */
export async function GET(req: Request) {
    const refused = refuseCron(req, "os workspaces excluídos não foram apagados");
    if (refused) return refused;
    const { deleted, errors } = await deleteExpiredWorkspaces();
    for (const e of errors) {
        console.error("Falha ao apagar um workspace:", e);
        await reportError(e, { where: "apagar um workspace excluído" });
    }
    return Response.json({ deleted, failed: errors.length });
}
