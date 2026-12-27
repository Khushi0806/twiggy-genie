import { GoogleGenAI, type GenerateContentParameters, type GenerateContentResponse } from "@google/genai";

export class GeminiProviderError extends Error {
  constructor(message: string, options?: ErrorOptions, readonly statusCode?: number, readonly retryable = false) { super(message, options); this.name = "GeminiProviderError"; }
}
export interface GeminiModelClient {
  generateContent(request: GenerateContentParameters): Promise<GenerateContentResponse>;
}
export interface GeminiProviderOptions {
  apiKey?: string;
  model?: string;
  client?: GeminiModelClient;
  maxRetries?: number;
  retryDelayMs?: number;
  wait?: (milliseconds: number) => Promise<void>;
}

function getProviderFailure(error: unknown): { statusCode?: number; message: string; retryAfterMs?: number } {
  const value = error as { status?: unknown; code?: unknown; message?: unknown } | null;
  const message = typeof value?.message === "string" ? value.message : String(error);
  const directStatus = typeof value?.status === "number" ? value.status : typeof value?.code === "number" ? value.code : undefined;
  let payload: { error?: { code?: number; message?: string; details?: Array<{ "@type"?: string; retryDelay?: string }> } } | undefined;
  try { payload = JSON.parse(message) as typeof payload; } catch { /* SDK errors can contain plain text */ }
  const nested = payload?.error;
  const parsedStatus = directStatus ?? nested?.code ?? Number(/\b(?:status\s*[:=]?\s*|HTTP\s+)(429|503)\b/i.exec(message)?.[1]);
  const retryInfo = nested?.details?.find(detail => detail["@type"]?.endsWith("RetryInfo"))?.retryDelay;
  const seconds = retryInfo ? Number.parseFloat(retryInfo) : NaN;
  return { statusCode: Number.isFinite(parsedStatus) && parsedStatus ? parsedStatus : undefined, message: nested?.message ?? message, retryAfterMs: Number.isFinite(seconds) ? Math.max(0, seconds * 1000) : undefined };
}

function isTransientFailure(statusCode: number | undefined, message: string, retryAfterMs: number | undefined): boolean {
  if (statusCode === 503) return true;
  if (statusCode !== 429 || retryAfterMs === undefined || retryAfterMs > 2_000) return false;
  return !/(daily|requests\s+per\s+day|quota\s+exceeded|per.day\s+limit)/i.test(message);
}

export class GeminiProvider {
  private readonly model: string;
  private readonly client: GeminiModelClient;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly wait: (milliseconds: number) => Promise<void>;
  constructor(options: GeminiProviderOptions = {}) {
    const apiKey = options.apiKey ?? process.env.GEMINI_API_KEY;
    this.model = options.model ?? process.env.GEMINI_MODEL ?? "gemini-2.5-flash";
    if (!apiKey && !options.client) throw new GeminiProviderError("GEMINI_API_KEY is not configured");
    if (!this.model.trim()) throw new GeminiProviderError("GEMINI_MODEL must not be empty");
    this.client = options.client ?? new GoogleGenAI({ apiKey: apiKey! }).models;
    this.maxRetries = Math.min(1, Math.max(0, Math.trunc(options.maxRetries ?? 1)));
    this.retryDelayMs = Math.min(1_000, Math.max(0, options.retryDelayMs ?? 250));
    this.wait = options.wait ?? (milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)));
  }
  get modelId(): string { return this.model; }
  async generate(request: Omit<GenerateContentParameters, "model">): Promise<GenerateContentResponse> {
    for (let attempt = 0; ; attempt++) {
      try {
        const response = await this.client.generateContent({ ...request, model: this.model });
        if (!response || (!response.text && !response.functionCalls?.length && !response.candidates?.length)) {
          throw new GeminiProviderError("Gemini returned an empty or malformed response");
        }
        return response;
      } catch (error) {
        if (error instanceof GeminiProviderError) throw error;
        const failure = getProviderFailure(error);
        const retryable = isTransientFailure(failure.statusCode, failure.message, failure.retryAfterMs);
        if (retryable && attempt < this.maxRetries) {
          const delay = failure.statusCode === 429 ? Math.min(1_000, Math.max(100, failure.retryAfterMs ?? 250)) : this.retryDelayMs;
          await this.wait(delay);
          continue;
        }
        const temporary = failure.statusCode === 429 || failure.statusCode === 503;
        throw new GeminiProviderError(temporary ? "Gemini is temporarily unavailable" : "Gemini request failed", { cause: error }, failure.statusCode, retryable);
      }
    }
  }
}
