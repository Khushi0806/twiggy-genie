import type { NextRequest } from "next/server";
import { forwardJson, sessionToken, unauthorized } from "../../_lib/backend";

export async function POST(request: NextRequest) {
  const token = sessionToken(request);
  if (!token) return unauthorized();
  let body: unknown;
  try { body = await request.json(); } catch { return Response.json({ error: "Enter a message for Twiggy Genie" }, { status: 400 }); }
  return forwardJson("/api/agent/chat", token, { method: "POST", body: JSON.stringify(body) });
}
