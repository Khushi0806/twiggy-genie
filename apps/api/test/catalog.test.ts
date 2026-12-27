import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { buildApp } from "../src/api.js";
import { allowedVegTypes, getMenu, menuQuerySchema, restaurantQuerySchema, searchRestaurants } from "../src/services/catalog.js";

const baseRestaurants=[
 {id:"R001",name:"Dosa House",city:"Pune",cuisine:"South Indian",description:"Dosa",lat:18.5,lng:73.8,rating:4.7,openHours:"10:00-23:00",isOpen:true,priceBand:2},
 {id:"R002",name:"Closed Curry",city:"Mumbai",cuisine:"North Indian",description:"Curry",lat:19.1,lng:72.9,rating:3.8,openHours:"10:00-22:00",isOpen:false,priceBand:4},
];
const dishes=[
 {id:"D0001",restaurantId:"R001",name:"Plain dosa",vegType:"veg",jainFriendly:true,spiceLevel:1,allergens:[],price:100,prepMinutes:10,rating:4.1},
 {id:"D0002",restaurantId:"R001",name:"Egg dosa",vegType:"egg",jainFriendly:false,spiceLevel:2,allergens:["egg"],price:180,prepMinutes:12,rating:4.2},
 {id:"D0003",restaurantId:"R001",name:"Chicken curry",vegType:"nonveg",jainFriendly:false,spiceLevel:5,allergens:["peanut","milk"],price:400,prepMinutes:20,rating:4.5},
 {id:"D0004",restaurantId:"R001",name:"Paneer dosa",vegType:"veg",jainFriendly:false,spiceLevel:3,allergens:["milk"],price:250,prepMinutes:12,rating:4.0},
];
function mockedDb(){const tx=vi.fn(async([countOp,listOp]:any[])=>Promise.all([countOp,listOp]));const count=vi.fn().mockResolvedValue(2);const findMany=vi.fn().mockResolvedValue(baseRestaurants);const restaurantFindUnique=vi.fn().mockImplementation(async({where}:any)=>baseRestaurants.find(r=>r.id===where.id)??null);const dishFindMany=vi.fn().mockResolvedValue(dishes);const userFindUnique=vi.fn().mockResolvedValue({id:"user1",city:"Pune",budget:500,dietary:{diet:"veg",allergens:[]}});return {db:{restaurant:{count,findMany,findUnique:restaurantFindUnique},dish:{findMany:dishFindMany},user:{findUnique:userFindUnique},$transaction:tx} as unknown as PrismaClient,tx,count,findMany,restaurantFindUnique,dishFindMany,userFindUnique};}
const query={page:1,limit:20};

describe("Stage B catalog services",()=>{
 it("restaurant search maps city/name/cuisine/open/rating/price filters",async()=>{const m=mockedDb();const parsed=restaurantQuerySchema.parse({...query,city:"Pune",name:"Dosa",cuisine:"South",open:"true",ratingMin:"4",priceBand:"2"});await searchRestaurants(m.db,parsed);expect(m.findMany.mock.calls[0]![0].where).toMatchObject({city:{contains:"Pune"},name:{contains:"Dosa"},cuisine:{contains:"South"},isOpen:true,rating:{gte:4},priceBand:2});});
 it("restaurant result is paginated with original IDs",async()=>{const m=mockedDb();const out=await searchRestaurants(m.db,restaurantQuerySchema.parse({page:"2",limit:"1"}));expect(m.findMany.mock.calls[0]![0]).toMatchObject({skip:1,take:1});expect(out.items.map(x=>x.id)).toEqual(["R001","R002"]);});
 it("query validation rejects invalid open/rating/price/page/unknown values",()=>{for(const q of [{open:"sometimes"},{ratingMin:"6"},{priceBand:"5"},{page:"0"},{unexpected:"x"}])expect(restaurantQuerySchema.safeParse(q).success).toBe(false);expect(menuQuerySchema.safeParse({maxPrice:"-1"}).success).toBe(false);expect(menuQuerySchema.safeParse({maxSpiceLevel:"6"}).success).toBe(false);});
 it("returns only original menu dish IDs and 404 source when restaurant is missing",async()=>{const m=mockedDb();const result=await getMenu(m.db,"R001","nonveg",[],menuQuerySchema.parse(query));expect(result?.dishes.map(d=>d.id)).toEqual(["D0001","D0002","D0003","D0004"]);expect(await getMenu(m.db,"R999","veg",[],menuQuerySchema.parse(query))).toBeNull();});
 it.each([["veg",["veg"]],["jain",["veg"]],["eggetarian",["veg","egg"]],["nonveg",["veg","egg","nonveg"]]] as const)("diet %s maps to %j",(diet,expected)=>expect(allowedVegTypes(diet as any)).toEqual(expected));
 it("jain menu applies jain-friendly in its database query",async()=>{const m=mockedDb();await getMenu(m.db,"R001","jain",[],menuQuerySchema.parse(query));expect(m.dishFindMany.mock.calls[0]![0].where).toMatchObject({vegType:{in:["veg"]},jainFriendly:true});});
 it("excludes allergens case-insensitively, including multiple allergens",async()=>{const m=mockedDb();const result=await getMenu(m.db,"R001","nonveg",["PEANUT","milk"],menuQuerySchema.parse(query));expect(result?.dishes.map(d=>d.id)).toEqual(["D0001","D0002"]);});
 it("applies max price and spice filters in database query",async()=>{const m=mockedDb();await getMenu(m.db,"R001","nonveg",[],menuQuerySchema.parse({maxPrice:"250",maxSpiceLevel:"2"}));expect(m.dishFindMany.mock.calls[0]![0].where).toMatchObject({price:{lte:250},spiceLevel:{lte:2}});});
});

describe("Stage B authenticated endpoints",()=>{
 it("requires bearer auth for restaurant search and menu (missing and invalid)",async()=>{const m=mockedDb();const app=buildApp(m.db);for(const url of ["/api/restaurants","/api/restaurants/R001/menu"]){expect((await app.inject({url})).statusCode).toBe(401);expect((await app.inject({url,headers:{authorization:"Bearer invalid"}})).statusCode).toBe(401);}await app.close();});
 it("serves restaurant search with pagination and rejects invalid query",async()=>{const m=mockedDb();const app=buildApp(m.db);const token="A".repeat(43);const headers={authorization:`Bearer ${token}`};const response=await app.inject({url:"/api/restaurants?city=Pune&page=2&limit=5",headers});expect(response.statusCode).toBe(200);expect(response.json().data.page).toBe(2);expect((await app.inject({url:"/api/restaurants?priceBand=8",headers})).statusCode).toBe(400);await app.close();});
 it("serves filtered menu and handles unknown restaurant",async()=>{const m=mockedDb();const app=buildApp(m.db);const headers={authorization:`Bearer ${"A".repeat(43)}`};expect((await app.inject({url:"/api/restaurants/R001/menu?diet=veg",headers})).statusCode).toBe(200);expect((await app.inject({url:"/api/restaurants/R999/menu",headers})).statusCode).toBe(404);await app.close();});
});

