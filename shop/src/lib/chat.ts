import { api, ApiError } from "./billing";

export const maxLength = 2000;
export type ChatMessage = { id: number; author: "BUYER" | "STAFF"; body: string; createdAt: string; clientId: string | null };
export type ChatThread = { account: string | null; started: boolean; status: "OPEN" | "RESOLVED"; unread: number; more: boolean; messages: ChatMessage[] };
/** Pesan yang belum terlihat di jawaban server. clientId tetap sama saat dikirim ulang, jadi server menyimpannya sekali. */
export type Outgoing = { clientId: string; text: string; account: string | null; state: "sending" | "failed" | "sent"; error?: string };

const codeOf = (error: unknown) => error instanceof ApiError ? error.code : "";
export const accountChanged = (error: unknown) => codeOf(error) === "ACCOUNT_CHANGED";
export function explain(error: unknown) {
  switch (codeOf(error)) {
    case "LIMIT": return "Terlalu banyak pesan. Tunggu sebentar, lalu kirim ulang.";
    case "INVALID_INPUT": return "Pesan tidak bisa dikirim. Periksa isinya.";
    case "ACCOUNT_CHANGED": return "Akun di browser ini berubah.";
    default: return error instanceof ApiError ? "Pesan gagal dikirim. Coba lagi." : (error as Error).message;
  }
}

export const chat = {
  read: (limit: number) => api<ChatThread>("chat?limit=" + limit),
  markRead: (account: string | null, upTo: number) => api("chat/read", { account, upTo }),
  async send({ clientId, text, account }: Outgoing) {
    const deliver = () => api("chat/messages", { clientId, text, account });
    try { await deliver(); }
    catch (error) {
      if (codeOf(error) !== "CHAT_START") throw error;
      // Tamu mendapat token lebih dulu, lalu pesan yang sama dikirim ulang.
      await api("chat/start", {});
      await deliver();
    }
  },
};

/** Pesan tamu yang belum terkirim ikut pindah saat ia masuk. Milik akun lain tetap tersimpan tetapi tidak tampil. */
export const adopt = (queue: Outgoing[], account: string | null) =>
  account ? queue.map(m => m.account === null ? { ...m, account } : m) : queue;
/** Yang sudah ada di server tidak ditampilkan dua kali. */
export const waiting = (queue: Outgoing[], account: string | null, thread: ChatThread | null) =>
  queue.filter(m => m.account === account && !thread?.messages.some(x => x.clientId === m.clientId));
