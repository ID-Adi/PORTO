"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Download, Link2, Loader2, RefreshCw, Search, TriangleAlert, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BACKEND_URL } from "@/lib/backend-url";
import { cn } from "@/lib/utils";

type Quality = number | "best" | "audio";

// Bentuk respons backend/src/routes/tools-link-download.ts.
type VideoInfo = {
  title: string;
  uploader: string | null;
  platform: string;
  duration: number | null;
  resolutions: number[];
  hasVideo: boolean;
  hasAudio: boolean;
};
type Job = {
  id: string;
  status: "queued" | "checking" | "downloading" | "processing" | "done" | "error" | "cancelled";
  quality: Quality;
  title: string | null;
  progress: { part: "video" | "audio"; done: number; total: number | null; speed: number | null } | null;
  error: string | null;
  result: {
    fileName: string;
    size: number;
    resolution: number | null;
    hasAudio: boolean;
    expiresAt: string;
  } | null;
};
type Session = { url: string; info: VideoInfo | null; quality: Quality | null; jobId: string | null };

const API = `${BACKEND_URL}/api/tools/link-download`;
const STORAGE_KEY = "porto.tools.session.link-downloader";
const EMPTY: Session = { url: "", info: null, quality: null, jobId: null };

const STATUS_TEXT: Record<Job["status"], string> = {
  queued: "Menunggu giliran",
  checking: "Memeriksa link",
  downloading: "Mengunduh",
  processing: "Mengolah file",
  done: "Selesai",
  error: "Gagal",
  cancelled: "Dibatalkan",
};

const RULES = [
  ["Platform", "YouTube, TikTok, Instagram, Facebook, X"],
  ["Isi link", "Satu video publik"],
  ["Ukuran", "Maksimal 1 GB"],
  ["Waktu", "Maksimal 30 menit"],
  ["File", "Dihapus setelah 1 jam"],
] as const;

class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(path: string, body?: object): Promise<T> {
  let response: Response;
  try {
    response = await fetch(API + path, {
      credentials: "include",
      ...(body && {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    });
  } catch {
    throw new ApiError("Backend tidak bisa dihubungi. Periksa koneksi, lalu coba lagi.", 0);
  }
  const payload = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !payload) {
    throw new ApiError(payload?.error || `Backend menjawab dengan status ${response.status}.`, response.status);
  }
  return payload;
}

// Unduhan tetap berjalan di backend saat pindah tab, jadi id-nya disimpan.
function readSession(): Session {
  if (typeof window === "undefined") return EMPTY;
  try {
    return { ...EMPTY, ...(JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) ?? "{}") as Partial<Session>) };
  } catch {
    return EMPTY;
  }
}

function formatBytes(bytes: number) {
  const mb = bytes / 1024 ** 2;
  return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
}

function formatDuration(seconds: number) {
  const total = Math.round(seconds);
  const parts = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60];
  return (parts[0] ? parts : parts.slice(1))
    .map((part, index) => (index ? String(part).padStart(2, "0") : part))
    .join(":");
}

function qualityLabel(quality: Quality) {
  if (quality === "audio") return "MP3";
  return quality === "best" ? "Video terbaik" : `${quality}p`;
}

function qualityOptions(info: VideoInfo): Quality[] {
  const videos: Quality[] = info.resolutions.length ? info.resolutions : ["best"];
  return [...(info.hasVideo ? videos : []), ...(info.hasAudio ? (["audio"] as const) : [])];
}

const isFinished = (job: Job) => ["done", "error", "cancelled"].includes(job.status);
/** Gangguan jaringan dicoba lagi; job yang hilang atau akses yang ditolak tidak. */
const isFinal = (error: unknown) => error instanceof ApiError && error.status >= 400 && error.status < 500;

