import { describe, expect, it, vi } from "vitest";
import type { CallToolResult, Tool } from "@modelcontextprotocol/sdk/types.js";
import type { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { GeminiProvider, GeminiProviderError, type GeminiModelClient } from "../src/services/geminiProvider.js";
import { AuthenticatedMcpClient, EXPECTED_MCP_TOOLS, McpClientError, type McpClientLike } from "../src/services/authenticatedMcpClient.js";
import Fastify from "fastify";
import type { PrismaClient } from "@prisma/client";
import { registerAuthentication } from "../src/plugins/authentication.js";
import { registerAgentRoutes } from "../src/routes/agent.js";
import { ConversationService } from "../src/services/conversations.js";

const toolDefs = EXPECTED_MCP_TOOLS.map(name => ({ name, description: `${name} description`, inputSchema: { type: "object" } })) as Tool[];
function fakeMcp(overrides: Partial<McpClientLike> = {}) {
  const client: McpClientLike = { connect: vi.fn().mockResolvedValue(undefined), listTools: vi.fn().mockResolvedValue({ tools: toolDefs }), callTool: vi.fn().mockResolvedValue({ content: [{ type: "text", text: "ok" }] } as CallToolResult), close: vi.fn().mockResolvedValue(undefined), ...overrides };
  return client;
}
const fakeTransport = {} as StreamableHTTPClientTransport;

describe("Gemini provider (mocked SDK; no live Gemini calls)", () => {
  it("uses injected key and configurable model without exposing the key", async () => {
    const generateContent = vi.fn().mockResolvedValue({ text: "hello", candidates: [{ content: { parts: [{ text: "hello" }] } }] });
    const provider = new GeminiProvider({ apiKey: "private-test-key", model: "gemini-test", client: { generateContent } as unknown as GeminiModelClient });
    await provider.generate({ contents: "hi" });
    expect(provider.modelId).toBe("gemini-test");
    expect(generateContent.mock.calls[0]![0].model).toBe("gemini-test");
  });
  it("accepts structured functionCall candidate parts without reading the text convenience getter", async () => {
    const response = {
      candidates: [{ content: { role: "model", parts: [{ functionCall: { name: "search_restaurants", args: { city: "Bengaluru" } } }] } }],
    };
    const textGetter = vi.fn(() => "");
    Object.defineProperty(response, "text", { get: textGetter });
    const provider = new GeminiProvider({ apiKey: "x", client: { generateContent: vi.fn().mockResolvedValue(response) } as unknown as GeminiModelClient });
    await expect(provider.generate({ contents: "find restaurants" })).resolves.toBe(response);
    expect(textGetter).not.toHaveBeenCalled();
  });
  it("rejects missing key", () => expect(() => new GeminiProvider({ apiKey: "" })).toThrow(GeminiProviderError));
  it("wraps provider failures and rejects malformed response", async () => {
    const failed = new GeminiProvider({ apiKey: "x", client: { generateContent: vi.fn().mockRejectedValue(new Error("secret detail")) } as unknown as GeminiModelClient });
    await expect(failed.generate({ contents: "hi" })).rejects.toThrow("Gemini request failed");
    const malformed = new GeminiProvider({ apiKey: "x", client: { generateContent: vi.fn().mockResolvedValue({}) } as unknown as GeminiModelClient });
    await expect(malformed.generate({ contents: "hi" })).rejects.toThrow("empty or malformed");
  });
  it("retries transient 503 once, then returns a safe retryable error", async () => {
    const unavailable = Object.assign(new Error("model busy"), { status: 503 });
    const generateContent = vi.fn().mockRejectedValue(unavailable);
    const wait = vi.fn().mockResolvedValue(undefined);
    const provider = new GeminiProvider({ apiKey: "x", client: { generateContent } as unknown as GeminiModelClient, wait });
    await expect(provider.generate({ contents: "hi" })).rejects.toMatchObject({ name: "GeminiProviderError", message: "Gemini is temporarily unavailable", statusCode: 503, retryable: true });
    expect(generateContent).toHaveBeenCalledTimes(2);
    expect(wait).toHaveBeenCalledOnce();
  });
  it("never retries HTTP 429, even with a short RetryInfo hint", async () => {
    const wait = vi.fn().mockResolvedValue(undefined);
    const transient = Object.assign(new Error(JSON.stringify({ error: { code: 429, message: "retry soon", details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "1s" }] } })), { status: 429 });
    const shortClient = { generateContent: vi.fn().mockRejectedValue(transient) };
    const shortProvider = new GeminiProvider({ apiKey: "x", client: shortClient as unknown as GeminiModelClient, wait });
    await expect(shortProvider.generate({ contents: "hi" })).rejects.toMatchObject({ statusCode: 429, retryable: false, message: "Gemini is temporarily unavailable" });
    expect(shortClient.generateContent).toHaveBeenCalledOnce();
    expect(wait).not.toHaveBeenCalled();
    const daily = Object.assign(new Error(JSON.stringify({ error: { code: 429, message: "daily requests per day quota exceeded", details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "80000s" }] } })), { status: 429 });
    const dailyClient = { generateContent: vi.fn().mockRejectedValue(daily) };
    const dailyProvider = new GeminiProvider({ apiKey: "x", client: dailyClient as unknown as GeminiModelClient, wait });
    await expect(dailyProvider.generate({ contents: "hi" })).rejects.toMatchObject({ statusCode: 429, retryable: false });
    expect(dailyClient.generateContent).toHaveBeenCalledOnce();
  });
});

