import { z } from "zod";
import type { FastifyInstance } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { menuQuerySchema, restaurantQuerySchema, searchRestaurants, getMenu } from "../services/catalog.js";
import { requireAuth } from "../plugins/authentication.js";
export function registerCatalogRoutes(app:FastifyInstance,prisma:PrismaClient):void{
 app.get("/api/restaurants",{preHandler:requireAuth},async(req,reply)=>{const parsed=restaurantQuerySchema.safeParse(req.query);if(!parsed.success)return reply.code(400).send({error:"Invalid restaurant query",details:parsed.error.issues});try{return {data:await searchRestaurants(prisma,parsed.data)};}catch{return reply.code(500).send({error:"Restaurant search failed"});}});
 app.get<{Params:{restaurantId:string}}>("/api/restaurants/:restaurantId/menu",{preHandler:requireAuth},async(req,reply)=>{const id=req.params.restaurantId;if(!zString(id))return reply.code(400).send({error:"Invalid restaurant ID"});const parsed=menuQuerySchema.safeParse(req.query);if(!parsed.success)return reply.code(400).send({error:"Invalid menu query",details:parsed.error.issues});const preference=req.user!.dietary;if(!preference)return reply.code(400).send({error:"Dietary profile is missing"});const result=await getMenu(prisma,id,parsed.data.diet??preference.diet as "veg"|"jain"|"eggetarian"|"nonveg",preference.allergens,parsed.data);if(!result)return reply.code(404).send({error:"Restaurant not found"});return {data:result};});
}
function zString(value:string):boolean{return /^[A-Za-z0-9_-]{1,80}$/.test(value)}



