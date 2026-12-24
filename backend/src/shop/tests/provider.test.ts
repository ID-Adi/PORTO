import assert from "node:assert/strict";
import { test } from "node:test";
import { quote, realized } from "../pricing.js";
import { ProviderError } from "../providers/contract.js";
import { ProdSellerProvider } from "../providers/prodseller.js";

const product = {
  id: "abc", name: "Sample", price: 5, publicPrice: 7, stock: null,
  inStock: true, delivery: { type: "custom" }, requiresEmailActivation: true,
};
const purchase = {
  productId: "abc", quantity: 1, requiresEmailActivation: true, emails: ["one@example.org"], idempotencyKey: "pw-1",
};
const order = { orderId: "ord1", product, quantity: 1, status: "paid", amount: 4.95 };
const budget = { async take() {}, async block() {} };
const key = "test-fixture";
function fixture() {
  const calls: { url: string; init: RequestInit }[] = [];
  const client = new ProdSellerProvider(key, budget, async (url, init) => {
    calls.push({ url: String(url), init: init! });
    const path = new URL(String(url)).pathname;
    if (path === "/v1/products") return Response.json({ products: [product] });
    if (path === "/v1/products/abc") return Response.json(product);
    if (path === "/v1/balance") return new Response('{"telegramId":1,"balance":123456789012345.1234567890}');
    if (path === "/v1/orders/ord1") return Response.json({ ...order, status: "delivered", deliveredKey: "fixture" });
    if (path === "/v1/orders" && init?.method === "POST") return Response.json(order);
    return Response.json({ orders: [order], pagination: { page: 2, limit: 20, total: 40, pages: 2 } });
  });
  return { client, calls };
}

test("documented endpoints, API key and original decimal tokens", async () => {
  const { client, calls } = fixture();
  assert.equal((await client.getProducts())[0].price, "5");
  assert.equal((await client.getProductById("abc")).stock, null);
  assert.equal((await client.getBalance()).balance, "123456789012345.1234567890");
  assert.equal((await client.createOrder(purchase)).status, "paid");
  assert.equal((await client.getOrders({ page: 2, limit: 20, status: "paid" })).orders[0].amount, "4.95");
  assert.equal((await client.getOrderStatus("ord1")).deliveredKey, "fixture");
  assert.deepEqual(calls.map(c => c.url), [
    "products", "products/abc", "balance", "orders", "orders?page=2&limit=20&status=paid", "orders/ord1",
  ].map(p => "https://prodseller.com/v1/" + p));
  for (const call of calls) {
    assert.equal(new Headers(call.init.headers).get("X-API-Key"), key);
    assert.equal(call.init.redirect, "error");
  }
  assert.equal(new Headers(calls[3].init.headers).get("Idempotency-Key"), "pw-1");
  assert.deepEqual(JSON.parse(String(calls[3].init.body)), { productId: "abc", quantity: 1, email: "one@example.org" });
});

test("multi-unit email arrays and instant delivery omit unrelated fields", async () => {
  const { client, calls } = fixture();
  const emails = ["a@example.org", "b@example.org"];
  await client.createOrder({ ...purchase, quantity: 2, emails });
  await client.createOrder({ ...purchase, requiresEmailActivation: false, emails: [] });
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { productId: "abc", quantity: 2, emails });
  assert.deepEqual(JSON.parse(String(calls[1].init.body)), { productId: "abc", quantity: 1 });
  await assert.rejects(client.createOrder({ ...purchase, quantity: 2 }));
  await assert.rejects(client.createOrder({ ...purchase, idempotencyKey: "x".repeat(101) }));
  await assert.rejects(client.createOrder({ ...purchase, emails: ["bad"] }));
  assert.throws(() => client.getOrders({ limit: 201 }));
  assert.equal(calls.length, 2);
});

test("errors redact supplier responses and only temporary failures permit retry", async () => {
  for (const status of [400, 401, 402, 404, 409, 429, 500]) {
    let blocked = 0;
    const client = new ProdSellerProvider(key, { ...budget, async block(ms) { blocked = ms; } },
      async () => Response.json({ error: key }, { status, headers: { "Retry-After": "35" } }));
    await assert.rejects(client.getProducts(), (error: unknown) => {
      assert(error instanceof ProviderError);
      assert.equal(error.status, status);
      assert.equal(error.retryable, status === 429 || status === 500);
      assert(!String(error).includes(key));
      return true;
    });
    assert.equal(blocked, status === 429 ? 35000 : 0);
  }
  const malformed = new ProdSellerProvider(key, budget, async () => Response.json({ products: [{}] }));
  await assert.rejects(malformed.getProducts(), /SUPPLIER_INVALID/);
  const timeout = new ProdSellerProvider(key, budget, async () => { throw new Error(key); });
  await assert.rejects(timeout.createOrder(purchase), /SUPPLIER_NETWORK/);
});

test("all pricing policies, decimal arithmetic, rounding and actual net profit", () => {
  const rule = { pricingType: "PERCENTAGE", sellingPrice: null, markupValue: "20" } as const;
  assert.deepEqual(quote(rule, "5", "16500", 1), {
    estimatedCost: "82500", subtotal: "99000", unitPrice: "99000", estimatedProfit: "16500",
  });
  assert.equal(quote({ ...rule, pricingType: "FIXED", sellingPrice: "90000" }, "5", "16500", 2).subtotal, "180000");
  assert.equal(quote({ ...rule, pricingType: "NOMINAL" }, "0.1", "16505", 1).unitPrice, "1671");
  assert.deepEqual(realized("99000", "4.75", "16500", "2500"), {
    actualCost: "78375", grossProfit: "20625", netProfit: "18125",
  });
});
