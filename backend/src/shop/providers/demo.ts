import { ProviderError, purchaseBody, type DigitalProductProvider, type Purchase, type SupplierOrder } from "./contract.js";
import Decimal from "decimal.js-light";

// Only deterministic fixtures. No network or supplier credentials.
export const demoProvider: DigitalProductProvider = {
  replaySafe: true,
  async getProducts() {
    return [["demo-key", "Demo license", "5"], ["demo-email", "Demo activation", "5"], ["demo-lite", "Demo aset ringan", "1.5"]].map(([id, name, price]) => {
      const email = id === "demo-email";
      return { id, name, price, publicPrice: "6", stock: email ? null : 50, inStock: true, sold: 0,
        delivery: { type: email ? "custom" : "instant" }, requiresEmailActivation: email };
    });
  },
  async getProductById(id) {
    const result = (await this.getProducts()).find(p => p.id === id);
    if (!result) throw new ProviderError("HTTP", 404);
    return result;
  },
  async getBalance() { return { telegramId: 0, balance: "10000" }; },
  async createOrder(input: Purchase) {
    purchaseBody(input);
    const product = await this.getProductById(input.productId);
    if (product.requiresEmailActivation !== input.requiresEmailActivation) throw new ProviderError("INVALID");
    const id = [product.id, input.quantity, input.idempotencyKey].join(":");
    if (!input.requiresEmailActivation) return this.getOrderStatus(id);
    return {
      orderId: id, status: "paid", quantity: input.quantity, product,
      amount: new Decimal(product.price).times(input.quantity).toFixed(2), activation: { emails: input.emails, eta: "Demo" },
      activationInstructions: ["Simulasi aktivasi"],
    };
  },
  async getOrders() { return { orders: [], pagination: { page: 1, limit: 50, total: 0, pages: 0 } }; },
  async getOrderStatus(orderId): Promise<SupplierOrder> {
    const [id, units] = orderId.split(":");
    const quantity = Number(units);
    const product = await this.getProductById(id);
    return { orderId, status: "delivered", product, quantity,
      amount: new Decimal(product.price).times(quantity).toFixed(2),
      deliveredKeys: Array.from({ length: quantity }, (_, i) => `DEMO-${i + 1}`) };
  },
};
