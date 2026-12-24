import { expect, test } from "@playwright/test";
import { adopt, chat, explain, waiting } from "../src/lib/chat";

test("queued chat messages keep their owner and never show twice", async () => {
  const item = (clientId: string, account: string | null) => ({ clientId, account, text: clientId, state: "sending" as const });
  const queue = [item("a", null), item("b", "ani@example.org")];
  expect(waiting(queue, null, null).map(m => m.clientId)).toEqual(["a"]);
  expect(waiting(queue, "budi@example.org", null)).toEqual([]);
  expect(adopt(queue, null)).toEqual(queue);
  expect(adopt(queue, "budi@example.org").map(m => m.account)).toEqual(["budi@example.org", "ani@example.org"]);
  const thread = { account: null, started: true, status: "OPEN" as const, unread: 0, more: false, messages: [{ id: 1, author: "BUYER" as const, body: "a", createdAt: "", clientId: "a" }] };
  expect(waiting(queue, null, thread)).toEqual([]);

  // Token tamu diminta sekali, lalu pesan yang sama dikirim ulang dengan ID yang sama.
  const original = globalThis.fetch, calls: { path: string; body: { clientId?: string } }[] = [];
  globalThis.fetch = async (input, options) => {
    const request = new Request(input, options);
    calls.push({ path: new URL(request.url).pathname, body: await request.json() });
    expect(request.credentials).toBe("include");
    return calls.length === 1 ? Response.json({ error: "CHAT_START" }, { status: 409 }) : calls.length > 3 ? Response.json({ error: "LIMIT" }, { status: 429 }) : Response.json({ ok: true });
  };
  try {
    await chat.send(item("a", null));
    expect(calls.map(c => c.path)).toEqual(["messages", "start", "messages"].map(p => "/api/shop/chat/" + p));
    expect(calls[2].body).toEqual(calls[0].body);
    expect(explain(await chat.send(item("a", null)).catch(e => e))).toContain("Terlalu banyak pesan");
  } finally { globalThis.fetch = original; }
});
