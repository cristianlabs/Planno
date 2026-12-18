import { refuseCron } from "@/lib/cron";
import { deleteExpiredWorkspaces } from "@/lib/delete-workspace";
import { reportError } from "@/lib/error-alerts";
import { deleteOldNotifications } from "@/lib/old-notifications";
import { deleteIdleSessions } from "@/lib/sessions";

export const maxDuration = 60;

/**
 * Uma vez por dia, apaga os workspaces em que o prazo para desistir da exclusão acabou, as sessões sem
 * uso há 30 dias e os avisos antigos do sino.
 */
export async function GET(req: Request) {
    const refused = refuseCron(req, "os workspaces excluídos não foram apagados");
    if (refused) return refused;
    const sessions = await deleteIdleSessions();
    const notifications = await deleteOldNotifications();
    const { deleted, errors } = await deleteExpiredWorkspaces();
    for (const e of errors) {
        console.error("Falha ao apagar um workspace:", e);
        await reportError(e, { where: "apagar um workspace excluído" });
    }
    return Response.json({ deleted, failed: errors.length, sessions, notifications });
}
