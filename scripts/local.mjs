import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
const bin =
  process.env.PG_BIN ||
  [
    "/opt/homebrew/opt/postgresql@17/bin",
    "/usr/local/opt/postgresql@17/bin",
  ].find((p) => existsSync(p + "/initdb"));
const run = (name, ...args) =>
  execFileSync(bin ? bin + "/" + name : name, args, { stdio: "inherit" });
const dir = resolve(".local/pg"),
  port = 55439;
mkdirSync(".local", { recursive: true, mode: 0o700 });
if (process.argv[2] === "stop") {
  run("pg_ctl", "-D", dir, "stop");
  process.exit();
}
const key = () => randomBytes(24).toString("hex");
const write = (name, text) =>
  writeFileSync(name, text, { flag: "wx", mode: 0o600 });
if (!existsSync(dir + "/PG_VERSION")) {
  if (existsSync(".env.local"))
    throw Error("Для внешней базы используйте npm run migrate");
  const owner = key(),
    app = key();
  write(".local/pw", owner);
  run(
    "initdb",
    "-U",
    "fvt_owner",
    "-A",
    "scram-sha-256",
    "--pwfile=.local/pw",
    "-D",
    dir,
    "--locale=en_US.UTF-8",
    "-E",
    "UTF8",
  );
  write(
    ".env.local",
    `DATABASE_URL=postgres://fvt_app:${app}@127.0.0.1:${port}/postgres
OWNER_URL=postgres://fvt_owner:${owner}@127.0.0.1:${port}/postgres
APP_URL=http://127.0.0.1:3000
LOCAL_MAIL=1
`,
  );
}
if (!existsSync(dir + "/postmaster.pid"))
  run(
    "pg_ctl",
    "-D",
    dir,
    "-l",
    resolve(".local/pg.log"),
    "-o",
    `-p ${port} -h 127.0.0.1 -k /tmp`,
    "start",
  );
process.loadEnvFile(".env.local");
for (const key of ["OWNER_URL", "DATABASE_URL"]) {
  const url = new URL(process.env[key]);
  if (url.host !== "127.0.0.1:" + port || url.pathname !== "/postgres")
    throw Error("Для внешней базы используйте npm run migrate");
}
const { Client } = await import("pg");
const db = new Client({ connectionString: process.env.OWNER_URL });
await db.connect();
if (
  !(await db.query("select 1 from pg_roles where rolname='fvt_app'")).rowCount
) {
  const password = new URL(process.env.DATABASE_URL).password;
  if (!/^[a-f0-9]{48}$/.test(password)) throw Error("Local password");
  await db.query("CREATE ROLE fvt_app LOGIN PASSWORD '" + password + "'");
}
await db.end();
