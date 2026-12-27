import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { findUserForToken } from "../services/auth.js";
declare module "fastify" { interface FastifyRequest { user: { id: string; city: string; budget: number; dietary: { diet: string; allergens: string[] } | null } | null } }
export function registerAuthentication(app: FastifyInstance, prisma: PrismaClient): void {
  app.decorateRequest("user", null);
  app.addHook("preHandler", async (request) => {
    const header = request.headers.authorization;
    if (!header) return;
    const match = /^Bearer ([A-Za-z0-9_-]{40,100})$/.exec(header);
    if (!match) return;
    try { request.user = await findUserForToken(prisma, match[1]!); } catch { request.user = null; }
  });
}
export async function requireAuth(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (!request.user) { await reply.code(401).send({ error: "Valid bearer token required" }); }
}
