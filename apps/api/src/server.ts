import { buildApp } from "./api.js";
const app = buildApp();
async function start(): Promise<void> { try { await app.listen({ host: process.env.API_HOST ?? "0.0.0.0", port: Number(process.env.API_PORT ?? 4000) }); } catch (error) { app.log.error(error); process.exitCode = 1; } }
void start();
