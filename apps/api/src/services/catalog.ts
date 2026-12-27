import { z } from "zod";
import type { Prisma, PrismaClient } from "@prisma/client";
import type { Diet, VegType } from "@prisma/client";

const pageFields = { page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20) };
export const restaurantQuerySchema = z.object({ ...pageFields, city:z.string().trim().min(1).optional(), name:z.string().trim().min(1).optional(), cuisine:z.string().trim().min(1).optional(), open:z.enum(["true","false"]).optional(), ratingMin:z.coerce.number().min(0).max(5).optional(), ratingMax:z.coerce.number().min(0).max(5).optional(), priceBand:z.coerce.number().int().min(1).max(4).optional() }).strict();
export const menuQuerySchema = z.object({ ...pageFields, diet:z.enum(["veg","jain","eggetarian","nonveg"]).optional(), maxPrice:z.coerce.number().int().min(0).optional(), maxSpiceLevel:z.coerce.number().int().min(1).max(5).optional() }).strict();
export function allowedVegTypes(diet: Diet): VegType[] { if(diet==="veg"||diet==="jain")return ["veg"]; if(diet==="eggetarian")return ["veg","egg"];return ["veg","egg","nonveg"]; }
export async function searchRestaurants(prisma:PrismaClient,q:z.infer<typeof restaurantQuerySchema>){
 const where:Prisma.RestaurantWhereInput={...(q.city?{city:{contains:q.city,mode:"insensitive"}}:{}),...(q.name?{name:{contains:q.name,mode:"insensitive"}}:{}),...(q.cuisine?{cuisine:{contains:q.cuisine,mode:"insensitive"}}:{}),...(q.open?{isOpen:q.open==="true"}:{}),...(q.priceBand?{priceBand:q.priceBand}:{}),...((q.ratingMin!==undefined||q.ratingMax!==undefined)?{rating:{...(q.ratingMin!==undefined?{gte:q.ratingMin}:{}),...(q.ratingMax!==undefined?{lte:q.ratingMax}:{})}}:{})};
 const [total,items]=await prisma.$transaction([prisma.restaurant.count({where}),prisma.restaurant.findMany({where,skip:(q.page-1)*q.limit,take:q.limit,orderBy:{id:"asc"},select:{id:true,name:true,city:true,cuisine:true,description:true,lat:true,lng:true,rating:true,openHours:true,isOpen:true,priceBand:true}})]); return {items,page:q.page,limit:q.limit,total,totalPages:Math.ceil(total/q.limit)};
}
export async function getMenu(prisma:PrismaClient,restaurantId:string,diet:Diet,allergens:string[],q:z.infer<typeof menuQuerySchema>){
 const restaurant=await prisma.restaurant.findUnique({where:{id:restaurantId},select:{id:true,name:true,city:true,isOpen:true}}); if(!restaurant)return null;
 const excluded=allergens.map(a=>a.toLocaleLowerCase()); const rows=await prisma.dish.findMany({where:{restaurantId,vegType:{in:allowedVegTypes(diet)},...(diet==="jain"?{jainFriendly:true}:{}),...(q.maxPrice!==undefined?{price:{lte:q.maxPrice}}:{}),...(q.maxSpiceLevel!==undefined?{spiceLevel:{lte:q.maxSpiceLevel}}:{})},orderBy:{id:"asc"},select:{id:true,restaurantId:true,name:true,vegType:true,jainFriendly:true,spiceLevel:true,allergens:true,price:true,prepMinutes:true,rating:true}});
 const eligible=rows.filter(d=>!d.allergens.some(a=>excluded.includes(a.toLocaleLowerCase()))); const total=eligible.length; return {restaurant,dishes:eligible.slice((q.page-1)*q.limit,q.page*q.limit),page:q.page,limit:q.limit,total,totalPages:Math.ceil(total/q.limit)};
}
