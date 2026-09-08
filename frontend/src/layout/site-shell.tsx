import { SiteFooter } from "@/layout/site-footer";
import { SiteHeader } from "@/layout/site-header";

type SiteShellProps = {
  children: React.ReactNode;
  variant?: "default" | "experience";
};

export function SiteShell({ children, variant = "default" }: SiteShellProps) {
  return (
    <div
      className={`group/site relative z-10 w-full ${variant === "experience" ? "experience-shell" : ""}`}
    >
      <SiteHeader />
      <main className="max-w-screen overflow-x-hidden px-2">{children}</main>
      <SiteFooter />
    </div>
  );
}
