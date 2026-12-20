import { readFile } from "node:fs/promises";
import { transaction } from "../../../server/db";
import { dir } from "../../../server/media";
import { z } from "zod";
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (
    z.uuid().safeParse(id).success &&
    (await transaction(
      async (db) =>
        (
          await db.query("select 1 from assets where path=$1 and active", [
            "/media/" + id,
          ])
        ).rowCount,
    ))
  ) {
    const size = new URL(req.url).searchParams.has("full") ? 1920 : 600;
    const bytes = await readFile(dir + "/" + id + "-" + size + ".webp").catch(
      () => null,
    );
    if (bytes)
      return new Response(new Uint8Array(bytes), {
        headers: {
          "Content-Type": "image/webp",
          "Cache-Control": "private, no-store",
        },
      });
  }
  return new Response(null, { status: 404 });
}
