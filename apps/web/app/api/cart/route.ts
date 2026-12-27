import type { NextRequest } from "next/server";
import { forwardJson, sessionToken, unauthorized } from "../_lib/backend";

export async function GET(request: NextRequest) {
  const token = sessionToken(request);
  return token ? forwardJson("/api/cart", token) : unauthorized();
}

export async function POST(request: NextRequest) {
  const token = sessionToken(request);
  if (!token) return unauthorized();
  let body: unknown;
  try { body = await request.json(); } catch { return Response.json({ error: "Invalid cart item" }, { status: 400 }); }
  return forwardJson("/api/cart/items", token, { method: "POST", body: JSON.stringify(body) });
}