export function LinkDownloaderCard() {
  const [session, setSession] = useState<Session>(readSession);
  const { url, info, quality, jobId } = session;

  useEffect(() => {
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    } catch {
      // ignore quota / private mode
    }
  }, [session]);

  const check = useMutation({
    mutationFn: (link: string) => request<VideoInfo>("/info", { url: link }),
    onSuccess: (data) =>
      setSession((prev) => ({ ...prev, info: data, quality: qualityOptions(data)[0] ?? null, jobId: null })),
  });
  const start = useMutation({
    mutationFn: (body: { url: string; quality: Quality }) => request<{ id: string }>("/jobs", body),
    onSuccess: ({ id }) => setSession((prev) => ({ ...prev, jobId: id })),
  });
  const jobQuery = useQuery({
    queryKey: ["link-download", jobId],
    queryFn: () => request<Job>(`/jobs/${jobId}`),
    enabled: Boolean(jobId),
    retry: false,
    staleTime: 0,
    refetchInterval: ({ state }) =>
      (state.data && isFinished(state.data)) || isFinal(state.error) ? false : 1000,
  });
  const cancel = useMutation({
    mutationFn: (id: string) => request<{ ok: boolean }>(`/jobs/${id}/cancel`, {}),
    onSettled: () => jobQuery.refetch(),
  });
  const save = useMutation({
    mutationFn: async (id: string) => {
      // Diperiksa dulu supaya file yang sudah dihapus tidak membuka halaman galat.
      await request<Job>(`/jobs/${id}`);
      const link = document.createElement("a");
      link.href = `${API}/jobs/${id}/file`;
      link.click();
    },
  });

  const lost = isFinal(jobQuery.error) ? jobQuery.error : null;
  const job = jobId && !lost ? jobQuery.data : undefined;
  const isRunning = Boolean(jobId) && !lost && !(job && isFinished(job));
  const isBusy = check.isPending || start.isPending || isRunning;
  const error =
    check.error?.message ?? start.error?.message ?? lost?.message ?? cancel.error?.message ?? save.error?.message
    ?? (job?.status === "error" ? job.error : null);

  function clearErrors() {
    check.reset();
    start.reset();
    cancel.reset();
    save.reset();
  }

  function onCheck(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearErrors();
    setSession({ ...EMPTY, url: url.trim() });
    check.mutate(url.trim());
  }

  function onStart() {
    if (!quality) return;
    clearErrors();
    setSession((prev) => ({ ...prev, jobId: null }));
    start.mutate({ url, quality });
  }

  return (
    <article className="flex h-full min-h-0 flex-col border-(--line) bg-(--background)">
      <header className="screen-line-bottom flex min-h-16 shrink-0 items-center justify-between gap-3 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-7 shrink-0 place-items-center border border-(--line) text-(--foreground)">
            <Link2 className="size-3.5" aria-hidden />
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold tracking-tight">Link Downloader</h3>
            <p className="line-clamp-1 font-mono text-[10px] tracking-[0.16em] text-(--muted-foreground) uppercase">
              MP4 / MP3 · khusus admin
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] tracking-[0.18em] text-(--muted-foreground) uppercase">
          <span
            aria-hidden
            className={cn("size-1.5 rounded-full", isBusy ? "bg-amber-500" : error ? "bg-rose-500" : "bg-emerald-500")}
          />
          {isBusy ? "running" : error ? "error" : "ready"}
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row lg:items-stretch">
        <section className="grid min-w-0 content-start gap-4 border-b border-(--line) p-4 sm:p-5 lg:flex-1 lg:border-r lg:border-b-0">
          <form className="grid gap-2" onSubmit={onCheck}>
            <label htmlFor="link-downloader-url" className="profile-kicker">
              Link video
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="link-downloader-url"
                type="url"
                inputMode="url"
                autoComplete="off"
                required
                maxLength={2048}
                placeholder="https://"
                value={url}
                disabled={isBusy}
                onChange={(event) => {
                  clearErrors();
                  setSession({ ...EMPTY, url: event.target.value });
                }}
                className="h-10 min-w-0 rounded-none sm:flex-1 border-(--line)"
              />
              <Button
                type="submit"
                variant="outline"
                disabled={isBusy || !url.trim()}
                className="h-10 gap-1.5 rounded-none px-4 font-mono text-[11px] tracking-wide"
              >
                {check.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />}
                {check.isPending ? "Memeriksa…" : "Periksa link"}
              </Button>
            </div>
          </form>

          {info ? (
            <div className="border border-(--line)">
              <div className="border-b border-(--line) p-3">
                <p className="line-clamp-3 text-sm font-medium break-words">{info.title}</p>
                <p className="mt-1 text-xs break-words text-(--muted-foreground)">
                  {[info.platform, info.uploader, info.duration && formatDuration(info.duration)]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              <fieldset disabled={isBusy} className="p-3 disabled:opacity-50">
                <legend className="sr-only">Pilih kualitas</legend>
                <p className="profile-kicker" aria-hidden>
                  Kualitas
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {qualityOptions(info).map((option) => (
                    <button
                      key={option}
                      type="button"
                      aria-pressed={quality === option}
                      onClick={() => setSession((prev) => ({ ...prev, quality: option }))}
                      className={cn(
                        "min-h-10 min-w-16 border border-(--line) px-3 font-mono text-[11px] tracking-[0.12em] uppercase transition-colors focus-visible:ring-1 focus-visible:ring-(--foreground) focus-visible:outline-none",
                        quality === option
                          ? "border-(--foreground) bg-(--foreground) text-(--background)"
                          : "text-(--muted-foreground) enabled:hover:text-(--foreground)",
                      )}
                    >
                      {qualityLabel(option)}
                    </button>
                  ))}
                </div>
                {info.hasVideo && !info.resolutions.length ? (
                  <p className="mt-3 text-xs text-(--muted-foreground)">
                    {info.platform} tidak memberi daftar resolusi. Resolusi aslinya terlihat setelah selesai.
                  </p>
                ) : null}
                {!info.hasAudio ? (
                  <p className="mt-3 text-xs text-(--muted-foreground)">Video ini tidak punya suara.</p>
                ) : null}
              </fieldset>
            </div>
          ) : null}

          <div aria-live="polite" className="grid gap-4 empty:hidden">
            {isRunning ? <JobProgress job={job} offline={jobQuery.isError} /> : null}
            {job?.status === "cancelled" ? (
              <p className="border border-(--line) px-3 py-2.5 text-sm text-(--muted-foreground)">
                Unduhan dibatalkan. File sementaranya sudah dihapus.
              </p>
            ) : null}
            {job?.result ? <JobResult quality={job.quality} result={job.result} /> : null}
            {error ? (
              <p role="alert" className="flex gap-2.5 border border-(--foreground)/40 px-3 py-2.5 text-sm leading-6 text-(--foreground)">
                <TriangleAlert className="mt-1 size-4 shrink-0" aria-hidden />
                <span className="min-w-0 break-words">{error}</span>
              </p>
            ) : null}
          </div>

          {info ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {isRunning && jobId ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={cancel.isPending}
                  onClick={() => cancel.mutate(jobId)}
                  className="h-10 gap-1.5 rounded-none px-4 font-mono text-[11px] tracking-wide"
                >
                  <X className="size-3.5" />
                  {cancel.isPending ? "Membatalkan…" : "Batalkan"}
                </Button>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={isBusy}
                    onClick={() => {
                      clearErrors();
                      setSession(EMPTY);
                    }}
                    className="h-10 gap-1.5 rounded-none px-3 font-mono text-[11px] tracking-wide"
                  >
                    <RefreshCw className="size-3.5" />
                    Link baru
                  </Button>
                  {job?.result && jobId && job.quality === quality ? (
                    <Button
                      type="button"
                      disabled={save.isPending}
                      onClick={() => save.mutate(jobId)}
                      className="h-10 gap-1.5 rounded-none px-4 font-mono text-[11px] tracking-wide"
                    >
                      <Download className="size-3.5" />
                      Simpan file
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      disabled={isBusy || !quality}
                      onClick={onStart}
                      className="h-10 gap-1.5 rounded-none px-4 font-mono text-[11px] tracking-wide"
                    >
                      {start.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
                      {quality ? `Unduh ${qualityLabel(quality)}` : "Unduh"}
                    </Button>
                  )}
                </>
              )}
            </div>
          ) : null}
        </section>

        <aside className="w-full min-w-0 p-4 sm:p-5 lg:w-[300px] lg:shrink-0">
          <div className="border border-(--line)">
            <p className="profile-kicker border-b border-(--line) px-3 py-2.5">Batas</p>
            <Facts rows={RULES} />
          </div>
        </aside>
      </div>
    </article>
  );
}

