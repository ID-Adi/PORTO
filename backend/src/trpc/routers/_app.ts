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
export type FinanceReport = Awaited<ReturnType<typeof import("../../shop/admin/finance.js").finance>>;
export type AdminOrders = Awaited<ReturnType<typeof import("../../shop/admin/store.js").orderList>>;
export type AdminOrder = Awaited<ReturnType<typeof import("../../shop/admin/store.js").detail>>;
export type AdminStock = Awaited<ReturnType<typeof import("../../shop/admin/store.js").inventory>>;
export type SupplierSnapshot = Awaited<ReturnType<typeof import("../../shop/admin/supplier.js").supplierSnapshot>>;
