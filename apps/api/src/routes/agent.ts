import { z } from "zod";
import type { FastifyInstance } from "fastify";
import { requireAuth } from "../plugins/authentication.js";
import { ConversationError, conversationService } from "../services/conversations.js";
import type { ConversationService } from "../services/conversations.js";
import { GeminiProviderError } from "../services/geminiProvider.js";
import { McpClientError } from "../services/authenticatedMcpClient.js";

const requestSchema = z.object({ conversationId: z.string().uuid().optional(), message: z.string().trim().min(1).max(10_000) }).strict();
export function registerAgentRoutes(app: FastifyInstance, service: ConversationService = conversationService): void {
  app.post("/api/agent/chat", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = requestSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid chat request", details: parsed.error.issues.map(issue => ({ path: issue.path, message: issue.message })) });
    const auth = request.headers.authorization;
    const match = auth && /^Bearer ([A-Za-z0-9_-]{40,100})$/.exec(auth);
    if (!match) return reply.code(401).send({ error: "Valid bearer token required" });
    try { return reply.send(await service.send(request.user!.id, match[1]!, parsed.data)); }
    catch (error) {
      if (error instanceof ConversationError) return reply.code(error.status).send({ error: error.message });
      if (error instanceof GeminiProviderError) {
        const rateLimited = error.statusCode === 429;
        const temporarilyUnavailable = error.statusCode === 503;
        return reply.code(rateLimited ? 429 : temporarilyUnavailable ? 503 : 502).send({
          error: rateLimited ? "Gemini request limit reached" : temporarilyUnavailable ? "Gemini is temporarily unavailable" : "Gemini request failed",
          code: error.statusCode === 429 ? "GEMINI_RATE_LIMITED" : error.statusCode === 503 ? "GEMINI_UNAVAILABLE" : "GEMINI_ERROR",
          retryable: error.retryable,
        });
      }
      if (error instanceof McpClientError) return reply.code(503).send({ error: "MCP service is temporarily unavailable", code: "MCP_UNAVAILABLE", retryable: false });
      request.log.error({ code: "AGENT_ERROR" }, "Agent request failed");
      return reply.code(500).send({ error: "Agent request failed", code: "AGENT_ERROR", retryable: false });
    }
  });
}
