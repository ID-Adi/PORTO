"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowLeft,
  Bot,
  BookOpen,
  Briefcase,
  FolderKanban,
  KeyRound,
  LayoutDashboard,
  LayoutList,
  Link2,
  LogOut,
  Mail,
  Menu,
  Network,
  Settings,
  ShoppingBag,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";

import { authClient } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

const navItems = [
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { href: "/admin/shop", label: "PAWA Shop", icon: ShoppingBag },
  { href: "/admin/overview", label: "Overview", icon: LayoutList },
  { href: "/admin/socials", label: "Socials", icon: Link2 },
  { href: "/admin/projects", label: "Projects", icon: FolderKanban },
  { href: "/admin/skills", label: "Skills", icon: Sparkles },
  { href: "/admin/blog", label: "Blog", icon: BookOpen },
  { href: "/admin/experience", label: "Experience", icon: Briefcase },
  { href: "/admin/contact", label: "Contact", icon: Mail },
  { href: "/admin/mcp", label: "MCP", icon: Network },
  { href: "/admin/ai-settings", label: "AI Settings", icon: Bot },
  { href: "/admin/site-settings", label: "Site Settings", icon: Settings },
  { href: "/account", label: "Akun & Password", icon: KeyRound },
];

/** Saat sidebar diciutkan, nama hanya ada di tooltip dan aria-label. */
function RailTip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={8}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

function NavList({
  pathname,
  onNavigate,
  collapsed = false,
}: {
  pathname: string;
  onNavigate?: () => void;
  collapsed?: boolean;
}) {
  return (
    <nav className="flex flex-col gap-1">
      {navItems.map((item) => {
        const active = item.exact
          ? pathname === item.href
          : pathname.startsWith(item.href);
        const Icon = item.icon;
        const entry = (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            aria-label={collapsed ? item.label : undefined}
            className={cn(
              "flex items-center gap-3 rounded-md text-sm transition-colors",
              collapsed ? "size-10 justify-center" : "px-3 py-2",
              // `a { color: inherit }` di globals.css mengalahkan utility biasa.
              active
                ? "bg-(--sidebar-primary) text-(--sidebar-primary-foreground)!"
                : "text-(--sidebar-foreground) hover:bg-(--sidebar-accent) hover:text-(--sidebar-accent-foreground)",
            )}
          >
            <Icon className="size-4" />
            {!collapsed && item.label}
          </Link>
        );
        return collapsed ? (
          <RailTip key={item.href} label={item.label}>
            {entry}
          </RailTip>
        ) : (
          entry
        );
      })}
    </nav>
  );
}

function HomeBackButton({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          asChild
          variant="outline"
          size="icon-sm"
          className="border-(--sidebar-border) bg-transparent text-(--sidebar-foreground) hover:bg-(--sidebar-accent) hover:text-(--sidebar-accent-foreground)"
        >
          <Link href="/" aria-label="Back to home" onClick={onNavigate}>
            <ArrowLeft className="size-4" />
          </Link>
        </Button>
      </TooltipTrigger>
      <TooltipContent side="right" sideOffset={8}>
        Back to home
      </TooltipContent>
    </Tooltip>
  );
}

export function AdminShell({
  email,
  children,
}: {
  email: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  // Panel toko butuh lebar untuk tabelnya, jadi sidebar tinggal ikon.
  const collapsed = pathname.startsWith("/admin/shop");

  async function handleLogout() {
    await authClient.signOut();
    toast.success("Signed out");
    router.push("/login");
  }

  return (
    <div className="flex min-h-screen">
      <aside
        className={cn(
          "hidden shrink-0 flex-col border-r border-(--sidebar-border) bg-(--sidebar) md:flex",
          collapsed ? "w-16 items-center px-3 py-4" : "w-64 p-4",
        )}
      >
        {collapsed ? (
          <>
            <div className="mb-6">
              <HomeBackButton />
            </div>
            <NavList pathname={pathname} collapsed />
            <div className="mt-auto border-t border-(--sidebar-border) pt-3">
              <RailTip label={"Sign out · " + email}>
                <Button
                  variant="outline"
                  size="icon"
                  onClick={handleLogout}
                  aria-label="Sign out"
                >
                  <LogOut className="size-4" />
                </Button>
              </RailTip>
            </div>
          </>
        ) : (
          <>
            <div className="mb-6 flex items-start justify-between gap-3 px-3">
              <Link href="/admin" className="min-w-0">
                <div className="truncate text-lg font-semibold tracking-tight text-(--primary)">
                  PORTO Admin
                </div>
                <div className="truncate text-xs text-(--muted-foreground)">
                  Content management
                </div>
              </Link>
              <HomeBackButton />
            </div>
            <NavList pathname={pathname} />
            <div className="mt-auto border-t border-(--sidebar-border) pt-3">
              <div className="px-3 py-2 text-xs text-(--muted-foreground)">
                Signed in as
              </div>
              <div className="px-3 pb-3 text-sm font-medium break-all">{email}</div>
              <Button
                variant="outline"
                size="sm"
                onClick={handleLogout}
                className="w-full justify-start gap-2"
              >
                <LogOut className="size-4" /> Sign out
              </Button>
            </div>
          </>
        )}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b border-(--border) bg-(--background)/90 px-3 backdrop-blur md:px-6">
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="md:hidden">
                <Menu className="size-5" />
              </Button>
            </SheetTrigger>
            <SheetContent
              side="left"
              className="admin-theme w-[86vw] max-w-72 gap-0 p-0"
            >
              <div className="flex h-full flex-col bg-(--sidebar) p-4 text-(--sidebar-foreground)">
                <div className="mb-4 flex items-start justify-between gap-3 pr-8">
                  <SheetTitle className="min-w-0 text-(--primary)">
                    PORTO Admin
                  </SheetTitle>
                  <HomeBackButton onNavigate={() => setMobileOpen(false)} />
                </div>
                <NavList
                  pathname={pathname}
                  onNavigate={() => setMobileOpen(false)}
                />
                <SheetFooter className="border-t border-(--sidebar-border) px-0 pb-0">
                  <div className="grid gap-2">
                    <div>
                      <p className="text-xs text-(--muted-foreground)">
                        Signed in as
                      </p>
                      <p className="mt-1 break-all text-sm font-medium">{email}</p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleLogout}
                      className="w-full justify-start gap-2"
                    >
                      <LogOut className="size-4" /> Sign out
                    </Button>
                  </div>
                </SheetFooter>
              </div>
            </SheetContent>
          </Sheet>
          <div className="min-w-0 truncate text-sm font-medium text-(--foreground)">
            {navItems.find((i) =>
              i.exact ? pathname === i.href : pathname.startsWith(i.href),
            )?.label ?? "Admin"}
          </div>
          <div className="ml-auto hidden text-xs text-(--muted-foreground) md:block">
            {email}
          </div>
        </header>
        <main className="min-w-0 flex-1 px-3 py-4 sm:px-4 md:px-8 md:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
