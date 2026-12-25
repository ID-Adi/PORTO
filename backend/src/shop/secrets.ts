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

/** Untuk isi berkas. Byte pertama adalah versi format. */
export function sealBytes(data: Uint8Array, binding: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), nonce);
  cipher.setAAD(Buffer.from(binding));
  const value = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([Buffer.from([1]), nonce, cipher.getAuthTag(), value]);
}

export function unsealBytes(value: Buffer, binding: string) {
  if (value[0] !== 1) throw new Error("INVALID_VERSION");
  const decipher = createDecipheriv("aes-256-gcm", key(), value.subarray(1, 13));
  decipher.setAAD(Buffer.from(binding));
  decipher.setAuthTag(value.subarray(13, 29));
  return Buffer.concat([decipher.update(value.subarray(29)), decipher.final()]);
}
