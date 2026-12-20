import { cookies } from "next/headers";
import { appendFile, mkdir } from "node:fs/promises";
import nodemailer from "nodemailer";
import { z } from "zod";
import { hash, matches, password, token } from "./security";
import { check, type DB } from "./db";
const secret = z.string().min(10).max(128);
export const authSchema = z.object({
  action: z.enum(["register", "login", "forgot", "verify", "reset", "logout"]),
  email: z.email().max(254).toLowerCase().optional(),
  name: z.string().trim().min(2).max(48).optional(),
  password: secret.optional(),
  code: z.string().length(64).optional(),
});
async function issue(db: DB, id: string, kind: string) {
  const key = token();
  await db.query("insert into sessions values($1,$2,$3,now()+$4::interval)", [
    hash(key),
    id,
    kind,
    kind === "login" ? "14 days" : "30 minutes",
  ]);
  return key;
}
async function mail(email: string, kind: string, key: string) {
  const url = new URL("/auth", process.env.APP_URL);
  url.searchParams.set("mode", kind);
  url.hash = key;
  const subject =
    kind === "verify" ? "Подтвердите адрес для доски ФВТ" : "Смена пароля ФВТ";
  const text = subject + " — " + url.href + "\nСсылка действует 30 минут.";
  if (
    process.env.LOCAL_MAIL === "1" &&
    ["localhost", "127.0.0.1"].includes(url.hostname)
  ) {
    await mkdir(".local", { recursive: true, mode: 0o700 });
    await appendFile(".local/mail.txt", email + " " + text + "\n", {
      mode: 0o600,
    });
  } else {
    check(
      process.env.SMTP_URL && process.env.MAIL_FROM,
      "Не настроена отправка почты",
      503,
    );
    await nodemailer
      .createTransport(process.env.SMTP_URL)
      .sendMail({ from: process.env.MAIL_FROM, to: email, text, subject });
  }
}
export async function auth(db: DB, d: z.infer<typeof authSchema>) {
  const jar = await cookies();
  const { action, email } = d;
  if (action === "logout") {
    await db.query("delete from sessions where token=$1", [
      hash(jar.get("sid")?.value || ""),
    ]);
    jar.delete("sid");
    return { url: "/" };
  }
  if (action === "reset" || action === "verify") {
    const uid = (
      await db.query(
        "delete from sessions where kind=$1 and token=$2 and expires>now() returning uid",
        [action, hash(d.code || "")],
      )
    ).rows[0]?.uid;
    check(uid, "Ссылка недействительна или устарела", 410);
    if (action === "reset") {
      await db.query(
        "update profiles set password=$1,verified=true where id=$2",
        [await password(secret.parse(d.password)), uid],
      );
      await db.query("delete from sessions where uid=$1", [uid]);
    } else
      await db.query("update profiles set verified=true where id=$1", [uid]);
    return { message: "Готово! Теперь войдите в свой аккаунт." };
  }
  check(email, "Укажите почту", 400);
  if (action === "register") {
    check(d.name, "Введите имя", 400);
    await db.query(
      "insert into profiles(name,email,password) values($1,$2,$3) on conflict(email) do update set name=excluded.name,password=excluded.password where not profiles.verified and profiles.password<>'!'",
      [d.name, email, await password(secret.parse(d.password))],
    );
  }
  const u = (
    await db.query(
      "select id,password,verified,blocked_until>now() as blocked from profiles where email=$1 and password<>'!'",
      [email],
    )
  ).rows[0];
  if (action === "login") {
    check(
      (await matches(secret.parse(d.password), u?.password || "!")) && u,
      "Проверьте почту и пароль",
      401,
    );
    check(
      u.verified && !u.blocked,
      "Подтвердите почту или дождитесь окончания блокировки",
    );
    const sid = await issue(db, u.id, "login");
    jar.set("sid", sid, {
      httpOnly: true,
      secure: process.env.APP_URL?.startsWith("https:"),
      sameSite: "lax",
      path: "/",
      maxAge: 1209600,
    });
    return { url: "/profile" };
  }
  if (u && (!u.verified || action === "forgot")) {
    const kind = action === "forgot" ? "reset" : "verify";
    await db.query(
      "delete from sessions where uid=$1 and kind in ('verify','reset')",
      [u.id],
    );
    await mail(email, kind, await issue(db, u.id, kind));
  }
  return {
    message:
      "Если адрес подходит, ссылка придёт на почту." +
      (process.env.LOCAL_MAIL === "1"
        ? " Локальное письмо в .local/mail.txt"
        : ""),
  };
}
