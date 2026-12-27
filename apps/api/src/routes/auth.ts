import type { FastifyInstance } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { createEvalUser, evalTokenSchema } from "../services/auth.js";
export async function registerAuthRoutes(app: FastifyInstance, prisma: PrismaClient): Promise<void> {
  app.post("/api/eval/token", async (request, reply) => {
    const result = evalTokenSchema.safeParse(request.body);
    if (!result.success) return reply.code(400).send({ error: "Invalid evaluation profile", details: result.error.issues.map(i => ({ path: i.path, message: i.message })) });
    try { const token = await createEvalUser(prisma, result.data); return reply.code(201).send({ token }); }
    catch { return reply.code(500).send({ error: "Unable to create evaluation user" }); }
  });
}