function Facts({ rows }: { rows: ReadonlyArray<readonly [string, string]> }) {
  return (
    <dl className="grid gap-2 p-3 text-xs">
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-baseline justify-between gap-4">
          <dt className="shrink-0 text-(--muted-foreground)">{label}</dt>
          <dd className="min-w-0 text-right break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function JobProgress({ job, offline }: { job: Job | undefined; offline: boolean }) {
  const status = job?.status ?? "queued";
  const progress = status === "downloading" ? job?.progress : null;
  const percent = progress?.total ? Math.min(100, Math.floor((progress.done / progress.total) * 100)) : null;
  // Video dan audio sering diunduh terpisah, jadi bagiannya disebut supaya progres yang mulai lagi tidak membingungkan.
  const label = progress ? `Mengunduh ${progress.part}` : STATUS_TEXT[status];

  return (
    <div className="border border-(--line) p-3">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span>{label}</span>
        {percent === null ? (
          <Loader2 className="size-3.5 animate-spin text-(--muted-foreground)" aria-hidden />
        ) : (
          <span className="font-mono text-xs tabular-nums">{percent}%</span>
        )}
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent ?? undefined}
        className="mt-3 h-1 bg-(--line)"
      >
        <div className="h-full bg-(--foreground) transition-[width] duration-500" style={{ width: `${percent ?? 0}%` }} />
      </div>
      <p className="mt-2 font-mono text-[11px] text-(--muted-foreground) tabular-nums">
        {offline
          ? "Koneksi ke backend terputus, mencoba lagi…"
          : progress
            ? [
                progress.total ? `${formatBytes(progress.done)} dari ${formatBytes(progress.total)}` : formatBytes(progress.done),
                progress.speed && `${formatBytes(progress.speed)}/s`,
              ]
                .filter(Boolean)
                .join(" · ")
            : "Halaman ini boleh ditinggal, unduhan tetap berjalan."}
      </p>
    </div>
  );
}

