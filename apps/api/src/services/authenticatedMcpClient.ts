import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult, Tool } from "@modelcontextprotocol/sdk/types.js";

export const EXPECTED_MCP_TOOLS = ["search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order"] as const;
export class McpClientError extends Error { constructor(message: string, options?: ErrorOptions) { super(message, options); this.name = "McpClientError"; } }
export interface McpClientLike {
  connect(transport: StreamableHTTPClientTransport): Promise<void>;
  listTools(): Promise<{ tools: Tool[] }>;
  callTool(params: { name: string; arguments: Record<string, unknown> }): Promise<CallToolResult>;
  close(): Promise<void>;
}
export interface AuthenticatedMcpOptions {
  endpoint: string;
  bearerToken: string;
  client?: McpClientLike;
  transportFactory?: (url: URL, options: { requestInit: RequestInit }) => StreamableHTTPClientTransport;
}
export class AuthenticatedMcpClient {
  private constructor(private readonly client: McpClientLike, private readonly transport: StreamableHTTPClientTransport, readonly tools: Tool[]) {}
  static async open(options: AuthenticatedMcpOptions): Promise<AuthenticatedMcpClient> {
    if (!options.bearerToken.trim()) throw new McpClientError("Bearer token is required");
    let url: URL;
    try { url = new URL(options.endpoint); } catch (error) { throw new McpClientError("MCP endpoint URL is invalid", { cause: error }); }
    const transport = (options.transportFactory ?? ((u, init) => new StreamableHTTPClientTransport(u, init)))(url, { requestInit: { headers: { authorization: `Bearer ${options.bearerToken}` } } });
    const client = options.client ?? new Client({ name: "twiggy-genie-agent", version: "1.0.0" }) as unknown as McpClientLike;
    try {
      await client.connect(transport);
      const { tools } = await client.listTools();
      const names = tools.map(tool => tool.name).sort();
      if (names.length !== EXPECTED_MCP_TOOLS.length || EXPECTED_MCP_TOOLS.some(name => !names.includes(name))) throw new McpClientError("MCP server did not expose the required Twiggy tools");
      return new AuthenticatedMcpClient(client, transport, tools);
    } catch (error) {
      try { await client.close(); } catch { /* keep the original connection error */ }
      throw error instanceof McpClientError ? error : new McpClientError("Unable to initialize authenticated MCP session", { cause: error });
    }
  }
  async invoke(name: string, args: Record<string, unknown>): Promise<CallToolResult> {
    const tool = this.tools.find(candidate => candidate.name === name);
    if (!tool) throw new McpClientError("Unknown MCP tool");
    if (!args || typeof args !== "object" || Array.isArray(args)) throw new McpClientError("Tool arguments must be an object");
    try { return await this.client.callTool({ name, arguments: args }); }
    catch (error) { throw new McpClientError("MCP tool invocation failed", { cause: error }); }
  }
  async close(): Promise<void> {
    try { await this.client.close(); }
    catch (error) { throw new McpClientError("Unable to close MCP session", { cause: error }); }
  }
}
