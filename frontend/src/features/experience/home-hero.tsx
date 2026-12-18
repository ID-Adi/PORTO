"use client";

import Link from "next/link";
import { ArrowDown, ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PronounceButton } from "@/components/common/pronounce-button";
import type { ProfilePageContent } from "@/types/content";
import type { PublicProject, PublicSiteSettings } from "@/features/public-data/types";
import { ProgressiveImage } from "./progressive-image";
import { PortfolioSheet } from "./portfolio-sheet";
import { ScrambleLabel } from "./scramble-label";

export function HomeHero({
  content,
  settings,
  projects,
}: {
  content: ProfilePageContent;
  projects: PublicProject[];
  settings?: PublicSiteSettings | null;
}) {
  const name = settings?.profileName ?? content.name;
  return (
    <section className="experience-hero" aria-labelledby="profile-name">
      <div className="experience-eyebrow">
        <ScrambleLabel>INDEPENDENT / CREATIVE ENGINEERING</ScrambleLabel>
        <span>PAWA — PORTFOLIO</span>
      </div>
      <div className="experience-hero-grid">
        <div className="experience-hero-copy">
          <div className="experience-identity">
            <ProgressiveImage
              src={settings?.avatarUrl ?? content.avatarUrl}
              alt={name}
              priority
              avatar
              className="experience-avatar"
            />
            <span>
              Creative mind.
              <br />
              Engineering craft.
            </span>
          </div>
          <h1 id="profile-name">{name}</h1>
          <p className="experience-hero-description">
            {settings?.profileTitle ?? content.title}
          </p>
          <div className="experience-hero-actions">
            <Button asChild size="lg">
              <Link href="/projects">
                Explore projects
                <ArrowUpRight data-icon="inline-end" />
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg">
              <Link href="/blog">
                Read the journal
                <ArrowUpRight data-icon="inline-end" />
              </Link>
            </Button>
            {content.pronunciationText && (
              <PronounceButton
                name={name}
                pronunciationText={content.pronunciationText}
              />
            )}
          </div>
        </div>
        <PortfolioSheet name={name} monogram={content.monogram} projects={projects} />
      </div>
      <div className="experience-hero-foot">
        <span>DESIGN WITH INTENT. BUILD WITH CARE.</span>
        <a href="#projects">
          Selected work <ArrowDown aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}
