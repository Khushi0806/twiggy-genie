import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { PrismaClient, type Prisma } from "@prisma/client";

interface RestaurantRecord { id: string; name: string; city: string; cuisine: string; description: string; lat: number; lng: number; rating: number; open_hours: string; is_open: boolean; price_band: number }
interface DishRecord { id: string; restaurant_id: string; name: string; veg_type: "veg" | "egg" | "nonveg"; jain_friendly: boolean; spice_level: number; allergens: string[]; price: number; prep_minutes: number; rating: number }
const prisma = new PrismaClient();
const dataDir = resolve(process.cwd(), "../../data/twiggy_genie_v1");
const readJson = async <T>(name: string): Promise<T> => JSON.parse(await readFile(resolve(dataDir, name), "utf8")) as T;
async function main(): Promise<void> {
  const restaurants = await readJson<RestaurantRecord[]>("restaurants.json");
  const dishes = await readJson<DishRecord[]>("dishes.json");
  if (restaurants.length !== 120 || dishes.length !== 3000) throw new Error(`Unexpected dataset counts: ${restaurants.length} restaurants, ${dishes.length} dishes`);
  const restaurantRows: Prisma.RestaurantCreateManyInput[] = restaurants.map(r => ({ id:r.id, name:r.name, city:r.city, cuisine:r.cuisine, description:r.description, lat:r.lat, lng:r.lng, rating:r.rating, openHours:r.open_hours, isOpen:r.is_open, priceBand:r.price_band }));
  const dishRows: Prisma.DishCreateManyInput[] = dishes.map(d => ({ id:d.id, restaurantId:d.restaurant_id, name:d.name, vegType:d.veg_type, jainFriendly:d.jain_friendly, spiceLevel:d.spice_level, allergens:d.allergens, price:d.price, prepMinutes:d.prep_minutes, rating:d.rating }));
  for (let i=0; i<restaurantRows.length; i+=500) await prisma.restaurant.createMany({ data:restaurantRows.slice(i,i+500), skipDuplicates:true });
  for (let i=0; i<dishRows.length; i+=500) await prisma.dish.createMany({ data:dishRows.slice(i,i+500), skipDuplicates:true });
  const [restaurantCount,dishCount,ids] = await Promise.all([
    prisma.restaurant.count(), prisma.dish.count(), prisma.$queryRaw<Array<{id:string}>>`SELECT id FROM "Restaurant" WHERE id IN ('R001','R120') UNION ALL SELECT id FROM "Dish" WHERE id IN ('D0001','D3000') ORDER BY id`,
  ]);
  if (restaurantCount!==120 || dishCount!==3000 || ids.length!==4) throw new Error(`Seed verification failed: ${restaurantCount} restaurants, ${dishCount} dishes, ${ids.length} boundary IDs`);
  console.log(JSON.stringify({restaurantCount,dishCount,boundaryIds:ids.map(row=>row.id).sort()},null,2));
}
main().catch((error:unknown)=>{ console.error(error); process.exitCode=1; }).finally(async()=>prisma.$disconnect());
