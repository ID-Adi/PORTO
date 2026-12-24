import { expect, test } from "@playwright/test";

test("session and account requests use cookies without caching credentials", async () => {
  process.env.NEXT_PUBLIC_BACKEND_URL = "https://api.example.org";
  const { client } = await import("../src/lib/shop-auth");
  const original = globalThis.fetch;
  const email = "guest@example.org";
  const password = "demo/1234";
  const calls: Request[] = [];
  globalThis.fetch = async (input, options) => {
    const request = new Request(input, options);
    calls.push(request);
    if (request.url.endsWith("-code")) return Response.json({ ok: true });
    if (request.url.endsWith("/logout")) return Response.json({ user: null });
    if (request.url.endsWith("/login")) return Response.json({ error: "Periksa email." }, { status: 401 });
    return Response.json({ user: { email } });
  };
  try {
    expect(await client.session()).toEqual({ user: { email } });
    await client.registerCode(email);
    await client.register(email, password, "123456");
    await client.changeCode(password);
    await client.change(password, "update/5678", "654321");
    expect(await client.logout()).toEqual({ user: null });
    await expect(client.login(email, password)).rejects.toMatchObject({ status: 401, message: "Periksa email." });
    expect(calls.map(call => call.url)).toEqual([
      "session", "register-code", "register", "change-code", "change-password", "logout", "login",
    ].map(path => "https://api.example.org/api/shop/auth/" + path));
    for (const call of calls) {
      expect(call.credentials).toBe("include");
      expect(call.cache).toBe("no-store");
      expect(call.method).toBe(call === calls[0] ? "GET" : "POST");
    }
    expect(await calls[1].json()).toEqual({ email });
    expect(await calls[2].json()).toEqual({ email, password, code: "123456" });
    expect(await calls[3].json()).toEqual({ currentPassword: password });
    expect(await calls[4].json()).toEqual({ currentPassword: password, newPassword: "update/5678", code: "654321" });
  } finally {
    globalThis.fetch = original;
  }
});
