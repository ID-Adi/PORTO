import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { and, eq, lte } from "drizzle-orm";
import { verification } from "../db/schema/auth.js";
import type { sendMail } from "../lib/mailer.js";
import type { ShopDb } from "./database.js";

export type CodeTarget = { kind: "register"; email: string } | { kind: "change"; email: string; sessionId: string };
const minute = 60_000;

export function createCodes(db: ShopDb, secret: string, deliver: typeof sendMail) {
  const digest = (value: string) => createHmac("sha256", secret).update(value).digest("hex");
  function key(target: CodeTarget) {
    const binding = target.kind === "register" ? target.email : target.email + ":" + target.sessionId;
    return "shop:" + target.kind + ":" + digest(binding);
  }

  async function issue(target: CodeTarget) {
    const id = key(target);
    const code = randomInt(100_000, 1_000_000).toString();
    const value = digest(id + ":" + code) + ":0";
    const fields = { value, expiresAt: new Date(Date.now() + 10 * minute), updatedAt: new Date() };
    // Only one live code per target, including across multiple API processes.
    const inserted = await db.insert(verification).values({ id, identifier: id, ...fields })
      .onConflictDoUpdate({ target: verification.id, set: fields,
        setWhere: lte(verification.updatedAt, new Date(Date.now() - minute)) })
      .returning({ id: verification.id });
    if (!inserted.length) return "limited";
    const purpose = target.kind === "register" ? "membuat akun" : "mengganti kata sandi";
    try {
      await deliver({
        to: target.email,
        subject: "Verifikasi untuk " + purpose + " PAWA Shop",
        text: [
          "Kode verifikasi untuk " + purpose + " PAWA Shop:",
          code, "", "Kode ini berlaku selama 10 menit dan hanya bisa dipakai sekali.",
          "Jangan bagikan kode ini kepada siapa pun. Abaikan jika kamu tidak meminta kode.",
        ].join("\n"),
      });
      return "sent";
    } catch {
      await db.delete(verification).where(and(eq(verification.id, id), eq(verification.value, value)));
      return "failed";
    }
  }

  async function consume(target: CodeTarget, code: string) {
    const id = key(target);
    return db.transaction(async tx => {
      const where = eq(verification.id, id);
      const [row] = await tx.select().from(verification).where(where).for("update");
      if (!row) return false;
      const [expected, attempts] = row.value.split(":");
      const valid = row.expiresAt.getTime() > Date.now();
      const matches = valid && timingSafeEqual(Buffer.from(expected), Buffer.from(digest(id + ":" + code)));
      if (matches || !valid || Number(attempts) >= 4) {
        await tx.delete(verification).where(where);
      } else {
        await tx.update(verification).set({ value: expected + ":" + (Number(attempts) + 1) }).where(where);
      }
      return matches;
    });
  }
  return { issue, consume };
}
