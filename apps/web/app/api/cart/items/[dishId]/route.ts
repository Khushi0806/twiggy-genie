import type { NextRequest } from "next/server";
import { forwardJson, sessionToken, unauthorized } from "../../../_lib/backend";

type Context = { params: Promise<{ dishId: string }> };

export async function PATCH(request: NextRequest, context: Context) {
  const token = sessionToken(request);
  if (!token) return unauthorized();
  const { dishId } = await context.params;
  let body: unknown;
  try { body = await request.json(); } catch { return Response.json({ error: "Invalid cart item" }, { status: 400 }); }
  return forwardJson(`/api/cart/items/${encodeURIComponent(dishId)}`, token, { method: "PATCH", body: JSON.stringify(body) });
}

export async function DELETE(request: NextRequest, context: Context) {
  const token = sessionToken(request);
  if (!token) return unauthorized();
  const { dishId } = await context.params;
  return forwardJson(`/api/cart/items/${encodeURIComponent(dishId)}`, token, { method: "DELETE" });
}
