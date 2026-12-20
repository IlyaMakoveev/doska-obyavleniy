import sharp from "sharp";
import { mkdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { check, type DB, Failure } from "./db";
import { audit } from "./posts";
export const dir = process.env.MEDIA_DIR || ".local/media";
export async function upload(db: DB, req: Request) {
  const limit =
    (await db.query("select max_mb from settings")).rows[0].max_mb * 1048576;
  check(
    Number(req.headers.get("content-length")) > 0 &&
      Number(req.headers.get("content-length")) <= limit,
    "Проверьте размер файла",
    413,
  );
  const replace = new URL(req.url).searchParams.get("replace");
  if (replace)
    check(
      (
        await db.query(
          "select 1 from assets where id=$1 and owner is null and level()='admin'",
          [replace],
        )
      ).rowCount,
    );
  const data = Buffer.from(await req.arrayBuffer());
  check(data.length <= limit, "Слишком большой файл", 413);
  const id = randomUUID();
  await mkdir(dir, { recursive: true });
  try {
    const image = sharp(data, { limitInputPixels: 24000000, failOn: "error" });
    const { format, width, height, pages } = await image.metadata();
    check(
      ["jpeg", "png", "gif", "webp"].includes(format) &&
        width <= 8192 &&
        height <= 8192 &&
        (pages || 1) <= 100,
      "Нужен JPEG, PNG, GIF или WebP до 24 Мп",
      415,
    );
    for (const size of [600, 1920])
      await image
        .clone()
        .rotate()
        .resize(size, size, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 87 })
        .toFile(dir + "/" + id + "-" + size + ".webp");
  } catch {
    throw new Failure(
      "Проверьте изображение. Нужен JPEG, PNG, GIF или WebP до 24 Мп.",
      415,
    );
  }

  const path = "/media/" + id;
  if (replace) {
    check(
      (
        await db.query(
          "update assets set path=$1 where id=$2 and owner is null and level()='admin'",
          [path, replace],
        )
      ).rowCount,
    );
    await audit(db, "replace", replace);
    return {};
  }
  return {
    asset: (
      await db.query(
        "insert into assets(id,path,title,category,owner) values($1,$2,'Моё фото','Загрузки',actor()) returning id,path,title,sticker",
        [id, path],
      )
    ).rows[0],
  };
}
