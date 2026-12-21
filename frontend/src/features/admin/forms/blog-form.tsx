"use client";

import { ArrowDown } from "lucide-react";
import { useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Field, TextField } from "@/features/admin/components/form-field";
import { MediaPickerField } from "@/features/admin/components/media-picker-field";
import {
  BLOG_CATEGORIES,
  getBlogCategoryLabel,
} from "@/features/public-data/blog-meta";
import type { BlogCategory } from "@/features/public-data/types";

const MarkdownEditor = dynamic(
  () => import("@/features/admin/components/markdown-editor"),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[400px] items-center justify-center border border-(--line) text-sm text-(--muted-foreground)">
        Memuat editor…
      </div>
    ),
  },
);

type BlogFormState = {
  title: string;
  slug: string;
  description: string;
  content: string;
  meta: string;
  category: BlogCategory;
  coverUrl: string;
  published: boolean;
  publishedAt: string;
};

function toLocalDateTime(d: Date | string | null | undefined): string {
  if (!d) return "";
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const empty: BlogFormState = {
  title: "",
  slug: "",
  description: "",
  content: "",
  meta: "",
  category: "global",
  coverUrl: "",
  published: false,
  publishedAt: "",
};

const CATEGORY_OPTIONS: { value: BlogCategory; label: string }[] =
  BLOG_CATEGORIES.map((category) => ({
    value: category,
    label: getBlogCategoryLabel(category),
  }));

export function BlogForm({
  id,
  initial,
}: {
  id?: number;
  initial?: Partial<Omit<BlogFormState, "publishedAt">> & {
    publishedAt?: Date | string | null;
  };
}) {
  const router = useRouter();
  const utils = trpc.useUtils();
  const [state, setState] = useState<BlogFormState>(() => ({
    ...empty,
    ...initial,
    publishedAt: initial?.published
      ? toLocalDateTime(initial.publishedAt)
      : toLocalDateTime(new Date()),
  }));
  const [savedDate] = useState(initial?.publishedAt);
  const [dateEdited, setDateEdited] = useState(false);

  const create = trpc.blog.create.useMutation({
    onSuccess: () => {
      toast.success("Post created");
      utils.blog.list.invalidate();
      router.push("/admin/blog");
    },
    onError: (err) => toast.error(err.message),
  });
  const update = trpc.blog.update.useMutation({
    onSuccess: () => {
      toast.success("Post updated");
      if (id) utils.blog.byId.invalidate({ id });
      utils.blog.list.invalidate();
      router.push("/admin/blog");
    },
    onError: (err) => toast.error(err.message),
  });

  const pending = create.isPending || update.isPending;

  function set<K extends keyof BlogFormState>(
    key: K,
    value: BlogFormState[K],
  ) {
    setState((s) => ({ ...s, [key]: value }));
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    // Keep the suggested time out of drafts and preserve saved seconds on edits.
    const useSavedDate =
      !dateEdited && (!state.published || state.publishedAt === toLocalDateTime(savedDate));
    const date = useSavedDate ? savedDate : state.publishedAt;
    const publishedAt = date ? new Date(date) : null;
    if (
      (state.published && !publishedAt) ||
      (publishedAt && Number.isNaN(publishedAt.getTime())) ||
      (!useSavedDate && toLocalDateTime(publishedAt) !== state.publishedAt)
    ) {
      toast.error("Waktu publikasi tidak valid di zona waktu perangkat.");
      return;
    }
    const payload = {
      title: state.title,
      slug: state.slug,
      description: state.description || null,
      content: state.content || null,
      meta: state.meta || null,
      category: state.category,
      coverUrl: state.coverUrl || null,
      published: state.published,
      publishedAt,
    };
    if (id) update.mutate({ id, data: payload });
    else create.mutate(payload);
  }

  return (
    <form onSubmit={onSubmit} className="grid max-w-3xl gap-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Title"
          name="title"
          required
          value={state.title}
          onChange={(e) => set("title", e.target.value)}
        />
        <TextField
          label="Slug"
          name="slug"
          required
          value={state.slug}
          onChange={(e) => set("slug", e.target.value)}
        />
      </div>
      <TextField
        label="Description"
        name="description"
        value={state.description}
        onChange={(e) => set("description", e.target.value)}
      />
      <TextField
        label="Meta"
        name="meta"
        value={state.meta}
        onChange={(e) => set("meta", e.target.value)}
        hint="Free-form meta string used in listings."
      />
      <Field
        label="Category"
        htmlFor="category"
        hint="Global = editorial; Saham & Crypto = laporan runtime market; Learning = catatan belajar dan riset."
      >
        <Select
          value={state.category}
          onValueChange={(v) => set("category", v as BlogCategory)}
        >
          <SelectTrigger id="category" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CATEGORY_OPTIONS.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <MediaPickerField
        label="Cover image"
        value={state.coverUrl}
        onChange={(v) => set("coverUrl", v)}
        hint="Pilih dari library, upload baru, atau paste URL."
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex items-center justify-between rounded-md border border-(--border) p-3">
          <div>
            <Label htmlFor="published" className="cursor-pointer">
              Published
            </Label>
            <p className="text-xs text-(--muted-foreground)">
              Visible on the public blog
            </p>
          </div>
          <Switch
            id="published"
            checked={state.published}
            onCheckedChange={(published) => {
              const publishedAt = published && !state.publishedAt
                ? toLocalDateTime(new Date())
                : state.publishedAt;
              setState((s) => ({ ...s, published, publishedAt }));
            }}
          />
        </div>
        <TextField
          label="Published at"
          name="publishedAt"
          type="datetime-local"
          value={state.publishedAt}
          required={state.published}
          hint="Mengikuti waktu lokal perangkat."
          onChange={(e) => {
            setDateEdited(true);
            set("publishedAt", e.target.value);
          }}
        />
      </div>
      <Field label="Content (Markdown)" htmlFor="content">
        <MarkdownEditor
          value={state.content}
          onChange={(v) => set("content", v)}
        />
      </Field>
      <div className="flex gap-2">
        <Button
          type="submit"
          disabled={pending}
          className="bg-(--primary) text-(--primary-foreground) hover:bg-(--primary)/90"
        >
          {pending ? "Saving…" : id ? "Update post" : "Create post"}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => router.push("/admin/blog")}
        >
          Cancel
        </Button>
      </div>
      <button
        type="button"
        aria-label="Scroll to bottom"
        title="Gulir ke bawah"
        className="fixed right-6 bottom-17 z-50 flex size-9 items-center justify-center border border-(--line) bg-background hover:bg-muted"
        onClick={() => window.scrollTo({
          top: document.documentElement.scrollHeight,
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "instant"
            : "smooth",
        })}
      >
        <ArrowDown className="size-4" />
      </button>
    </form>
  );
}
