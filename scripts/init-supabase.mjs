import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const schemaPath = join(root, "supabase", "schema.sql");
const schema = await readFile(schemaPath, "utf8");

console.log("Direct database-password access is no longer used.");
console.log("Open the Supabase Dashboard > SQL Editor, paste the contents of:");
console.log(schemaPath);
console.log("Run the SQL there once. No DATABASE_URL is required.");
console.log(`Schema loaded locally (${schema.length.toLocaleString("en")} characters).`);
