import { z } from "zod";
import { type User, isStaff, templates } from "../model";
import { check, type DB } from "./db";
import { audit, change, identity } from "./posts";
const text = z.string().trim().min(1);
const order = z.coerce.number().int().min(0).max(9999);
const slug = z.string().regex(/^[a-z0-9-]{1,50}$/);
export async function action(db: DB, u: User, op: string, raw: unknown) {
  const query = async (sql: string, p: unknown[]) => {
    const r = await db.query(sql, p);
    check(r.rowCount, "Запись недоступна", 404);
    return r.rows[0];
  };
  if (op === "favorite" || op === "report") {
    const { id } = identity.parse(raw);
    await query(
      "select 1 from announcements where id=$1 and status='published' and expires>now()",
      [id],
    );
    if (op === "report") {
      const { reason } = z.object({ reason: text.max(500) }).parse(raw);
      await query(
        "insert into reports(post,uid,reason) values($1,actor(),$2)",
        [id, reason],
      );
      return { message: "Жалоба отправлена модератору" };
    }
    if (z.object({ on: z.boolean() }).parse(raw).on)
      await db.query(
        "insert into favorites values(actor(),$1) on conflict do nothing",
        [id],
      );
    else
      await db.query("delete from favorites where uid=actor() and post=$1", [
        id,
      ]);
    return {};
  }
  if (op === "profile") {
    const a = z
      .object({
        name: text.max(48),
        contact: z.string().max(200),
        anonymous: z.boolean(),
        avatar: z.string().max(64).nullable(),
      })
      .parse(raw);
    if (a.avatar)
      await query(
        "select 1 from assets where id=$1 and active and (owner=actor() or owner is null)",
        [a.avatar],
      );
    await query(
      "update profiles set name=$1,contact=$2,anonymous=$3,avatar=$4 where id=actor()",
      [a.name, a.contact, a.anonymous, a.avatar],
    );
    return { url: "/profile" };
  }
  if (!["resolve", "user", "category", "settings", "asset"].includes(op))
    return change(db, u, op, raw);
  check(op === "resolve" ? isStaff(u) : u.role === "admin");
  let target = "",
    note = "";
  if (op === "resolve") {
    target = identity.parse(raw).id;
    await query(
      "update reports set resolved=now(),resolver=actor() where id=$1 and resolved is null",
      [target],
    );
  } else if (op === "user") {
    const a = z
      .object({
        id: z.uuid(),
        role: z.enum(["user", "moderator", "admin"]),
        days: z.coerce.number().int().min(-1).max(365),
      })
      .parse(raw);
    check(a.id !== u.id);
    target = a.id;
    note = a.role + " / " + a.days;
    await query(
      "update profiles set role=$1,blocked_until=case when $2::int=-1 then blocked_until when $2::int>0 then now()+$2::int*interval '1 day' end where id=$3",
      [a.role, a.days, a.id],
    );
    await db.query("delete from sessions where uid=$1", [a.id]);
  } else if (op === "category") {
    const a = z
      .object({
        slug,
        name: text.max(40),
        parent: z.union([slug, z.literal("")]),
        active: z.boolean(),
        position: order,
      })
      .parse(raw);
    await db.query("lock table categories in share row exclusive mode");
    if (a.parent) {
      check(a.parent !== a.slug);
      await query(
        "select 1 from categories where slug=$1 and parent is null and not exists(select 1 from categories where parent=$2)",
        [a.parent, a.slug],
      );
    }
    target = a.slug;
    note = a.name;
    await query(
      "insert into categories values($1,$2,$3,$4,$5) on conflict(slug) do update set name=$2,parent=$3,position=$4,active=$5",
      [target, a.name, a.parent || null, a.position, a.active],
    );
  } else if (op === "settings") {
    const a = z
      .object({
        review: z.boolean(),
        max_posts: order.min(1),
        new_limit: order.min(1),
        max_mb: order.min(1).max(10),
        days: order.min(1).max(365),
        enabled: z
          .array(z.enum(Object.keys(templates) as (keyof typeof templates)[]))
          .min(1),
      })
      .parse(raw);
    await query(
      "update settings set review=$1,max_posts=$2,new_limit=$3,max_mb=$4,days=$5",
      [a.review, a.max_posts, a.new_limit, a.max_mb, a.days],
    );
    await query("update templates set active=slug=any($1::text[])", [
      a.enabled,
    ]);
    note = JSON.stringify(a);
  } else {
    const a = z
      .object({
        id: text.max(64),
        title: text.max(70),
        category: text.max(50),
        tags: z.string().max(180),
        active: z.boolean(),
        sticker: z.boolean(),
        position: order,
        license: text.max(150),
        source: text.max(250),
      })
      .parse(raw);
    target = a.id;
    note = a.title;
    await query(
      "update assets set owner=null,title=$1,category=$2,tags=$3,active=$4,sticker=$5,position=$6,license=$7,source=$8 where id=$9 and (owner is null or owner=actor())",
      [
        a.title,
        a.category,
        a.tags,
        a.active,
        a.sticker,
        a.position,
        a.license,
        a.source,
        a.id,
      ],
    );
  }
  await audit(db, op, target, note);
  return {};
}
