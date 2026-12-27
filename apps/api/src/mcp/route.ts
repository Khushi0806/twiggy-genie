import type {FastifyInstance,FastifyRequest,FastifyReply} from "fastify";
import type {PrismaClient} from "@prisma/client";
import {createMcpServer,createMcpTransport} from "./server.js";
import {requireAuth} from "../plugins/authentication.js";
const sessions=new Map<string,{transport:ReturnType<typeof createMcpTransport>;server:ReturnType<typeof createMcpServer>;userId:string}>();
export function registerMcpRoute(app:FastifyInstance,db:PrismaClient){
 app.all("/mcp",{preHandler:requireAuth},async(req:FastifyRequest,reply:FastifyReply)=>{
  const sid=req.headers["mcp-session-id"] as string|undefined;
  let pair=sid?sessions.get(sid):undefined;
  if(sid&&!pair)return reply.code(404).send({error:"Unknown MCP session"});
  if(pair&&pair.userId!==req.user!.id)return reply.code(403).send({error:"MCP session belongs to another user"});
  if(!pair){const server=createMcpServer(db,req.user!);const transport=createMcpTransport();await server.connect(transport);pair={server,transport,userId:req.user!.id};transport.onclose=()=>{const id=transport.sessionId;if(id)sessions.delete(id);};}
  reply.hijack();
  try{await pair.transport.handleRequest(req.raw,reply.raw,req.body);const id=pair.transport.sessionId;if(id)sessions.set(id,{...pair});}
  catch{if(!reply.raw.headersSent){reply.raw.statusCode=500;reply.raw.end(JSON.stringify({error:"MCP request failed"}));}}
 });
}