function JobResult({ quality, result }: { quality: Quality; result: NonNullable<Job["result"]> }) {
  const isAudio = quality === "audio";
  const isDifferent = typeof quality === "number" && result.resolution !== quality;
  const expires = new Date(result.expiresAt).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
  const rows: [string, string][] = [
    ["Format", isAudio ? "MP3 192 kbps" : "MP4"],
    ...(isAudio ? [] : ([["Resolusi", result.resolution ? `${result.resolution}p` : "Tidak diketahui"]] as [string, string][])),
    ["Ukuran", formatBytes(result.size)],
    ["Tersedia sampai", expires],
  ];

  return (
    <div className="border border-(--line)">
      <div className="border-b border-(--line) px-3 py-2.5">
        <p className="profile-kicker">Selesai</p>
        <p className="mt-1.5 text-sm break-words">{result.fileName}</p>
      </div>
      <Facts rows={rows} />
      {isDifferent || (!isAudio && !result.hasAudio) ? (
        <div className="grid gap-1 border-t border-(--line) px-3 py-2.5 text-xs leading-5">
          {isDifferent ? (
            <p>
              Diminta {quality}p, yang didapat {result.resolution ? `${result.resolution}p` : "tidak diketahui"}.
            </p>
          ) : null}
          {!isAudio && !result.hasAudio ? <p>File ini tidak punya suara karena platform tidak menyediakannya.</p> : null}
        </div>
      ) : null}
    </div>
  );
}
