import {z} from "zod";
import type {FastifyInstance} from "fastify";
import type {PrismaClient} from "@prisma/client";
import {cancelOrder,confirmOrder,OrderError,placeOrder,previewOrder,trackOrder} from "../services/orders.js";
import {requireAuth} from "../plugins/authentication.js";
const id=z.string().min(20).max(100).regex(/^[A-Za-z0-9_-]+$/);
export function registerOrderRoutes(app:FastifyInstance,db:PrismaClient){const respond=async(reply:any,fn:()=>Promise<unknown>)=>{try{return {data:await fn()}}catch(e){if(e instanceof OrderError)return reply.code(e.status).send({error:e.message});return reply.code(500).send({error:"Order operation failed"})}};
app.post("/api/orders/preview",{preHandler:requireAuth},async(req,reply)=>respond(reply,()=>previewOrder(db,req.user!)));
app.post<{Params:{previewId:string}}>("/api/orders/previews/:previewId/confirm",{preHandler:requireAuth},async(req,reply)=>{if(!id.safeParse(req.params.previewId).success)return reply.code(400).send({error:"Invalid preview ID"});const body=z.object({action:z.enum(["confirm","high_value_confirm"])}).strict().safeParse(req.body??{});if(!body.success)return reply.code(400).send({error:"Invalid confirmation action"});return respond(reply,()=>confirmOrder(db,req.user!.id,req.params.previewId,body.data.action))});
app.post<{Params:{previewId:string}}>("/api/orders/previews/:previewId/place",{preHandler:requireAuth},async(req,reply)=>{if(!id.safeParse(req.params.previewId).success)return reply.code(400).send({error:"Invalid preview ID"});return respond(reply,()=>placeOrder(db,req.user!.id,req.params.previewId))});
app.get<{Params:{orderId:string}}>("/api/orders/:orderId",{preHandler:requireAuth},async(req,reply)=>respond(reply,()=>trackOrder(db,req.user!.id,req.params.orderId)));
app.post<{Params:{orderId:string}}>("/api/orders/:orderId/cancel",{preHandler:requireAuth},async(req,reply)=>respond(reply,()=>cancelOrder(db,req.user!.id,req.params.orderId)));}
