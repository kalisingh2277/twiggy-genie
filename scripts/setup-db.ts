/** Creates the tables and loads the dataset into DATABASE_URL. Safe to run again. */
import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import * as schema from "../src/db/schema";
import { seedCatalogue } from "../src/db/seed";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("Set DATABASE_URL first (see .env.example)");

const pool = new Pool({ connectionString: url, max: 1 });
const db = drizzle(pool, { schema });
await migrate(db, { migrationsFolder: "drizzle" });
console.log("Seeded", await seedCatalogue(db));
await pool.end();
