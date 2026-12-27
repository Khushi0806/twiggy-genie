import type { NextRequest } from "next/server";
import { forwardJson, sessionToken, unauthorized } from "../../../../_lib/backend";

type Context = { params: Promise<{ previewId: string }> };

export async function POST(request: NextRequest, context: Context) {
  const token = sessionToken(request);
  if (!token) return unauthorized();
  const { previewId } = await context.params;
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(previewId)) return Response.json({ error: "Invalid preview ID" }, { status: 400 });
  return forwardJson(`/api/orders/previews/${encodeURIComponent(previewId)}/place`, token, { method: "POST" });
}
