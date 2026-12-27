import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST as createSession } from "../app/api/session/route.js";
import { POST as sendChat } from "../app/api/agent/chat/route.js";
import { POST as confirmPreview } from "../app/api/orders/previews/[previewId]/confirm/route.js";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("Twiggy web server proxies (mocked Fastify boundary)", () => {
  it("keeps the evaluation token in an HttpOnly cookie, not the response body", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ token: "x".repeat(43) }), { status: 201, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const request = new NextRequest("http://localhost/api/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ diet: "veg", allergens: [], city: "Bengaluru", budget: 500 }) });
    const response = await createSession(request);
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ authenticated: true });
    expect(response.headers.get("set-cookie")).toContain("HttpOnly");
    expect(response.headers.get("set-cookie")).not.toContain("Secure"); // local HTTP development
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("sets Secure on the session cookie in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ token: "y".repeat(43) }), { status: 201, headers: { "content-type": "application/json" } })));
    const request = new NextRequest("https://twiggy.example/api/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ diet: "veg", allergens: [], city: "Pune", budget: 500 }) });
    const response = await createSession(request);
    expect(response.headers.get("set-cookie")).toContain("HttpOnly");
    expect(response.headers.get("set-cookie")).toContain("Secure");
    expect(response.headers.get("set-cookie")).toContain("SameSite=lax");
  });

  it("requires the server-held session and forwards chat plus conversation ID", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ conversationId: "conversation-1", message: "Actual assistant response", activity: [], toolCalls: 0 }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const denied = await sendChat(new NextRequest("http://localhost/api/agent/chat", { method: "POST", body: JSON.stringify({ message: "hello" }) }));
    expect(denied.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
    const request = new NextRequest("http://localhost/api/agent/chat", { method: "POST", headers: { cookie: `twiggy_session=${"s".repeat(43)}`, "content-type": "application/json" }, body: JSON.stringify({ conversationId: "conversation-1", message: "Find veg food" }) });
    const response = await sendChat(request);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ conversationId: "conversation-1", message: "Actual assistant response" });
    const [, init] = fetchMock.mock.calls[0]!;
    expect((init as RequestInit).headers).toMatchObject({ authorization: `Bearer ${"s".repeat(43)}` });
    expect((init as RequestInit).body).toContain("conversation-1");
  });

  it("forwards an explicit confirmation action for a specific preview", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: { userConfirmedAt: "timestamp" } }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const request = new NextRequest("http://localhost/api/orders/previews/preview_12345678901234567890/confirm", { method: "POST", headers: { cookie: `twiggy_session=${"t".repeat(43)}`, "content-type": "application/json" }, body: JSON.stringify({ action: "confirm" }) });
    const response = await confirmPreview(request, { params: Promise.resolve({ previewId: "preview_12345678901234567890" }) });
    expect(response.status).toBe(200);
    expect((fetchMock.mock.calls[0]![1] as RequestInit).body).toBe(JSON.stringify({ action: "confirm" }));
  });
});
