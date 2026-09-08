"use client";

import { useQuery } from "@tanstack/react-query";
import { fetchWithDeadline, PublicDataError } from "./fetch-with-deadline";

import type {
  BlogCategory,
  PublicBlogPost,
  PublicCommandData,
  PublicContactData,
  PublicExperienceCompany,
  PublicHomeData,
  PublicProject,
  PublicSiteSettings,
  PublicSkill,
} from "./types";

const PUBLIC_DATA_STALE_MS = 60_000;
const experienceQueryOptions = {
  staleTime: PUBLIC_DATA_STALE_MS,
  refetchOnMount: true,
  refetchOnReconnect: true,
  retry: (count: number, error: Error) =>
    count < 1 &&
    !(
      error instanceof PublicDataError &&
      error.status >= 400 &&
      error.status < 500
    ),
};

async function fetchPublicData<T>(path: string): Promise<T> {
  const response = await fetch(`/api/public/${path}`, {
    headers: { Accept: "application/json" },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch public data: ${response.status}`);
  }

  return (await response.json()) as T;
}

export function usePublicHome(initialHome?: PublicHomeData) {
  return useQuery({
    queryKey: ["public-data", "home"],
    queryFn: ({ signal }) =>
      fetchWithDeadline<PublicHomeData>("/api/public/home", { signal }),
    initialData: initialHome,
    ...experienceQueryOptions,
  });
}

export function usePublicProjects() {
  return useQuery({
    queryKey: ["public-data", "projects"],
    queryFn: () => fetchPublicData<PublicProject[]>("projects"),
    staleTime: PUBLIC_DATA_STALE_MS,
  });
}

export function usePublicSiteSettings() {
  return useQuery({
    queryKey: ["public-data", "site-settings"],
    queryFn: () => fetchPublicData<PublicSiteSettings | null>("site-settings"),
    staleTime: PUBLIC_DATA_STALE_MS,
  });
}

export function usePublicCommand(enabled: boolean) {
  return useQuery({
    queryKey: ["public-data", "command"],
    queryFn: () => fetchPublicData<PublicCommandData>("command"),
    enabled,
    staleTime: PUBLIC_DATA_STALE_MS,
  });
}

export function usePublicSkills() {
  return useQuery({
    queryKey: ["public-data", "skills"],
    queryFn: () => fetchPublicData<PublicSkill[]>("skills"),
    staleTime: PUBLIC_DATA_STALE_MS,
  });
}

export function usePublicExperience() {
  return useQuery({
    queryKey: ["public-data", "experience"],
    queryFn: () => fetchPublicData<PublicExperienceCompany[]>("experience"),
    staleTime: PUBLIC_DATA_STALE_MS,
  });
}

export function usePublicBlogPosts(
  category?: BlogCategory,
  options?: { enabled?: boolean; initialData?: PublicBlogPost[] },
) {
  return useQuery({
    queryKey: ["public-data", "blog", category ?? "all"],
    queryFn: ({ signal }) =>
      fetchWithDeadline<PublicBlogPost[]>(
        category ? `/api/public/blog?category=${category}` : "/api/public/blog",
        { signal },
      ),
    enabled: options?.enabled ?? true,
    initialData: options?.initialData,
    ...experienceQueryOptions,
  });
}

export function usePublicBlogPost(
  slug: string,
  initialPost?: PublicBlogPost | null,
) {
  return useQuery({
    // Segmen "blog-post" (bukan "blog") agar slug seperti "global"/"learning"
    // tidak bertabrakan dengan cache list per kategori di atas.
    queryKey: ["public-data", "blog-post", slug],
    queryFn: ({ signal }) =>
      fetchWithDeadline<PublicBlogPost | null>(
        `/api/public/blog/${encodeURIComponent(slug)}`,
        { signal },
      ),
    enabled: Boolean(slug),
    initialData: initialPost,
    ...experienceQueryOptions,
  });
}

export function usePublicContact() {
  return useQuery({
    queryKey: ["public-data", "contact"],
    queryFn: () => fetchPublicData<PublicContactData>("contact"),
    staleTime: PUBLIC_DATA_STALE_MS,
  });
}
