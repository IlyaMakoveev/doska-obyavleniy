import { NextResponse } from "next/server";
import { z } from "zod";
import { transaction, rate, check, Failure } from "../../server/db";
import { auth, authSchema } from "../../server/auth";
import { action } from "../../server/actions";
import { upload } from "../../server/media";
export async function POST(req: Request) {
  try {
    const origin = req.headers.get("origin");
    check(
      origin && origin === new URL(process.env.APP_URL!).origin,
      "Неверный адрес сайта",
    );
    const ip =
      process.env.TRUST_PROXY === "1"
        ? req.headers.get("x-real-ip") || "unknown"
        : "local";
    const isJson = req.headers
      .get("content-type")
      ?.startsWith("application/json");
    if (!isJson) {
      await rate("upload" + ip, 90);
      return NextResponse.json(
        await transaction(async (db, u) => {
          check(u, "Войдите на сайт", 401);
          return upload(db, req);
        }),
      );
    }
    check(
      Number(req.headers.get("content-length")) <= 65536,
      "Слишком большой запрос",
      413,
    );
    const raw = await req.json();
    const op = z.string().max(40).parse(raw?.action);
    const login = authSchema.shape.action.safeParse(op).success;
    await rate((login ? "auth" : "write") + ip, login ? 100 : 900);
    if (login && raw.email)
      await rate("mail" + z.string().toLowerCase().parse(raw.email), 15);
    const result = await transaction(async (db, u) => {
      if (login) return auth(db, authSchema.parse(raw));
      check(u, "Войдите на сайт", 401);
      return action(db, u, op, raw);
    });
    return NextResponse.json(result);
  } catch (e) {
    let err = e;
    if (e instanceof z.ZodError || e instanceof SyntaxError)
      err = new Failure("Проверьте поля и длину текста", 422);
    if (e instanceof Error && "code" in e) {
      if (e.code === "23505")
        err = new Failure("Такая запись уже существует", 409);
      if (e.code === "42501") err = new Failure("Недостаточно прав", 403);
    }
    if (!(err instanceof Failure)) {
      console.error(
        "API error",
        err instanceof Error && "code" in err ? err.code : "unexpected",
      );
      err = new Failure("Не удалось выполнить запрос", 500);
    }
    const problem = err as Failure;
    return NextResponse.json(
      { error: problem.message },
      { status: problem.status },
    );
  }
}