describe("agent route safe upstream errors (mocked auth and agent boundary)", () => {
  async function requestWith(error: Error) {
    const app = Fastify({ logger: false });
    const db = { user: { findUnique: vi.fn().mockResolvedValue({ id: "u1", city: "Bengaluru", budget: 500, dietary: { diet: "veg", allergens: [] } }) } };
    registerAuthentication(app, db as unknown as PrismaClient);
    const service = new ConversationService({ runTurn: vi.fn().mockRejectedValue(error) as any });
    registerAgentRoutes(app, service);
    const result = await app.inject({ method: "POST", url: "/api/agent/chat", headers: { authorization: `Bearer ${"a".repeat(43)}` }, payload: { message: "Search Bengaluru" } });
    await app.close();
    return result;
  }
  it("identifies Gemini unavailability without returning provider details", async () => {
    const response = await requestWith(new GeminiProviderError("Gemini is temporarily unavailable", { cause: new Error("private upstream response") }, 503, true));
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ error: "Gemini is temporarily unavailable", code: "GEMINI_UNAVAILABLE", retryable: true });
    expect(response.body).not.toContain("private upstream response");
  });
  it("returns a distinct safe 429 response without upstream details", async () => {
    const response = await requestWith(new GeminiProviderError("Gemini is temporarily unavailable", { cause: new Error("private quota payload") }, 429, false));
    expect(response.statusCode).toBe(429);
    expect(response.json()).toEqual({ error: "Gemini request limit reached", code: "GEMINI_RATE_LIMITED", retryable: false });
    expect(response.body).not.toContain("private quota payload");
  });
  it("distinguishes MCP initialization errors from Gemini failures", async () => {
    const response = await requestWith(new McpClientError("private MCP details"));
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ error: "MCP service is temporarily unavailable", code: "MCP_UNAVAILABLE", retryable: false });
    expect(response.body).not.toContain("private MCP details");
  });
});

describe("Authenticated MCP client (mocked SDK client)", () => {
  it("initializes with the bearer header, dynamically discovers tools, invokes and closes", async () => {
    const client = fakeMcp();
    const factory = vi.fn().mockReturnValue(fakeTransport);
    const mcp = await AuthenticatedMcpClient.open({ endpoint: "http://localhost:4000/mcp", bearerToken: "user-token", client, transportFactory: factory });
    expect(factory.mock.calls[0]![1].requestInit.headers).toEqual({ authorization: "Bearer user-token" });
    expect(mcp.tools.map(t => t.name).sort()).toEqual([...EXPECTED_MCP_TOOLS].sort());
    await mcp.invoke("view_cart", {});
    expect(client.callTool).toHaveBeenCalledWith({ name: "view_cart", arguments: {} });
    await mcp.close();
    expect(client.close).toHaveBeenCalledOnce();
  });
  it("rejects missing token, connection errors, and tool-set mismatch while closing", async () => {
    await expect(AuthenticatedMcpClient.open({ endpoint: "http://localhost/mcp", bearerToken: " " })).rejects.toThrow("Bearer token is required");
    const connectFail = fakeMcp({ connect: vi.fn().mockRejectedValue(new Error("network")) });
    await expect(AuthenticatedMcpClient.open({ endpoint: "http://localhost/mcp", bearerToken: "t", client: connectFail, transportFactory: () => fakeTransport })).rejects.toThrow("Unable to initialize");
    expect(connectFail.close).toHaveBeenCalledOnce();
    const mismatch = fakeMcp({ listTools: vi.fn().mockResolvedValue({ tools: [] }) });
    await expect(AuthenticatedMcpClient.open({ endpoint: "http://localhost/mcp", bearerToken: "t", client: mismatch, transportFactory: () => fakeTransport })).rejects.toThrow("required Twiggy tools");
  });
  it("rejects unknown tool invocations", async () => {
    const mcp = await AuthenticatedMcpClient.open({ endpoint: "http://localhost/mcp", bearerToken: "t", client: fakeMcp(), transportFactory: () => fakeTransport });
    await expect(mcp.invoke("not_a_tool", {})).rejects.toBeInstanceOf(McpClientError);
    await mcp.close();
  });
});
