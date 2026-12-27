import { NextRequest, NextResponse } from "next/server";
import { backendBase, SESSION_COOKIE, sessionToken } from "../_lib/backend";

export async function GET(request: NextRequest) {
  const token = sessionToken(request);
  if (!token) return Response.json({ authenticated: false });
  try {
    const response = await fetch(`${backendBase}/api/auth-check`, { headers: { authorization: `Bearer ${token}` }, cache: "no-store" });
    return Response.json({ authenticated: response.ok }, { status: response.ok ? 200 : 401 });
  } catch {
    return Response.json({ authenticated: false, error: "Twiggy Genie API is unavailable" }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  let profile: unknown;
  try { profile = await request.json(); } catch { return Response.json({ error: "Enter a valid food profile" }, { status: 400 }); }
  try {
    const upstream = await fetch(`${backendBase}/api/eval/token`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(profile), cache: "no-store" });
    const body = await upstream.json().catch(() => ({})) as { token?: unknown; error?: string };
    if (!upstream.ok) return Response.json({ error: body.error ?? "Could not create your food profile" }, { status: upstream.status });
    if (typeof body.token !== "string" || body.token.length < 40) return Response.json({ error: "API did not create a valid session" }, { status: 502 });
    const response = NextResponse.json({ authenticated: true }, { status: 201 });
    response.cookies.set(SESSION_COOKIE, body.token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 });
    return response;
  } catch {
    return Response.json({ error: "Twiggy Genie API is unavailable", code: "API_UNAVAILABLE", retryable: true }, { status: 503 });
  }
}

export async function DELETE() {
  const response = NextResponse.json({ authenticated: false });
  response.cookies.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 0 });
  return response;
}
