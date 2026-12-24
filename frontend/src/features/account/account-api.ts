import { BACKEND_URL } from "@/lib/backend-url";

type AccountResult = { error: string | null; verified?: boolean };

/** Memanggil /api/account di backend. Galat jaringan dikembalikan sebagai pesan, tidak dilempar. */
export async function accountRequest(
  path: string,
  body: Record<string, string> = {},
): Promise<AccountResult> {
  try {
    const res = await fetch(`${BACKEND_URL}/api/account/${path}`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      verified?: boolean;
    };
    if (!res.ok) return { error: data.error ?? "Permintaan gagal. Coba lagi." };
    return { error: null, verified: data.verified };
  } catch {
    return { error: "Tidak dapat terhubung ke server." };
  }
}
