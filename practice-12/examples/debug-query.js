import { readConfig } from "../src/config.js";
import { createPool } from "../src/db.js";
import { createPostgresStore } from "../src/store.js";

const pool = createPool(readConfig().connectionString);
const store = createPostgresStore(pool, { debugSql: true });

try {
  const filters = { completed: false };
  console.log("Фильтр:", filters);
  console.table(await store.listTasks(filters));
} finally {
  await pool.end();
}
