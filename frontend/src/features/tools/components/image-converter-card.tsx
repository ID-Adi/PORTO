"use client";

import { type CSSProperties, useEffect, useMemo, useState } from "react";
import {
  Download,
  FileImage,
  Loader2,
  RefreshCw,
  Upload,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { BACKEND_URL } from "@/lib/backend-url";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";

type ConvertFormat = "webp" | "jpeg";
type ConverterSession = {
  file: ImageFile | null;
  format: ConvertFormat;
  quality: number;
  status: "idle" | "converting" | "success" | "error";
  resultUrl: string | null;
  resultMimeType: string | null;
  outputBytes: number | null;
  originalBytes: number | null;
  error: string | null;
};

type ImageFile = {
  // File asli dikirim apa adanya via multipart; dataUrl hanya untuk preview.
  blob: File;
  dataUrl: string;
  fileName: string;
  mimeType: "image/png" | "image/jpeg" | "image/jpg" | "image/webp";
  size: number;
};

// Response POST /api/tools/convert-image (lihat backend/src/routes/tools-convert.ts).
type ConvertResponse = {
  id: number;
  url: string | null;
  mimeType: string;
  originalBytes: number;
  outputBytes: number;
  width: number;
  height: number;
  format: ConvertFormat;
};

type ConverterHistoryRow = {
  id: number;
  status: string;
  fileUrl: string | null;
  mimeType: string | null;
  fileSize: number | null;
  createdAt: string | Date;
  inputMeta: unknown;
  outputMeta: unknown;
};

type ConverterHistoryEntry = {
  id: number;
  resultUrl: string;
  mimeType: string;
  fileSize: number | null;
  createdAt: number;
  sourceName: string;
  format: string;
  quality: number | null;
  width: number | null;
  height: number | null;
  originalBytes: number | null;
  outputBytes: number | null;
};

const STORAGE_KEY = "porto.tools.session.image-converter";
const SESSION_TTL_MS = 1000 * 60 * 30;
const MAX_FILE_BYTES = 10 * 1024 * 1024;

function defaultSession(): ConverterSession {
  return {
    file: null,
    format: "webp",
    quality: 82,
    status: "idle",
    resultUrl: null,
    resultMimeType: null,
    outputBytes: null,
    originalBytes: null,
    error: null,
  };
}

function readRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : null;
}

function readSession(): ConverterSession {
  if (typeof window === "undefined") return defaultSession();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultSession();
    const parsed = JSON.parse(raw) as Partial<ConverterSession> & {
      savedAt?: number;
    };
    if (Date.now() - (parsed.savedAt ?? 0) > SESSION_TTL_MS) {
      return defaultSession();
    }
    const quality =
      typeof parsed.quality === "number"
        ? Math.min(100, Math.max(1, Math.round(parsed.quality)))
        : 82;
    return {
      // File tidak dipersist (lihat writeSession); selalu mulai tanpa file.
      file: null,
      format: parsed.format === "jpeg" ? "jpeg" : "webp",
      quality,
      status:
        parsed.status === "success" || parsed.status === "error"
          ? parsed.status
          : "idle",
      resultUrl: parsed.resultUrl ?? null,
      resultMimeType: parsed.resultMimeType ?? null,
      outputBytes:
        typeof parsed.outputBytes === "number" ? parsed.outputBytes : null,
      originalBytes:
        typeof parsed.originalBytes === "number" ? parsed.originalBytes : null,
      error: parsed.error ?? null,
    };
  } catch {
    return defaultSession();
  }
}

function writeSession(session: ConverterSession) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      // Jangan persist payload gambar: dataUrl file 10MB ≈ belasan MB JSON —
      // melewati kuota localStorage dan stringify-nya nge-jank di tiap
      // perubahan state (mis. slider quality). Cukup preferensi + hasil.
      JSON.stringify({ ...session, file: null, savedAt: Date.now() }),
    );
  } catch {
    // ignore quota / private mode
  }
}

