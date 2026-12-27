import { randomUUID } from "node:crypto";
import type { Content } from "@google/genai";
import { runAgentTurn, type AgentOptions, type AgentResponse } from "./agent.js";
import type { PrismaClient } from "@prisma/client";
import { confirmOrder, placeOrder } from "./orders.js";

export class ConversationError extends Error { constructor(public status: number, message: string) { super(message); } }
interface Conversation { id: string; userId: string; history: Content[]; updatedAt: number; busy: boolean; waiters: Array<() => void>; activePreview?: { id: string; total: number } }
export interface ConversationRequest { conversationId?: string; message: string }
export interface ConversationServiceOptions { ttlMs?: number; maxMessages?: number; now?: () => number; runTurn?: typeof runAgentTurn; agentOptions?: (bearerToken: string) => AgentOptions; prisma?: PrismaClient }
function isOrdinaryConfirmation(message: string): boolean { return /^(?:i\s+)?confirm\s+(?:this|the)\s+(?:order|preview)[.!]?$/i.test(message.trim()) || /^(?:yes,?\s+)?i\s+confirm\s+(?:this|the)\s+(?:order|preview)[.!]?$/i.test(message.trim()); }
function isHighValueConfirmation(message: string): boolean { return /^(?:i\s+)?separately\s+confirm\s+(?:this|the)\s+(?:high[- ]value\s+)?order(?:\s+above\s+(?:₹|rs\.?\s*)?2,?000)?[.!]?$/i.test(message.trim()) || /^i\s+confirm\s+separately\s+the\s+(?:high[- ]value\s+)?order[.!]?$/i.test(message.trim()); }
function previewFromActivity(response: AgentResponse): { id: string; total: number } | undefined {
  for (const item of response.activity) if (item.type === "tool_result" && item.toolName === "preview_order") {
    const result = (item.result as any)?.structuredContent?.result;
    if (typeof result?.previewId === "string" && typeof result?.total === "number") return { id: result.previewId, total: result.total };
  }
  return undefined;
}
export class ConversationService {
  private readonly conversations = new Map<string, Conversation>();
  private readonly expired = new Map<string, { userId: string; at: number }>();
  private readonly ttlMs: number;
  private readonly maxMessages: number;
  private readonly now: () => number;
  private readonly runTurn: typeof runAgentTurn;
  private readonly agentOptions: (bearerToken: string) => AgentOptions;
  private readonly prisma?: PrismaClient;
  constructor(options: ConversationServiceOptions = {}) {
    this.ttlMs = options.ttlMs ?? Number(process.env.AGENT_CONVERSATION_TTL_MS ?? 1_800_000);
    this.maxMessages = options.maxMessages ?? Number(process.env.AGENT_MAX_CONVERSATION_MESSAGES ?? 40);
    this.now = options.now ?? Date.now;
    this.runTurn = options.runTurn ?? runAgentTurn;
    this.agentOptions = options.agentOptions ?? (bearerToken => ({ endpoint: process.env.MCP_ENDPOINT ?? "http://127.0.0.1:4000/mcp", bearerToken }));
    this.prisma = options.prisma;
  }
  private cleanup(): void { const expiredBefore = this.now() - this.ttlMs; for (const [id, conversation] of this.conversations) if (!conversation.busy && conversation.updatedAt <= expiredBefore) { this.conversations.delete(id); this.expired.set(id, { userId: conversation.userId, at: this.now() }); } for (const [id, item] of this.expired) if (item.at <= expiredBefore) this.expired.delete(id); }
  private async acquire(conversation: Conversation): Promise<() => void> {
    if (!conversation.busy) { conversation.busy = true; return () => { const next = conversation.waiters.shift(); if (next) next(); else conversation.busy = false; }; }
    await new Promise<void>(resolve => conversation.waiters.push(resolve));
    return () => { const next = conversation.waiters.shift(); if (next) next(); else conversation.busy = false; };
  }
  async send(userId: string, bearerToken: string, request: ConversationRequest): Promise<{ conversationId: string } & AgentResponse> {
    this.cleanup();
    let conversation: Conversation;
    if (request.conversationId) {
      conversation = this.conversations.get(request.conversationId)!;
      if (!conversation) { const expired = this.expired.get(request.conversationId); if (expired?.userId === userId) throw new ConversationError(410, "Conversation expired"); throw new ConversationError(404, "Conversation not found"); }
      if (conversation.userId !== userId) throw new ConversationError(404, "Conversation not found");
      if (conversation.updatedAt <= this.now() - this.ttlMs) { this.conversations.delete(conversation.id); this.expired.set(conversation.id, { userId, at: this.now() }); throw new ConversationError(410, "Conversation expired"); }
    } else {
      conversation = { id: randomUUID(), userId, history: [], updatedAt: this.now(), busy: false, waiters: [] };
      this.conversations.set(conversation.id, conversation);
    }
    const release = await this.acquire(conversation);
    try {
      if (conversation.history.length + 2 > this.maxMessages) throw new ConversationError(413, "Conversation reached its message limit; start a new conversation");
      if (conversation.activePreview) {
        if (isOrdinaryConfirmation(request.message)) {
          if (!this.prisma) throw new ConversationError(503, "Order confirmation is unavailable");
          try {
            await confirmOrder(this.prisma, userId, conversation.activePreview.id, "confirm");
            if (conversation.activePreview.total > 2000) {
              const message = "Ordinary confirmation recorded. This order is above ₹2,000. Please separately reply: ‘I separately confirm this high-value order.’";
              conversation.history.push({ role: "user", parts: [{ text: request.message }] }, { role: "model", parts: [{ text: message }] });
              conversation.updatedAt = this.now();
              return { conversationId: conversation.id, message, activity: [{ type: "assistant", message }], toolCalls: 0 };
            }
            const order = await placeOrder(this.prisma, userId, conversation.activePreview.id);
            conversation.activePreview = undefined;
            const message = `Order placed successfully. Order ID: ${order.id}.`;
            conversation.history.push({ role: "user", parts: [{ text: request.message }] }, { role: "model", parts: [{ text: message }] });
            conversation.updatedAt = this.now();
            return { conversationId: conversation.id, message, activity: [{ type: "assistant", message }, { type: "tool_result", toolName: "place_order", result: order }], toolCalls: 1 };
          } catch { conversation.activePreview = undefined; throw new ConversationError(409, "This preview is no longer valid. Please request a fresh order preview."); }
        }
        if (conversation.activePreview.total > 2000 && isHighValueConfirmation(request.message)) {
          if (!this.prisma) throw new ConversationError(503, "Order confirmation is unavailable");
          try {
            await confirmOrder(this.prisma, userId, conversation.activePreview.id, "high_value_confirm");
            const order = await placeOrder(this.prisma, userId, conversation.activePreview.id);
            conversation.activePreview = undefined;
            const message = `Order placed successfully. Order ID: ${order.id}.`;
            conversation.history.push({ role: "user", parts: [{ text: request.message }] }, { role: "model", parts: [{ text: message }] });
            conversation.updatedAt = this.now();
            return { conversationId: conversation.id, message, activity: [{ type: "assistant", message }, { type: "tool_result", toolName: "place_order", result: order }], toolCalls: 1 };
          } catch { conversation.activePreview = undefined; throw new ConversationError(409, "This preview is no longer valid. Please request a fresh order preview."); }
        }
        if (isHighValueConfirmation(request.message) && conversation.activePreview.total <= 2000) throw new ConversationError(409, "This preview does not require high-value confirmation.");
        if (/^(?:maybe|looks good|okay\??|ok\??|yes\??|sure\??)$/i.test(request.message.trim())) {
          const message = conversation.activePreview.total > 2000 ? "Please explicitly confirm this preview. If you confirm it, I will then ask separately for high-value confirmation." : "Please explicitly confirm this exact preview before I place the order.";
          return { conversationId: conversation.id, message, activity: [{ type: "assistant", message }], toolCalls: 0 };
        }
      }
      const response = await this.runTurn(request.message, [...conversation.history], this.agentOptions(bearerToken));
      conversation.activePreview = previewFromActivity(response) ?? conversation.activePreview;
      conversation.history.push({ role: "user", parts: [{ text: request.message }] }, { role: "model", parts: [{ text: response.message }] });
      conversation.updatedAt = this.now();
      return { conversationId: conversation.id, ...response };
    } finally { release(); }
  }
  cleanupExpired(): void { this.cleanup(); }
}

export const conversationService = new ConversationService();
