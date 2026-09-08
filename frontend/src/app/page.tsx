import { homePageContent } from "@/features/home/data/landing-content";
import { ProfileSheet } from "@/features/home/sections/profile-sheet";
import { SiteShell } from "@/layout/site-shell";
import { readPublicHome } from "@/features/public-data/server";

export default async function HomePage() {
  const result = await readPublicHome();
  return (
    <SiteShell variant="experience">
      <div className="page-frame *:[[id]]:scroll-mt-24">
        <ProfileSheet
          content={homePageContent}
          initialHome={result.ok ? result.data : undefined}
          initialError={!result.ok}
        />
      </div>
    </SiteShell>
  );
}
