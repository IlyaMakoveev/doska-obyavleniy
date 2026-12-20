import { Pool, type PoolClient } from "pg";
import { cookies } from "next/headers";
import { hash } from "./security";
import type { User } from "../model";
const shared = globalThis as typeof globalThis & { fvt?: Pool };
const pool = (shared.fvt ??= new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  statement_timeout: 10000,
}));
export class Failure extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export function check(
  value: unknown,
  msg = "Действие недоступно",
  code = 403,
): asserts value {
  if (!value) throw new Failure(msg, code);
}
export type DB = PoolClient;
export async function transaction<T>(
  work: (db: DB, user: User | undefined) => Promise<T>,
) {
  const sid = (await cookies()).get("sid")?.value || "";
  const db = await pool.connect();
  try {
    await db.query("begin");
    const u: User | undefined = (
      await db.query(
        "select id,email,name,role,avatar,contact,anonymous from profiles join sessions on uid=id where token=$1 and kind='login' and expires>now() and verified and (blocked_until is null or blocked_until<=now())",
        [hash(sid)],
      )
    ).rows[0];
    if (u) await db.query("select set_config('app.uid',$1,true)", [u.id]);
    const result = await work(db, u);
    await db.query("commit");
    return result;
  } catch (e) {
    await db.query("rollback");
    throw e;
  } finally {
    db.release();
  }
}
export async function rate(key: string, max: number) {
  const r = await pool.query(
    `insert into limits(key,until_at) values($1,now()+interval '10 minutes')
on conflict(key) do update set hits=case when limits.until_at<now() then 1 else limits.hits+1 end,until_at=case when limits.until_at<now() then excluded.until_at else limits.until_at end returning hits`,
    [hash(key)],
  );
  check(
    r.rows[0].hits <= max,
    "Слишком много попыток. Попробуйте через 10 минут.",
    429,
  );
}
