import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { PrismaClient } from "@prisma/client";

export const evalTokenSchema = z.object({
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]),
  allergens: z.array(z.string().trim().min(1).max(80)).max(50),
  city: z.string().trim().min(1).max(120),
  budget: z.number().int().positive().max(1_000_000),
}).strict();
export type EvalTokenInput = z.infer<typeof evalTokenSchema>;
export function createBearerToken(): string { return randomBytes(32).toString("base64url"); }
export function hashBearerToken(token: string): string { return createHash("sha256").update(token, "utf8").digest("hex"); }
export async function createEvalUser(prisma: PrismaClient, input: EvalTokenInput): Promise<string> {
  const token = createBearerToken();
  await prisma.user.create({ data: { tokenHash: hashBearerToken(token), city: input.city, budget: input.budget, dietary: { create: { diet: input.diet, allergens: input.allergens } } }, select: { id: true } });
  return token;
}
export async function findUserForToken(prisma: PrismaClient, token: string) {
  return prisma.user.findUnique({ where: { tokenHash: hashBearerToken(token) }, select: { id: true, city: true, budget: true, dietary: { select: { diet: true, allergens: true } } } });
}