function formatBytes(bytes: number | null | undefined) {
  if (!bytes || bytes <= 0) return "—";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  const digits = value >= 100 || index === 0 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(digits)} ${units[index]}`;
}

function formatDate(value: string | Date) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Gagal membaca file"));
    reader.onload = () => resolve(reader.result as string);
    reader.readAsDataURL(file);
  });
}

function outputLabel(format: ConvertFormat) {
  return format === "jpeg" ? "JPEG" : "WebP";
}

function mapHistory(rows: ConverterHistoryRow[] | undefined): ConverterHistoryEntry[] {
  return (rows ?? [])
    .filter(
      (row): row is ConverterHistoryRow & { fileUrl: string; mimeType: string } =>
        row.status === "success" && typeof row.fileUrl === "string" && typeof row.mimeType === "string",
    )
    .map((row) => {
      const inputMeta = readRecord(row.inputMeta);
      const outputMeta = readRecord(row.outputMeta);
      const createdAt = new Date(row.createdAt).getTime();
      return {
        id: row.id,
        resultUrl: row.fileUrl,
        mimeType: row.mimeType,
        fileSize: typeof row.fileSize === "number" ? row.fileSize : null,
        createdAt: Number.isFinite(createdAt) ? createdAt : 0,
        sourceName:
          typeof inputMeta?.sourceFileName === "string"
            ? inputMeta.sourceFileName
            : `converted-${row.id}`,
        format:
          typeof outputMeta?.format === "string"
            ? outputMeta.format
            : row.mimeType.includes("jpeg")
              ? "jpeg"
              : "webp",
        quality:
          typeof outputMeta?.quality === "number" ? outputMeta.quality : null,
        width: typeof outputMeta?.width === "number" ? outputMeta.width : null,
        height: typeof outputMeta?.height === "number" ? outputMeta.height : null,
        originalBytes:
          typeof outputMeta?.originalBytes === "number"
            ? outputMeta.originalBytes
            : null,
        outputBytes:
          typeof outputMeta?.outputBytes === "number"
            ? outputMeta.outputBytes
            : typeof row.fileSize === "number"
              ? row.fileSize
              : null,
      };
    });
}

export function ImageConverterCard() {
  const utils = trpc.useUtils();
  const deleteEntry = trpc.tools.deleteMyEntry.useMutation();
  const historyQuery = trpc.tools.listMyHistory.useQuery({ kind: "image-converter" });

  const history = useMemo(
    () => mapHistory(historyQuery.data as ConverterHistoryRow[] | undefined),
    [historyQuery.data],
  );

  const [session, setSession] = useState<ConverterSession>(() =>
    readSession(),
  );
  const [dragActive, setDragActive] = useState(false);
  const [isDownloadingLatest, setIsDownloadingLatest] = useState(false);

  useEffect(() => {
    writeSession(session);
  }, [session]);

  async function ingestFile(file: File) {
    if (!["image/png", "image/jpeg", "image/jpg", "image/webp"].includes(file.type)) {
      toast.error("Format file harus PNG, JPG, JPEG, atau WebP");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      toast.error("Ukuran file maksimal 10MB");
      return;
    }
    try {
      const dataUrl = await fileToDataUrl(file);
      setSession((prev) => ({
        ...prev,
        file: {
          blob: file,
          dataUrl,
          fileName: file.name,
          mimeType: file.type as ImageFile["mimeType"],
          size: file.size,
        },
        status: "idle",
        resultUrl: null,
        resultMimeType: null,
        outputBytes: null,
        originalBytes: file.size,
        error: null,
      }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Gagal memuat file");
    }
  }

  async function onFileInputChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    await ingestFile(file);
    event.target.value = "";
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session.file) {
      toast.error("Pilih gambar terlebih dulu");
      return;
    }

    setSession((prev) => ({
      ...prev,
      status: "converting",
      resultUrl: null,
      resultMimeType: null,
      outputBytes: null,
      originalBytes: prev.file?.size ?? prev.originalBytes,
      error: null,
    }));

    try {
      // Multipart langsung ke backend — file 10MB tidak dibengkakkan base64
      // ~33% seperti jalur tRPC JSON sebelumnya.
      const form = new FormData();
      form.append("file", session.file.blob, session.file.fileName);
      form.append("format", session.format);
      form.append("quality", String(session.quality));

      const response = await fetch(`${BACKEND_URL}/api/tools/convert-image`, {
        method: "POST",
        body: form,
        credentials: "include",
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok || !payload) {
        const errorMessage = readRecord(payload)?.error;
        throw new Error(
          typeof errorMessage === "string" && errorMessage
            ? errorMessage
            : "Konversi gambar gagal",
        );
      }
      // Kontrak route: response.ok ⇒ body ConvertResponse.
      const result = payload as ConvertResponse;

      setSession((prev) => ({
        ...prev,
        status: "success",
        resultUrl: result.url,
        resultMimeType: result.mimeType,
        outputBytes: result.outputBytes,
        originalBytes: result.originalBytes,
        error: null,
      }));
      await utils.tools.listMyHistory.invalidate({ kind: "image-converter" });
      toast.success("Konversi selesai");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Konversi gambar gagal";
      setSession((prev) => ({
        ...prev,
        status: "error",
        error: message,
      }));
      toast.error(message);
    }
  }

  async function onDeleteHistory(entry: ConverterHistoryEntry) {
    try {
      await deleteEntry.mutateAsync({ id: entry.id });
      // Bersihkan preview/Download yang masih menunjuk file yang baru dihapus.
      setSession((prev) =>
        prev.resultUrl === entry.resultUrl
          ? {
              ...prev,
              status: "idle",
              resultUrl: null,
              resultMimeType: null,
              outputBytes: null,
              error: null,
            }
          : prev,
      );
      await utils.tools.listMyHistory.invalidate({ kind: "image-converter" });
      toast.success("History dihapus");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Gagal hapus history");
    }
  }

  async function onDownloadLatest() {
    const url = latestResultUrl;
    if (!url) return;

    const latestFormat = latestResultMime?.includes("jpeg") ? "jpg" : "webp";
    const sourceName =
      session.file?.fileName ?? history[0]?.sourceName ?? `converted-${history[0]?.id ?? "latest"}`;
    const baseName = sourceName.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9._-]+/g, "-");
    const filename = `${baseName || "converted-image"}.${latestFormat}`;

    setIsDownloadingLatest(true);
    try {
      const response = await fetch(url, { credentials: "include" });
      if (!response.ok) throw new Error("File hasil tidak bisa diunduh");
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = filename;
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
      toast.success("Download dimulai");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Gagal download file");
    } finally {
      setIsDownloadingLatest(false);
    }
  }

  function onReset() {
    setSession(defaultSession());
  }

  // Fallback ke history hanya saat sesi belum memegang file — kalau user baru
  // upload file (resultUrl di-reset), preview/stats tidak boleh menampilkan
  // hasil konversi lama dari history.
  const hasSessionFile = Boolean(session.file);
  const latestResultUrl =
    session.resultUrl ?? (hasSessionFile ? null : history[0]?.resultUrl ?? null);
  const latestResultMime =
    session.resultMimeType ??
    (hasSessionFile ? null : history[0]?.mimeType ?? null);
  const originalBytes =
    session.originalBytes ??
    session.file?.size ??
    (hasSessionFile ? null : history[0]?.originalBytes ?? null);
  const outputBytes =
    session.outputBytes ??
    (hasSessionFile ? null : history[0]?.outputBytes ?? history[0]?.fileSize ?? null);
  const reductionPercent =
    originalBytes && outputBytes && originalBytes > 0
      ? Math.max(0, Math.round((1 - outputBytes / originalBytes) * 100))
      : null;

  return (
    <article className="flex h-full min-h-0 flex-col border-(--line) bg-(--background)">
      <header className="screen-line-bottom shrink-0 flex min-h-16 items-center justify-between gap-3 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-7 shrink-0 place-items-center border border-(--line) text-(--foreground)">
            <FileImage className="size-3.5" />
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold tracking-tight">
              PNG / JPG to WebP
              <sup className="ml-1 text-[10px] font-medium tracking-normal text-(--muted-foreground)">
                v1
              </sup>
            </h3>
            <p className="line-clamp-1 font-mono text-[10px] tracking-[0.16em] text-(--muted-foreground) uppercase">
              Image convert · local backend
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 font-mono text-[10px] tracking-[0.18em] text-(--muted-foreground) uppercase">
          <span
            className={cn(
              "size-1.5 rounded-full",
              session.status === "converting"
                ? "bg-amber-500"
                : session.status === "error"
                  ? "bg-rose-500"
                  : "bg-emerald-500",
            )}
          />
          {session.status === "converting"
            ? "running"
            : session.status === "error"
              ? "error"
              : "ready"}
        </div>
      </header>

      <div className="shrink-0 px-4 py-4">
        <p className="font-mono text-xs leading-6 text-(--muted-foreground)">
          Upload satu gambar lalu konversi ke <strong>WebP</strong> atau <strong>JPEG</strong> dengan kualitas terkontrol. Layout dijaga stabil agar perpindahan tab tidak memunculkan lonjakan tinggi panel.
        </p>
      </div>

      <div className="screen-line-top min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
        <div className="flex flex-col lg:flex-row lg:items-stretch">
        <section className="min-w-0 border-b border-(--line) p-4 sm:p-5 lg:flex-1 lg:border-r lg:border-b-0">
          <form className="grid min-w-0 grid-cols-1 gap-4" onSubmit={onSubmit}>
            <div
              onDragEnter={(event) => {
                event.preventDefault();
                setDragActive(true);
              }}
              onDragOver={(event) => {
                event.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={(event) => {
                event.preventDefault();
                setDragActive(false);
              }}
              onDrop={async (event) => {
                event.preventDefault();
                setDragActive(false);
                const file = event.dataTransfer.files?.[0];
                if (file) await ingestFile(file);
              }}
              className={cn(
                "relative grid min-h-[360px] grid-cols-1 place-items-center border border-dashed border-(--line) bg-(--muted)/20 p-4",
                dragActive && "border-(--foreground) bg-(--muted)/35",
              )}
            >
              {session.file ? (
                <div className="flex h-full min-w-0 w-full flex-col gap-4">
                  <div className="relative flex aspect-square max-h-[420px] min-h-0 w-full min-w-0 items-center justify-center overflow-hidden border border-(--line) bg-(--background)">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={latestResultUrl ?? session.file.dataUrl}
                      alt={session.file.fileName}
                      className="absolute inset-0 h-full w-full object-contain"
                    />
                  </div>
                  <div className="flex min-w-0 flex-col gap-3 text-xs sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p title={session.file.fileName} className="truncate font-mono text-[11px] tracking-[0.16em] uppercase">
                        {session.file.fileName}
                      </p>
                      <p className="mt-1 text-(--muted-foreground)">
                        Input {formatBytes(session.file.size)}
                        {latestResultMime ? ` · Output ${outputLabel(latestResultMime.includes("jpeg") ? "jpeg" : "webp")}` : ""}
                      </p>
                    </div>
                    <label className="inline-flex cursor-pointer items-center gap-2 border border-(--line) px-3 py-2 font-mono text-[11px] tracking-[0.16em] text-(--muted-foreground) uppercase hover:text-(--foreground)">
                      <Upload className="size-3.5" />
                      Ganti file
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/jpg,image/webp"
                        className="sr-only"
                        onChange={onFileInputChange}
                      />
                    </label>
                  </div>
                </div>
              ) : (
                <div className="grid gap-4 text-center">
                  <div className="mx-auto flex size-12 items-center justify-center border border-(--line) bg-(--background)">
                    <Upload className="size-5 text-(--muted-foreground)" />
                  </div>
                  <div>
                    <p className="font-mono text-[11px] tracking-[0.18em] text-(--muted-foreground) uppercase">
                      Drop image here
                    </p>
                    <h2 className="mt-2 text-base font-medium tracking-[-0.03em]">
                      PNG / JPG / WebP Converter
                    </h2>
                    <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-(--muted-foreground)">
                      Mendukung <strong>PNG</strong>, <strong>JPG/JPEG</strong>, dan <strong>WebP</strong> hingga <strong>10MB</strong>.
                    </p>
                  </div>
                  <div>
                    <label className="inline-flex cursor-pointer items-center gap-2 border border-(--line) px-4 py-2 font-mono text-[11px] tracking-[0.16em] text-(--muted-foreground) uppercase hover:text-(--foreground)">
                      <Upload className="size-3.5" />
                      Select image
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/jpg,image/webp"
                        className="sr-only"
                        onChange={onFileInputChange}
                      />
                    </label>
                  </div>
                </div>
              )}
            </div>

            {session.status === "error" && session.error ? (
              <div className="border border-rose-500/40 bg-rose-500/5 px-3 py-2 text-sm text-rose-300">
                {session.error}
              </div>
            ) : null}

            <div className="flex items-center justify-between gap-2">
              <div className="font-mono text-[10px] tracking-[0.18em] text-(--muted-foreground) uppercase">
                {session.status === "converting"
                  ? "converting image"
                  : session.file
                    ? "ready to convert"
                    : "awaiting file"}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={onReset}
                  disabled={session.status === "converting"}
                  className="h-8 px-2 font-mono text-[11px] tracking-wide"
                >
                  <RefreshCw className="size-3.5" />
                  Reset
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={session.status === "converting" || !session.file}
                  className="h-8 gap-1.5 px-3 font-mono text-[11px] tracking-wide"
                >
                  {session.status === "converting" ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <FileImage className="size-3.5" />
                  )}
                  {session.status === "converting" ? "Converting…" : "Convert"}
                </Button>
              </div>
            </div>
          </form>
        </section>

        <aside className="flex min-h-full w-full min-w-0 flex-col p-4 sm:p-5 lg:w-[360px] lg:shrink-0 xl:w-[384px]">
          <div className="grid min-w-0 grid-cols-1 gap-4">
            <div className="border border-(--line) bg-(--background)">
              <div className="border-b border-(--line) px-3 py-2.5">
                <p className="profile-kicker">Output format</p>
              </div>
              <div className="grid min-w-0 grid-cols-2">
                {(["webp", "jpeg"] as const).map((format) => {
                  const active = session.format === format;
                  return (
                    <button
                      key={format}
                      type="button"
                      onClick={() =>
                        setSession((prev) => ({
                          ...prev,
                          format,
                          status: prev.status === "success" ? "idle" : prev.status,
                          resultUrl: prev.status === "success" ? null : prev.resultUrl,
                          resultMimeType:
                            prev.status === "success" ? null : prev.resultMimeType,
                          outputBytes:
                            prev.status === "success" ? null : prev.outputBytes,
                        }))
                      }
                      className={cn(
                        "min-w-0 border-r border-(--line) px-3 py-3 text-center font-mono text-[11px] tracking-[0.16em] uppercase transition-colors last:border-r-0 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-(--foreground)",
                        active
                          ? "bg-(--foreground) text-(--background)"
                          : "text-(--muted-foreground) hover:bg-(--muted)/25 hover:text-(--foreground)",
                      )}
                    >
                      {outputLabel(format)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="border border-(--line) bg-(--background) p-3">
              <label
                htmlFor="converter-quality"
                className="flex items-center justify-between gap-3 font-mono text-[10px] tracking-[0.2em] text-(--muted-foreground) uppercase"
              >
                <span>Quality</span>
                <span className="border border-(--line) px-2 py-1 text-(--foreground) tabular-nums tracking-[0.12em]">
                  {session.quality}%
                </span>
              </label>
              <input
                id="converter-quality"
                type="range"
                min={1}
                max={100}
                step={1}
                value={session.quality}
                style={
                  {
                    "--converter-quality": `${session.quality}%`,
                  } as CSSProperties
                }
                onChange={(event) =>
                  setSession((prev) => ({
                    ...prev,
                    quality: Number(event.target.value),
                    status: prev.status === "success" ? "idle" : prev.status,
                    resultUrl: prev.status === "success" ? null : prev.resultUrl,
                    resultMimeType:
                      prev.status === "success" ? null : prev.resultMimeType,
                    outputBytes: prev.status === "success" ? null : prev.outputBytes,
                  }))
                }
                className="mt-4 h-8 w-full cursor-pointer appearance-none bg-transparent focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 [&::-moz-range-progress]:h-px [&::-moz-range-progress]:bg-(--foreground) [&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-none [&::-moz-range-thumb]:border [&::-moz-range-thumb]:border-(--foreground) [&::-moz-range-thumb]:bg-(--background) [&::-moz-range-thumb]:shadow-none [&::-moz-range-track]:h-px [&::-moz-range-track]:bg-(--line) [&::-webkit-slider-runnable-track]:h-px [&::-webkit-slider-runnable-track]:bg-[linear-gradient(to_right,var(--foreground)_0,var(--foreground)_var(--converter-quality),var(--line)_var(--converter-quality),var(--line)_100%)] [&::-webkit-slider-thumb]:mt-[-7px] [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:border-(--foreground) [&::-webkit-slider-thumb]:bg-(--background) [&::-webkit-slider-thumb]:shadow-none focus-visible:[&::-moz-range-thumb]:ring-2 focus-visible:[&::-moz-range-thumb]:ring-(--ring)/40 focus-visible:[&::-webkit-slider-thumb]:ring-2 focus-visible:[&::-webkit-slider-thumb]:ring-(--ring)/40"
              />
              <div className="mt-2 flex items-center justify-between font-mono text-[10px] tracking-[0.14em] text-(--muted-foreground) uppercase">
                <span>1</span>
                <span>100</span>
              </div>
            </div>

            <div className="border border-(--line) p-3">
              <p className="profile-kicker">Current stats</p>
              <dl className="mt-3 grid gap-2 text-xs">
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-(--muted-foreground)">Original</dt>
                  <dd className="font-mono">{formatBytes(originalBytes)}</dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-(--muted-foreground)">Output</dt>
                  <dd className="font-mono">{formatBytes(outputBytes)}</dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-(--muted-foreground)">Reduction</dt>
                  <dd className="font-mono">
                    {reductionPercent === null ? "—" : `${reductionPercent}%`}
                  </dd>
                </div>
              </dl>
            </div>

            {latestResultUrl ? (
              <button
                type="button"
                onClick={() => void onDownloadLatest()}
                disabled={isDownloadingLatest}
                className="inline-flex items-center justify-center gap-2 border border-(--line) px-3 py-2 font-mono text-[11px] tracking-[0.16em] text-(--muted-foreground) uppercase hover:text-(--foreground) disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isDownloadingLatest ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Download className="size-3.5" />
                )}
                {isDownloadingLatest ? "Saving…" : "Download latest"}
              </button>
            ) : null}

            <div className="border border-(--line)">
              <div className="flex items-center justify-between border-b border-(--line) px-3 py-2.5">
                <span className="font-mono text-[10px] tracking-[0.2em] text-(--muted-foreground) uppercase">
                  History
                </span>
                <span className="font-mono text-[10px] tabular-nums text-(--muted-foreground)">
                  {(history.length).toString().padStart(2, "0")}
                </span>
              </div>
              <div className="max-h-[320px] overflow-y-auto">
                {historyQuery.isLoading ? (
                  <div className="px-3 py-4 text-sm text-(--muted-foreground)">
                    Loading history...
                  </div>
                ) : history.length === 0 ? (
                  <div className="px-3 py-4 text-sm text-(--muted-foreground)">
                    Belum ada hasil konversi.
                  </div>
                ) : (
                  <ul className="divide-y divide-(--line)">
                    {history.map((entry) => (
                      <li key={entry.id} className="px-3 py-3">
                        <div className="flex items-start justify-between gap-3">
                          <button
                            type="button"
                            onClick={() =>
                              setSession((prev) => ({
                                ...prev,
                                status: "success",
                                resultUrl: entry.resultUrl,
                                resultMimeType: entry.mimeType,
                                outputBytes: entry.outputBytes,
                                originalBytes: entry.originalBytes,
                                error: null,
                              }))
                            }
                            className="min-w-0 flex-1 text-left"
                          >
                            <p title={entry.sourceName} className="truncate font-mono text-[11px] tracking-[0.14em] uppercase text-(--foreground)">
                              {entry.sourceName}
                            </p>
                            <p className="mt-1 text-xs text-(--muted-foreground)">
                              {outputLabel(entry.format === "jpeg" ? "jpeg" : "webp")} · {formatBytes(entry.outputBytes ?? entry.fileSize)}
                              {entry.width && entry.height ? ` · ${entry.width}×${entry.height}` : ""}
                            </p>
                            <p className="mt-1 text-[11px] text-(--muted-foreground)">
                              {formatDate(new Date(entry.createdAt))}
                            </p>
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeleteHistory(entry)}
                            disabled={deleteEntry.isPending}
                            className="font-mono text-[10px] tracking-[0.16em] text-(--muted-foreground) uppercase hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            Delete
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </aside>
        </div>
      </div>
    </article>
  );
}
