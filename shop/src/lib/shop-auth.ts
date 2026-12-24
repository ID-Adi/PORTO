export type User = { email: string };
export type Session = { user: User | null };
export class AccountError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export const base = process.env.NEXT_PUBLIC_BACKEND_URL ??
  (process.env.NODE_ENV === "development" ? "http://localhost:4002" : "");
const unavailable = "Layanan akun belum terhubung. Coba lagi nanti.";

async function request<T>(path: string, body?: Record<string, string>): Promise<T> {
  if (!base) throw new AccountError(unavailable, 503);
  const url = new URL("/api/shop/auth/" + path, base);
  if (url.protocol !== "https:" && url.hostname !== "localhost") throw new AccountError(unavailable, 503);
  const response = await fetch(url, {
    credentials: "include", cache: "no-store", redirect: "error",
    signal: AbortSignal.timeout(25_000),
    ...(body !== undefined && {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }),
  }).catch(() => { throw new AccountError(unavailable, 503); });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new AccountError(result?.error || unavailable, response.status);
  return result;
}

export const client = {
  session: () => request<Session>("session"),
  login: (email: string, password: string) => request<Session>("login", { email, password }),
  registerCode: (email: string) => request<{ ok: true }>("register-code", { email }),
  register: (email: string, password: string, code: string) =>
    request<Session>("register", { email, password, code }),
  changeCode: (currentPassword: string) => request<{ ok: true }>("change-code", { currentPassword }),
  change: (currentPassword: string, newPassword: string, code: string) =>
    request<Session>("change-password", { currentPassword, newPassword, code }),
  logout: () => request<Session>("logout", {}),
};
