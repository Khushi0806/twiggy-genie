import type { NextRequest } from "next/server";

export const SESSION_COOKIE = "twiggy_session";
export const backendBase = (process.env.API_BASE_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:4000").replace(/\/+$/, "");

export function sessionToken(request: NextRequest): string | null {
  return request.cookies.get(SESSION_COOKIE)?.value ?? null;
}

export function unauthorized() {
  return Response.json({ error: "Start a Twiggy Genie session first", code: "SESSION_REQUIRED" }, { status: 401 });
}

export async function forwardJson(path: string, token: string, init: RequestInit = {}): Promise<Response> {
  try {
    const upstream = await fetch(`${backendBase}${path}`, {
      ...init,
      cache: "no-store",
      headers: { ...(init.body ? { "content-type": "application/json" } : {}), authorization: `Bearer ${token}`, ...init.headers },
    });
    const body = await upstream.json().catch(() => ({ error: "API returned an unreadable response" }));
    return Response.json(body, { status: upstream.status });
  } catch {
    return Response.json({ error: "Twiggy Genie API is unavailable", code: "API_UNAVAILABLE", retryable: true }, { status: 503 });
  }
}
