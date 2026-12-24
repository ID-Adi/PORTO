import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function key() {
  const value = process.env.SHOP_ENCRYPTION_KEY;
  if (!value || !/^[a-f\d]{64}$/i.test(value)) throw new Error("SHOP_KEY_REQUIRED");
  return Buffer.from(value, "hex");
}

export function seal(data: unknown, binding: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), nonce);
  cipher.setAAD(Buffer.from(binding));
  const value = Buffer.concat([cipher.update(JSON.stringify(data), "utf8"), cipher.final()]);
  return "v1." + Buffer.concat([nonce, cipher.getAuthTag(), value]).toString("base64");
}

export function unseal(value: string, binding: string): unknown {
  if (!value.startsWith("v1.")) throw new Error("INVALID_VERSION");
  const input = Buffer.from(value.slice(3), "base64");
  const decipher = createDecipheriv("aes-256-gcm", key(), input.subarray(0, 12));
  decipher.setAAD(Buffer.from(binding));
  decipher.setAuthTag(input.subarray(12, 28));
  const json = Buffer.concat([decipher.update(input.subarray(28)), decipher.final()]);
  return JSON.parse(json.toString("utf8"));
}
