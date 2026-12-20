import { Client } from "pg";
import { existsSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
if (!process.env.OWNER_URL) throw Error("Missing OWNER_URL");
const c = new Client({ connectionString: process.env.OWNER_URL });
const dir = process.env.MEDIA_DIR || ".local/media";
const apply = process.argv.includes("--apply");
await c.connect();
try {
  const paths = new Set(
    (
      await c.query("select path from assets where path like '/media/%'")
    ).rows.map((r) => r.path),
  );
  const files = existsSync(dir) ? readdirSync(dir) : [];
  const stale = files.filter(
    (f) =>
      /^[a-f0-9-]{36}-(600|1920)\.webp$/.test(f) &&
      !paths.has("/media/" + f.slice(0, 36)) &&
      Date.now() - statSync(join(dir, f)).mtimeMs > 86400000,
  );
  console.log("Файлов без записи старше суток", stale.length);
  if (apply) {
    for (const f of stale) unlinkSync(join(dir, f));
    await c.query("delete from sessions where expires<now()");
    await c.query("delete from limits where until_at<now()");
  }
} finally {
  await c.end();
}
