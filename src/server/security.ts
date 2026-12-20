import { randomBytes, scrypt, createHash, timingSafeEqual } from "node:crypto";
export const token = () => randomBytes(32).toString("hex");
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export async function password(value: string, salt = token()) {
  const buf = await new Promise<Buffer>((resolve, reject) =>
    scrypt(value, salt, 64, { N: 65536, maxmem: 128 * 1024 * 1024 }, (e, b) =>
      e ? reject(e) : resolve(b),
    ),
  );
  return salt + ":" + buf.toString("hex");
}
export async function matches(value: string, stored: string) {
  const digest = await password(value, stored.split(":")[0]);
  return (
    stored.length === digest.length &&
    timingSafeEqual(Buffer.from(digest), Buffer.from(stored))
  );
}
