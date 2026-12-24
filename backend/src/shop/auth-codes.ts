import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { and, eq, lte } from "drizzle-orm";
import { verification } from "../db/schema/auth.js";
import { accountMail } from "../lib/account-mail.js";
import type { sendMail } from "../lib/mailer.js";
import type { ShopDb } from "./database.js";

export type CodeTarget = { kind: "register"; email: string } | { kind: "change"; email: string; sessionId: string }
  // Dua jenis terakhir milik akun pawa.my.id, lihat routes/account.ts.
  | { kind: "reset"; email: string } | { kind: "verify"; email: string; userId: string };
const minute = 60_000;

function message(target: CodeTarget, code: string) {
  if (target.kind === "reset") {
    return accountMail("Kode reset password pawa.my.id",
      "Gunakan kode ini untuk membuat password baru akun pawa.my.id.", code);
  }
  if (target.kind === "verify") {
    return accountMail("Verifikasi email akun pawa.my.id",
      "Gunakan kode ini untuk memastikan alamat email ini milikmu.", code);
  }
  const purpose = target.kind === "register" ? "membuat akun" : "mengganti kata sandi";
  return {
    subject: "Verifikasi untuk " + purpose + " PAWA Shop",
    text: [
      "Kode verifikasi untuk " + purpose + " PAWA Shop:",
      code, "", "Kode ini berlaku selama 10 menit dan hanya bisa dipakai sekali.",
      "Jangan bagikan kode ini kepada siapa pun. Abaikan jika kamu tidak meminta kode.",
    ].join("\n"),
  };
}

export function createCodes(db: ShopDb, secret: string, deliver: typeof sendMail) {
  const digest = (value: string) => createHmac("sha256", secret).update(value).digest("hex");
  function key(target: CodeTarget) {
    const owner = target.kind === "change" ? target.sessionId : target.kind === "verify" ? target.userId : "";
    const scope = target.kind === "reset" || target.kind === "verify" ? "account:" : "shop:";
    return scope + target.kind + ":" + digest(owner ? target.email + ":" + owner : target.email);
  }

  async function issue(target: CodeTarget) {
    const id = key(target);
    // Reset bisa diminta tanpa sesi, jadi kodenya lebih panjang supaya tebakan berulang tidak realistis.
    const code = (target.kind === "reset" ? randomInt(10_000_000, 100_000_000) : randomInt(100_000, 1_000_000)).toString();
    const value = digest(id + ":" + code) + ":0";
    const fields = { value, expiresAt: new Date(Date.now() + 10 * minute), updatedAt: new Date() };
    // Only one live code per target, including across multiple API processes.
    const inserted = await db.insert(verification).values({ id, identifier: id, ...fields })
      .onConflictDoUpdate({ target: verification.id, set: fields,
        setWhere: lte(verification.updatedAt, new Date(Date.now() - minute)) })
      .returning({ id: verification.id });
    if (!inserted.length) return "limited";
    try {
      await deliver({ to: target.email, ...message(target, code) });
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
