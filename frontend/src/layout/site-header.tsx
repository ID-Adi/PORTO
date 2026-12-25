"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Frame, Home as HomeIcon, Search, Wrench } from "lucide-react";

import { Button } from "@/components/ui/button";
import { navItems } from "@/features/home/data/nav-items";
import { openCommandMenu } from "@/components/common/command-menu";
import { HeaderProfileMenu } from "@/components/common/header-profile-menu";
import { ThemeToggle } from "@/components/common/theme-toggle";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useHasMounted } from "@/hooks/use-has-mounted";
import { cn } from "@/lib/utils";
import { usePublicSiteSettings } from "@/features/public-data/client";

export function SiteHeader() {
  const pathname = usePathname();
  const hasMounted = useHasMounted();
  const settings = usePublicSiteSettings();
  const logoUrl = hasMounted ? (settings.data?.logoUrl ?? null) : null;

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);

  const quickLinks = [
    { href: "/", label: "Home", icon: HomeIcon },
    { href: "/tools", label: "Tools", icon: Wrench },
  ] as const;
  const canvasHref = process.env.NEXT_PUBLIC_EXCALIDRAW_URL ?? "/canvas";
  const isCanvasActive = pathname.startsWith("/canvas");
  const isExternalCanvas = /^https?:\/\//.test(canvasHref);
  const canvasLinkClassName = cn(
    "inline-flex h-8 items-center gap-2 px-2 font-mono text-[12px] font-medium transition-[background-color,color]",
    isCanvasActive
      ? "bg-muted/60 text-foreground"
      : "text-muted-foreground hover:bg-muted/40 hover:text-foreground"
  );

  const railItems = navItems.filter((item) => item.href !== "/");

  return (
    <>
      <header className="screen-line-bottom sticky top-0 z-50 max-w-screen overflow-x-hidden bg-background px-2 pt-2">
        <div className="screen-line-top page-frame relative border-x border-line bg-background before:z-1 after:z-1">
          <div className="flex h-12 items-center justify-between gap-2 px-2 sm:gap-4">
            <Link
              href="/"
              aria-label="Home"
              className="flex h-8 items-center gap-2 border-r border-line pr-3 font-mono text-[12px] font-bold tracking-[0.24em] transition-opacity hover:opacity-80"
            >
              {logoUrl ? (
                <Image
                  src={logoUrl}
                  alt="Logo"
                  width={20}
                  height={20}
                  className="h-5 w-auto object-contain"
                  unoptimized
                  priority
                />
              ) : (
                <svg aria-hidden viewBox="0 0 40 40" className="size-7" fill="currentColor">
                  <path fill="none" stroke="currentColor" d="M1.5 1.5h37v37h-37Z" />
                  <path d="M7 10h3v20h-3ZM7 10h10v3h-10ZM14 10h3v11h-3ZM7 18h10v3h-10ZM20 10h3v20h-3ZM25 18h3v12h-3ZM30 10h3v20h-3ZM20 27h13v3h-13Z" />
                </svg>
              )}
            </Link>

            <div className="flex items-center border-r border-line pr-1">
              {quickLinks.map(({ href, label, icon: Icon }) => {
                const active = isActive(href);
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={active ? "page" : undefined}
                    aria-label={label}
                    className={cn(
                      "inline-flex h-8 items-center gap-2 px-2 font-mono text-[12px] font-medium transition-[background-color,color]",
                      active
                        ? "bg-muted/60 text-foreground"
                        : "text-muted-foreground hover:bg-muted/40 hover:text-foreground"
                    )}
                  >
                    <Icon className="size-3.5" aria-hidden />
                    <span className="hidden md:inline">{label}</span>
                  </Link>
                );
              })}
            </div>

            {isExternalCanvas ? (
              <a
                href={canvasHref}
                target="_blank"
                rel="noopener noreferrer"
                aria-current={isCanvasActive ? "page" : undefined}
                aria-label="Canvas"
                className={canvasLinkClassName}
              >
                <Frame className="size-3.5" aria-hidden />
                <span className="hidden md:inline">Canvas</span>
              </a>
            ) : (
              <Link
                href={canvasHref}
                prefetch
                aria-current={isCanvasActive ? "page" : undefined}
                aria-label="Canvas"
                className={canvasLinkClassName}
              >
                <Frame className="size-3.5" aria-hidden />
                <span className="hidden md:inline">Canvas</span>
              </Link>
            )}

            <div className="ml-auto flex items-center gap-1.5">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 rounded-none border border-line px-0 text-muted-foreground hover:bg-muted/40 hover:text-foreground"
                    aria-label="Search"
                    onClick={() => openCommandMenu()}
                  >
                    <Search aria-hidden />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" sideOffset={8}>
                  <span>Search</span>
                  <kbd
                    data-slot="kbd"
                    className="border border-background/20 px-1"
                  >
                    ⌘ K
                  </kbd>
                  <kbd
                    data-slot="kbd"
                    className="border border-background/20 px-1"
                  >
                    /
                  </kbd>
                </TooltipContent>
              </Tooltip>

              <section
                aria-label="Theme and profile controls"
                className="flex items-center gap-1.5"
              >
                <ThemeToggle />
                <HeaderProfileMenu />
              </section>
            </div>
          </div>

          <nav
            aria-label="Primary navigation"
            className="grid h-8 grid-cols-5 border-t border-line"
          >
            {railItems.map((item, index) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive(item.href) ? "page" : undefined}
                className={cn(
                  "flex min-w-0 items-center justify-center border-line px-1 font-mono text-[10px] font-medium tracking-[0.08em] uppercase transition-[background-color,color] sm:text-[11px]",
                  index > 0 ? "border-l" : "",
                  isActive(item.href)
                    ? "bg-muted/60 text-foreground"
                    : "text-muted-foreground hover:bg-muted/40 hover:text-foreground"
                )}
              >
                <span className="truncate">{item.label}</span>
              </Link>
            ))}
          </nav>

          <div className="absolute top-[-3.5px] left-[-4.5px] size-2 border border-line bg-background" />
          <div className="absolute top-[-3.5px] right-[-4.5px] size-2 border border-line bg-background" />
        </div>
      </header>

      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 h-20 bg-linear-to-t from-background to-transparent sm:hidden" />
    </>
  );
}
