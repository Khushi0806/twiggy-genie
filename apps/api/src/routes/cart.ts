import type { FastifyInstance } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { addCartItem, CartError, cartItemSchema, getCart, removeCartItem, updateCartItem } from "../services/cart.js";
import { requireAuth } from "../plugins/authentication.js";
export function registerCartRoutes(app:FastifyInstance,prisma:PrismaClient):void{
 const run=async(reply:any,action:()=>Promise<unknown>)=>{try{return {data:await action()};}catch(e){if(e instanceof CartError)return reply.code(e.status).send({error:e.message});return reply.code(500).send({error:"Cart operation failed"});}};
 app.get("/api/cart",{preHandler:requireAuth},async(req,reply)=>run(reply,()=>getCart(prisma,req.user!)));
 app.post("/api/cart/items",{preHandler:requireAuth},async(req,reply)=>{const parsed=cartItemSchema.safeParse(req.body);if(!parsed.success)return reply.code(400).send({error:"Invalid cart item",details:parsed.error.issues});return run(reply,()=>addCartItem(prisma,req.user!,parsed.data.dishId,parsed.data.quantity));});
 app.patch<{Params:{dishId:string}}>("/api/cart/items/:dishId",{preHandler:requireAuth},async(req,reply)=>{const parsed=cartItemSchema.safeParse({...(req.body as object),dishId:req.params.dishId});if(!parsed.success)return reply.code(400).send({error:"Invalid cart item",details:parsed.error.issues});return run(reply,()=>updateCartItem(prisma,req.user!,parsed.data.dishId,parsed.data.quantity));});
 app.delete<{Params:{dishId:string}}>("/api/cart/items/:dishId",{preHandler:requireAuth},async(req,reply)=>run(reply,()=>removeCartItem(prisma,req.user!.id,req.params.dishId)));
}
