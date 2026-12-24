import { join } from "node:path";
import { createApp } from "./app.js";
import { database, loadEnv, rootPath, RuntimeEnv } from "./runtime.js";

loadEnv();
const env = RuntimeEnv.parse(process.env);
const { pool, db } = database(env.DATABASE_URL);
const app = await createApp({
  db, webOrigin: env.WEB_ORIGIN, configDir: join(rootPath, "config"), redisUrl: env.REDIS_URL,
});
const shutdown = async () => {
  await app.close();
  await pool.end();
};
process.once("SIGINT", () => { void shutdown(); });
process.once("SIGTERM", () => { void shutdown(); });
await app.listen(env.SERVER_PORT, "127.0.0.1");
console.log("API listening at http://127.0.0.1:" + env.SERVER_PORT + "/api");
