import { randomUUID } from "node:crypto";
import type { PrismaClient, Diet } from "@prisma/client";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { searchRestaurants, getMenu, restaurantQuerySchema, menuQuerySchema } from "../services/catalog.js";
import { addCartItem, getCart, cartItemSchema } from "../services/cart.js";
import { previewOrder, placeOrder, trackOrder, cancelOrder } from "../services/orders.js";

type User={id:string;city:string;budget:number;dietary:{diet:string;allergens:string[]}|null};
export const requiredToolNames=["search_restaurants","get_menu","add_to_cart","view_cart","preview_order","place_order","track_order","cancel_order"] as const;
const json=(value:unknown)=>({content:[{type:"text" as const,text:JSON.stringify(value)}],structuredContent:{result:value}});
export function createMcpServer(db:PrismaClient,user:User){
 const server=new McpServer({name:"twiggy-commerce",version:"1.0.0"});
 server.registerTool("search_restaurants",{description:"Search seeded restaurants with optional city, name, cuisine, open, rating, and price filters.",inputSchema:{page:z.number().int().min(1).default(1),limit:z.number().int().min(1).max(100).default(20),city:z.string().optional(),name:z.string().optional(),cuisine:z.string().optional(),open:z.boolean().optional(),ratingMin:z.number().min(0).max(5).optional(),ratingMax:z.number().min(0).max(5).optional(),priceBand:z.number().int().min(1).max(4).optional()}},async a=>json(await searchRestaurants(db,restaurantQuerySchema.parse({...a,open:a.open===undefined?undefined:String(a.open)}))));
 server.registerTool("get_menu",{description:"Get a restaurant menu filtered by the authenticated user's diet and allergens, with optional price and spice limits.",inputSchema:{restaurantId:z.string().regex(/^R\d{3}$/),page:z.number().int().min(1).default(1),limit:z.number().int().min(1).max(100).default(20),diet:z.enum(["veg","jain","eggetarian","nonveg"]).optional(),maxPrice:z.number().int().min(0).optional(),maxSpiceLevel:z.number().int().min(1).max(5).optional()}},async a=>{if(!user.dietary)throw Error("Dietary profile missing");const q=menuQuerySchema.parse({page:a.page,limit:a.limit,diet:a.diet,maxPrice:a.maxPrice,maxSpiceLevel:a.maxSpiceLevel});const out=await getMenu(db,a.restaurantId,(q.diet??user.dietary.diet) as Diet,user.dietary.allergens,q);if(!out)throw Error("Restaurant not found");return json(out)});
 server.registerTool("add_to_cart",{description:"Add an eligible dish to the authenticated user's cart.",inputSchema:{dishId:z.string().regex(/^D\d{4}$/),quantity:z.number().int().min(1).max(99)}},async a=>json(await addCartItem(db,user,a.dishId,a.quantity)));
 server.registerTool("view_cart",{description:"View only the authenticated user's current cart and totals.",inputSchema:{}},async()=>json(await getCart(db,user)));
 server.registerTool("preview_order",{description:"Create a time-limited preview after revalidating cart, restaurant, prices, diet, and allergens.",inputSchema:{}},async()=>json(await previewOrder(db,user)));
 server.registerTool("place_order",{description:"Place an order only from an existing, unexpired preview with recorded explicit user confirmation and any required high-value confirmation.",inputSchema:{previewId:z.string().min(20).max(100)}},async a=>json(await placeOrder(db,user.id,a.previewId)));
 server.registerTool("track_order",{description:"Track an order owned by the authenticated user.",inputSchema:{orderId:z.string().min(1).max(100)}},async a=>json(await trackOrder(db,user.id,a.orderId)));
 server.registerTool("cancel_order",{description:"Cancel an owned order only while its status permits cancellation.",inputSchema:{orderId:z.string().min(1).max(100)}},async a=>json(await cancelOrder(db,user.id,a.orderId)));
 return server;
}
export function createMcpTransport(){return new StreamableHTTPServerTransport({sessionIdGenerator:()=>randomUUID()});}

