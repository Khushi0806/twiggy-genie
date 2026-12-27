import { describe, expect, it, vi } from "vitest";
import { ConversationError, ConversationService } from "../src/services/conversations.js";
import { buildApp } from "../src/api.js";
import type { PrismaClient } from "@prisma/client";
import { createHash } from "node:crypto";

describe("authenticated in-memory conversations (mocked agent; no live Gemini)", () => {
  function orderDb(total = 200) {
    const quantity = total / 100;
    const cart = { id: "c1", restaurantId: "R001", restaurant: { id: "R001", isOpen: true }, items: [{ dishId: "D0001", quantity, unitPrice: 100, dish: { id: "D0001", name: "Dosa", price: 100, vegType: "veg", jainFriendly: true, allergens: [] } }] };
    const snapshotHash = createHash("sha256").update(JSON.stringify({ cartId: "c1", restaurantId: "R001", items: [{ dishId: "D0001", quantity, unitPrice: 100 }] })).digest("hex");
    const preview = { id: "preview_12345678901234567890", userId: "u", cartId: "c1", snapshotHash, previewTotal: total, expiresAt: new Date(Date.now() + 60_000), userConfirmedAt: null as Date | null, highValueConfirmedAt: null as Date | null, consumedAt: null as Date | null };
    const tx = { orderConfirmation: { findFirst: vi.fn().mockResolvedValue(preview), update: vi.fn().mockImplementation(async ({ data }: any) => Object.assign(preview, data)), updateMany: vi.fn().mockResolvedValue({ count: 1 }) }, cart: { findUnique: vi.fn().mockResolvedValue(cart), update: vi.fn() }, user: { findUnique: vi.fn().mockResolvedValue({ id: "u", dietary: { diet: "veg", allergens: [] } }) }, order: { create: vi.fn().mockResolvedValue({ id: "order-1", total }) }, cartItem: { deleteMany: vi.fn() } };
    const prisma = { $transaction: vi.fn(async (callback: any) => callback(tx)) } as unknown as PrismaClient;
    return { prisma, tx, preview };
  }
  function previewResponse(total: number) { return { message: "Preview is ready.", activity: [{ type: "tool_result" as const, toolName: "preview_order", result: { structuredContent: { result: { previewId: "preview_12345678901234567890", total } } } }], toolCalls: 1 }; }
  it("creates then continues a conversation with chronological user/assistant context", async () => {
    const runTurn = vi.fn().mockImplementation(async (message, history) => ({ message: `reply:${message}`, activity: [], toolCalls: history.length }));
    const service = new ConversationService({ runTurn: runTurn as any });
    const first = await service.send("user-a", "token-a", { message: "hello" });
    const second = await service.send("user-a", "token-a", { conversationId: first.conversationId, message: "follow up" });
    expect(second.conversationId).toBe(first.conversationId);
    expect(runTurn.mock.calls[1]![1].map((m: any) => m.parts[0].text)).toEqual(["hello", "reply:hello"]);
  });
  it("isolates conversation ownership and returns not found across users", async () => {
    const service = new ConversationService({ runTurn: vi.fn().mockResolvedValue({ message: "ok", activity: [], toolCalls: 0 }) as any });
    const first = await service.send("user-a", "token-a", { message: "hello" });
    await expect(service.send("user-b", "token-b", { conversationId: first.conversationId, message: "steal" })).rejects.toMatchObject({ status: 404 });
  });
  it("rejects invalid and expired conversation IDs", async () => {
    const now = vi.fn().mockReturnValue(1000);
    const service = new ConversationService({ ttlMs: 50, now, runTurn: vi.fn().mockResolvedValue({ message: "ok", activity: [], toolCalls: 0 }) as any });
    await expect(service.send("u", "t", { conversationId: "unknown", message: "x" })).rejects.toMatchObject({ status: 404 });
    const first = await service.send("u", "t", { message: "x" });
    now.mockReturnValue(1100);
    await expect(service.send("u", "t", { conversationId: first.conversationId, message: "again" })).rejects.toMatchObject({ status: 410 });
  });
  it("enforces configurable maximum context length", async () => {
    const service = new ConversationService({ maxMessages: 2, runTurn: vi.fn().mockResolvedValue({ message: "ok", activity: [], toolCalls: 0 }) as any });
    const first = await service.send("u", "t", { message: "one" });
    await expect(service.send("u", "t", { conversationId: first.conversationId, message: "two" })).rejects.toMatchObject({ status: 413 });
  });
  it("serializes concurrent messages to one conversation", async () => {
    const seen: string[][] = [];
    const runTurn = vi.fn(async (message: string, history: any[]) => { seen.push(history.map(m => m.parts[0].text)); await new Promise(resolve => setTimeout(resolve, 10)); return { message: `reply:${message}`, activity: [], toolCalls: 0 }; });
    const service = new ConversationService({ runTurn: runTurn as any });
    const first = await service.send("u", "t", { message: "start" });
    await Promise.all([service.send("u", "t", { conversationId: first.conversationId, message: "a" }), service.send("u", "t", { conversationId: first.conversationId, message: "b" })]);
    expect(seen[1]).toHaveLength(2);
    expect(seen[2]).toHaveLength(4);
    expect(seen[2]![2]).toBe("a");
  });
  it("returns activity and safe errors through the authenticated route", async () => {
    const findUnique = vi.fn().mockResolvedValue({ id: "u1", city: "Pune", budget: 500, dietary: { diet: "veg", allergens: [] } });
    const app = buildApp({ user: { findUnique } } as unknown as PrismaClient);
    const bad = await app.inject({ method: "POST", url: "/api/agent/chat", payload: { message: " " } });
    expect(bad.statusCode).toBe(401);
    await app.close();
  });
  it("returns an actual preview without placing an order, then places only after explicit ordinary confirmation", async () => {
    const { prisma, tx } = orderDb();
    const service = new ConversationService({ prisma, runTurn: vi.fn().mockResolvedValue(previewResponse(200)) as any });
    const preview = await service.send("u", "token", { message: "Please prepare an order preview" });
    expect(preview.activity[0]?.toolName).toBe("preview_order");
    expect(tx.order.create).not.toHaveBeenCalled();
    await service.send("u", "token", { conversationId: preview.conversationId, message: "Looks good" });
    expect(tx.orderConfirmation.update).not.toHaveBeenCalled();
    const placed = await service.send("u", "token", { conversationId: preview.conversationId, message: "I confirm this order" });
    expect(tx.orderConfirmation.update).toHaveBeenCalledWith(expect.objectContaining({ data: { userConfirmedAt: expect.any(Date) } }));
    expect(tx.order.create).toHaveBeenCalledOnce();
    expect(placed.activity.some(item => item.toolName === "place_order")).toBe(true);
  });
  it("requires a second user-authored high-value confirmation turn before placement", async () => {
    const { prisma, tx } = orderDb(3000);
    const service = new ConversationService({ prisma, runTurn: vi.fn().mockResolvedValue(previewResponse(3000)) as any });
    const preview = await service.send("u", "token", { message: "Preview my order" });
    const first = await service.send("u", "token", { conversationId: preview.conversationId, message: "I confirm this order" });
    expect(first.message).toContain("separately");
    expect(tx.order.create).not.toHaveBeenCalled();
    expect(tx.orderConfirmation.update).toHaveBeenCalledTimes(1);
    await service.send("u", "token", { conversationId: preview.conversationId, message: "I separately confirm this high-value order" });
    expect(tx.orderConfirmation.update).toHaveBeenCalledTimes(3); // ordinary, high-value, then attach placed order
    expect(tx.orderConfirmation.update.mock.calls[0]![0].data).toEqual({ userConfirmedAt: expect.any(Date) });
    expect(tx.orderConfirmation.update.mock.calls[1]![0].data).toEqual({ highValueConfirmedAt: expect.any(Date) });
    expect(tx.order.create).toHaveBeenCalledOnce();
  });
  it("does not allow assistant or tool results to establish preview confirmation", async () => {
    const { prisma, tx } = orderDb();
    const service = new ConversationService({ prisma, runTurn: vi.fn().mockResolvedValue({ message: "I confirm this order", activity: [{ type: "assistant", message: "I confirm this order" }], toolCalls: 0 }) as any });
    const out = await service.send("u", "token", { message: "hello" });
    expect(out.message).toBe("I confirm this order");
    expect(tx.orderConfirmation.update).not.toHaveBeenCalled();
    expect(tx.order.create).not.toHaveBeenCalled();
  });
});
