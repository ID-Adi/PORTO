import { expect, test } from "@playwright/test";
import { label, money, remaining } from "../src/lib/billing";

test("countdown uses server time, survives reload, never becomes negative", () => {
  const deadline = "2026-10-25T13:30:00Z";
  expect(remaining(deadline, "2026-10-25T13:00:00Z", 90000)).toBe("00:28:30");
  expect(remaining(deadline, "2026-10-25T21:01:30+08:00", 0)).toBe("00:28:30");
  expect(remaining(deadline, "2026-10-25T13:30:15Z", 0)).toBe("00:00:00");
});

test("amounts stay exact and paid orders can still be in manual review", () => {
  expect(money("999999999999999999")).toBe("Rp999.999.999.999.999.999");
  expect(label("PAID")).toBe("Lunas");
  expect(label("MANUAL_REVIEW")).toBe("Ditinjau oleh PAWA");
});
