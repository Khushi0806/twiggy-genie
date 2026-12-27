import Fastify from "fastify";
import { PrismaClient } from "@prisma/client";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerAuthentication, requireAuth } from "./plugins/authentication.js";
import { registerCatalogRoutes } from "./routes/catalog.js";
import { registerCartRoutes } from "./routes/cart.js";
import { registerOrderRoutes } from "./routes/orders.js";
import { registerMcpRoute } from "./mcp/route.js";
import { registerAgentRoutes } from "./routes/agent.js";
import { ConversationService } from "./services/conversations.js";
export function buildApp(prisma: PrismaClient = new PrismaClient()) {
  const app = Fastify({ logger: false });
  app.get("/health", async () => ({ status: "ok", service: "twiggy-commerce-api" }));
  registerAuthentication(app, prisma);
  void registerAuthRoutes(app, prisma);
  registerCatalogRoutes(app, prisma);
  registerCartRoutes(app, prisma);
  registerOrderRoutes(app, prisma);
  registerMcpRoute(app, prisma);
  registerAgentRoutes(app, new ConversationService({ prisma }));
  app.get("/api/auth-check", { preHandler: requireAuth }, async request => ({ userId: request.user!.id }));
  return app;
}





