import { requireAuth } from "@/lib/auth";
import { handler, badRequest, intParam } from "@/lib/route";
import { recordAudit } from "@/repositories/admin.repo";
import { collectRchReport } from "@/reports/data/rch";
import { renderRch4Card } from "@/reports/pdf/rch";
import { pdfFilename, pdfResponse } from "@/reports/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handler(async (ctx) => {
  const user = await requireAuth(ctx.req);
  const requestId = intParam(new URL(ctx.req.url).searchParams.get("id"));
  if (requestId === null || requestId <= 0) {
    throw badRequest("Select an MCH Clinic request before generating the RCH4 card.");
  }
  const data = await collectRchReport(user, requestId);
  const buffer = await renderRch4Card(data);
  await recordAudit(user.id, "report.rch4", "rch_request", String(requestId));
  return pdfResponse(
    buffer,
    pdfFilename({
      report: "RCH4 Card",
      subject: data.card.a.fullName || data.patient.name,
      period: data.card.a.ancNumber || data.request.reference,
    })
  );
});
