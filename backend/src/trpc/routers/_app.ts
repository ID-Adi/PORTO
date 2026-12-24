import { router } from "../init.js";
import { aiSettingsRouter } from "./ai-settings.js";
import { blogRouter } from "./blog.js";
import { bookmarksRouter } from "./bookmarks.js";
import { canvasAgentRouter } from "./canvas-agent.js";
import { canvasRouter } from "./canvas.js";
import { contactRouter } from "./contact.js";
import { experiencesRouter } from "./experiences.js";
import { mediaRouter } from "./media.js";
import { mcpRouter } from "./mcp.js";
import { profileOverviewRouter } from "./profile-overview.js";
import { projectsRouter } from "./projects.js";
import { siteSettingsRouter } from "./site-settings.js";
import { shopRouter } from "./shop.js";
import { skillsRouter } from "./skills.js";
import { socialsRouter } from "./socials.js";
import { toolsRouter } from "./tools.js";

export const appRouter = router({
  shop: shopRouter,
  aiSettings: aiSettingsRouter,
  projects: projectsRouter,
  skills: skillsRouter,
  blog: blogRouter,
  experiences: experiencesRouter,
  contact: contactRouter,
  siteSettings: siteSettingsRouter,
  media: mediaRouter,
  mcp: mcpRouter,
  profileOverview: profileOverviewRouter,
  socials: socialsRouter,
  bookmarks: bookmarksRouter,
  canvas: canvasRouter,
  canvasAgent: canvasAgentRouter,
  tools: toolsRouter,
});

export type AppRouter = typeof appRouter;

export type { AdminMethods } from "../../shop/admin/store.js";
export type FinanceReport = Awaited<ReturnType<typeof import("../../shop/admin/report.js").finance>>;
export type AdminOrders = Awaited<ReturnType<typeof import("../../shop/admin/store.js").orderList>>;
export type AdminOrder = Awaited<ReturnType<typeof import("../../shop/admin/store.js").detail>>;
export type AdminStock = Awaited<ReturnType<typeof import("../../shop/admin/store.js").inventory>>;
export type SupplierSnapshot = Awaited<ReturnType<typeof import("../../shop/admin/supplier.js").supplierSnapshot>>;
type Result<T extends (...args: never[]) => unknown> = Awaited<ReturnType<T>>;
type Goods = typeof import("../../shop/admin/catalog.js");
type Settle = typeof import("../../shop/admin/settlement.js");
/** Bentuk respons /api/admin/shop. Tanggal tiba sebagai string ISO setelah JSON. */
export type ShopAdminData = {
  supplies: Result<Goods["supplyList"]>; supply: Result<Goods["supplyDetail"]>; preview: Result<Goods["previewImport"]>; imported: Result<Goods["importProducts"]>;
  products: Result<Goods["productList"]>; productStates: Result<Goods["changeProductStates"]>; product: Result<Goods["productDetail"]>; categories: Result<Goods["categoryList"]>; simulation: Result<Goods["simulatePrice"]>; rates: Result<Goods["rateHistory"]>;
  suppliers: Result<typeof import("../../shop/admin/supplier.js").supplierOverview>; balances: Result<typeof import("../../shop/admin/supplier.js").balanceHistory>;
  settlements: Result<Settle["listSettlements"]>; settlement: Result<Settle["settlementDetail"]>; unsettled: Result<Settle["unsettled"]>;
  journal: Result<typeof import("../../shop/admin/report.js").journalPage>; recurring: Result<typeof import("../../shop/admin/recurring.js").listRecurring>;
  settings: Result<typeof import("../../shop/settings.js").readSettings>; staff: Result<typeof import("../../shop/permissions.js").listStaff>;
  alerts: Result<typeof import("../../shop/admin/alerts.js").listAlerts>; operations: Result<typeof import("../../shop/admin/operations.js").operations>;
  chats: Result<typeof import("../../shop/chat.js").listChats>; chat: Result<typeof import("../../shop/chat.js").staffThread>;
};
export type ShopPermission = import("../../shop/permissions.js").Permission;
