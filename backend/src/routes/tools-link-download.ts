import { randomUUID } from "node:crypto";
import { createReadStream, mkdirSync, rmSync } from "node:fs";
import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";

import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";

import {
  abortError, checkLink, explainYtDlp, LinkError, probeLink, resolveLink, runProcess, shortSide, YT_DLP_BASE_ARGS,
  type LinkErrorCode,
} from "../lib/link-download.js";
import { SlidingWindowRateLimiter } from "../lib/sliding-window-rate-limit.js";
import { isAdmin, type Actor } from "../shop/permissions.js";

const MAX_RUNNING_JOBS = 2;
const MAX_RUNNING_CHECKS = 3;
const MAX_FILE_BYTES = 1024 ** 3;
const JOB_TIMEOUT_MS = 30 * 60_000;
const INFO_TIMEOUT_MS = 60_000;
const KEEP_MS = 60 * 60_000;
const OUTPUT_NAME = "media";

const infoBody = z.strictObject({ url: z.string().trim().min(1).max(2048) });
const jobBody = infoBody.extend({
  quality: z.union([z.literal("best"), z.literal("audio"), z.number().int().min(1).max(10_000)]),
});
type Quality = z.infer<typeof jobBody>["quality"];

type JobStatus = "queued" | "checking" | "downloading" | "processing" | "done" | "error" | "cancelled";
type Job = {
  id: string;
  userId: string;
  url: string;
  quality: Quality;
  dir: string;
  control: AbortController;
  status: JobStatus;
  title: string | null;
  progress: { part: "video" | "audio"; done: number; total: number | null; speed: number | null } | null;
  error: string | null;
  errorCode: LinkErrorCode | null;
  result: { fileName: string; size: number; resolution: number | null; hasAudio: boolean; expiresAt: string } | null;
};

class Cancelled extends Error {}

const ERROR_STATUS: Record<LinkErrorCode, 400 | 422 | 429 | 502 | 504> = {
  INVALID_LINK: 400, UNSUPPORTED: 400, PLAYLIST: 422, LIVE: 422, LOGIN_REQUIRED: 422, NO_AUDIO: 422,
  TOO_LARGE: 422, BUSY: 429, BLOCKED: 502, FAILED: 502, TIMEOUT: 504,
};

/** Job ada di memori satu proses. Kalau backend dijalankan lebih dari satu replika, pindahkan ke Redis. */
export function createLinkDownloadRoutes(
  getUser: (headers: Headers) => Promise<Actor | null>,
  options: {
    dir?: string;
    searchPath?: string;
    fetcher?: typeof fetch;
    maxFileBytes?: number;
    jobTimeoutMs?: number;
  } = {},
) {
  const { searchPath, fetcher, maxFileBytes = MAX_FILE_BYTES, jobTimeoutMs = JOB_TIMEOUT_MS } = options;
  // Di luar public/uploads karena /uploads/* terbuka untuk umum. Sisa file dari proses sebelumnya dibuang.
  const root = options.dir ?? path.join(tmpdir(), "porto-link-downloads");
  rmSync(root, { recursive: true, force: true });
  mkdirSync(root, { recursive: true, mode: 0o700 });

  const jobs = new Map<string, Job>();
  const queue: Job[] = [];
  let runningJobs = 0;
  let runningChecks = 0;
  const infoLimit = new SlidingWindowRateLimiter({ windowMs: 10 * 60_000, maxHits: 30 });
  const jobLimit = new SlidingWindowRateLimiter({ windowMs: 60 * 60_000, maxHits: 20 });

  const tooLarge = () => new LinkError("TOO_LARGE",
    `File terlalu besar. Batasnya ${Math.round(maxFileBytes / 1024 ** 2)} MB, coba resolusi yang lebih rendah.`);

  function onLine(job: Job, line: string) {
    if (line.includes("larger than max-filesize")) return job.control.abort(tooLarge());
    const [mark, ...values] = line.trim().split(" ");
    if (mark === "@post") job.status = "processing";
    if (mark !== "@progress") return;
    const [done, total, estimate, speed] = values.map((value) => (Number.isFinite(Number(value)) ? Number(value) : null));
    // Unduhan YouTube dipotong per bagian, jadi --max-filesize tidak melihat ukuran penuhnya.
    if (total && total > maxFileBytes) return job.control.abort(tooLarge());
    job.status = "downloading";
    job.progress = {
      part: values[4] === "none" ? "audio" : "video",
      done: done ?? 0,
      total: total || estimate || null,
      speed: speed ?? null,
    };
  }

  /** --max-filesize tidak berlaku kalau platform tidak memberi ukuran, jadi ukuran di disk ikut dipantau. */
  async function watchSize(job: Job) {
    for (const name of await readdir(job.dir).catch(() => [])) {
      const size = await stat(path.join(job.dir, name)).then((file) => file.size, () => 0);
      if (size > maxFileBytes) return job.control.abort(tooLarge());
    }
  }

  async function download(job: Job) {
    const signal = job.control.signal;
    job.status = "checking";
    await mkdir(job.dir, { mode: 0o700 });
    const url = await resolveLink(job.url, signal, fetcher);
    const { info, raw } = await probeLink(url, { signal, searchPath });
    job.title = info.title;
    if (job.quality === "audio" && !info.hasAudio) throw new LinkError("NO_AUDIO", "Video ini tidak punya suara.");
    if (job.quality !== "audio" && !info.hasVideo) throw new LinkError("FAILED", "Link ini tidak berisi video.");
    const infoFile = path.join(job.dir, "info.json");
    await writeFile(infoFile, JSON.stringify(raw));

    const audio = job.quality === "audio";
    job.status = "downloading";
    const { code, stderr } = await runProcess("yt-dlp", [
      ...YT_DLP_BASE_ARGS,
      "--newline", "--progress", "--progress-delta", "0.5",
      "--progress-template", "download:@progress %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s %(progress.speed)s %(info.vcodec)s",
      "--progress-template", "postprocess:@post %(progress.status)s",
      "--max-filesize", String(maxFileBytes),
      "--output", path.join(job.dir, `${OUTPUT_NAME}.%(ext)s`),
      ...(audio
        // Format audio TikTok adalah lagu aslinya, bukan suara videonya.
        ? ["--format", info.platform === "TikTok" ? "b/ba" : "ba/b", "--extract-audio", "--audio-format", "mp3", "--audio-quality", "192K"]
        : ["--format", "bv*+ba/b/bv*", "--format-sort", `${job.quality === "best" ? "res" : `res:${job.quality}`},vcodec:h264,acodec:aac`,
          "--merge-output-format", "mp4", "--remux-video", "mp4"]),
      // Memakai hasil pemeriksaan tadi, jadi yang diunduh pasti video yang sudah lolos pemeriksaan.
      "--load-info-json", infoFile,
    ], { signal, searchPath, onLine: (line) => onLine(job, line) });
    if (code !== 0) throw explainYtDlp(stderr);

    // yt-dlp bisa berhenti tanpa exit code error, jadi file hasilnya diperiksa langsung.
    const extension = audio ? "mp3" : "mp4";
    const file = path.join(job.dir, `${OUTPUT_NAME}.${extension}`);
    const size = await stat(file).then((entry) => entry.size, () => 0);
    if (!size) throw new LinkError("FAILED", "yt-dlp selesai tanpa menghasilkan file.");
    if (size > maxFileBytes) throw tooLarge();
    const streams = await readStreams(file, signal);
    job.result = {
      fileName: `${safeTitle(info.title)}.${extension}`,
      size,
      resolution: audio ? null : shortSide(streams.find((stream) => stream.codec_type === "video") ?? {}),
      hasAudio: streams.some((stream) => stream.codec_type === "audio"),
      expiresAt: new Date(Date.now() + KEEP_MS).toISOString(),
    };
  }

  /** Resolusi dibaca dari file hasil, bukan dari yang dijanjikan platform. */
  async function readStreams(file: string, signal: AbortSignal) {
    const { code, stdout } = await runProcess("ffprobe", [
      "-v", "error", "-show_entries", "stream=codec_type,width,height", "-of", "json", file,
    ], { signal, searchPath });
    if (code !== 0) throw new LinkError("FAILED", "File hasil rusak dan tidak bisa dibaca.");
    return (JSON.parse(stdout) as { streams: { codec_type: string; width?: number; height?: number }[] }).streams;
  }

  async function run(job: Job) {
    const timeout = setTimeout(() => job.control.abort(
      new LinkError("TIMEOUT", `Waktu habis. Satu unduhan dibatasi ${Math.round(jobTimeoutMs / 60_000)} menit.`)), jobTimeoutMs);
    const watcher = setInterval(() => void watchSize(job), 1000);
    try {
      await download(job);
      if (job.control.signal.aborted) throw abortError(job.control.signal);
      job.status = "done";
    } catch (error) {
      // File dihapus dulu, baru statusnya berubah, supaya "gagal" dan "batal" berarti sudah bersih.
      await rm(job.dir, { recursive: true, force: true }).catch(() => undefined);
      fail(job, error);
    } finally {
      clearTimeout(timeout);
      clearInterval(watcher);
      forgetLater(job);
    }
  }

  function fail(job: Job, error: unknown) {
    job.result = null;
    if (error instanceof Cancelled) {
      job.status = "cancelled";
      return;
    }
    if (!(error instanceof LinkError)) console.error("[link-download] job failed:", error instanceof Error ? error.message : String(error));
    job.status = "error";
    job.errorCode = error instanceof LinkError ? error.code : "FAILED";
    job.error = error instanceof LinkError ? error.message : "Unduhan gagal karena kesalahan di server.";
  }

  function forgetLater(job: Job) {
    setTimeout(() => {
      jobs.delete(job.id);
      void rm(job.dir, { recursive: true, force: true }).catch(() => undefined);
    }, KEEP_MS).unref();
  }

  function startNext() {
    while (runningJobs < MAX_RUNNING_JOBS && queue.length > 0) {
      runningJobs += 1;
      void run(queue.shift()!).finally(() => {
        runningJobs -= 1;
        startNext();
      });
    }
  }

  const reply = (c: Context, error: LinkError) => c.json({ error: error.message, code: error.code }, ERROR_STATUS[error.code]);
  const view = ({ id, status, quality, title, progress, error, errorCode, result }: Job) =>
    ({ id, status, quality, title, progress, error, errorCode, result });

  const app = new Hono<{ Variables: { userId: string } }>();
  app.use("*", bodyLimit({ maxSize: 8192 }));
  app.use("*", async (c, next) => {
    const actor = await getUser(c.req.raw.headers);
    if (!actor) return c.json({ error: "Masuk dulu untuk memakai Link Downloader." }, 401);
    if (!isAdmin(actor)) return c.json({ error: "Link Downloader hanya untuk admin." }, 403);
    // Tipe JSON memaksa preflight CORS, jadi situs lain tidak bisa mengirim form ke sini.
    if (c.req.method === "POST" && c.req.header("Content-Type")?.split(";")[0] !== "application/json") {
      return c.json({ error: "Gunakan JSON." }, 415);
    }
    c.set("userId", actor.id);
    await next();
  });

  // Job milik orang lain dijawab sama seperti job yang tidak ada.
  const findJob = (c: Context) => {
    const job = jobs.get(c.req.param("id") ?? "");
    return job?.userId === c.get("userId") ? job : undefined;
  };
  const missing = (c: Context) => c.json({ error: "Unduhan tidak ditemukan. File dihapus satu jam setelah selesai." }, 404);

  app.post("/info", async (c) => {
    const body = infoBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "Tempel satu link video yang valid." }, 400);
    if (!infoLimit.hit(c.get("userId"))) return c.json({ error: "Terlalu banyak pemeriksaan link. Coba lagi beberapa menit lagi." }, 429);
    try {
      checkLink(body.data.url);
      if (runningChecks >= MAX_RUNNING_CHECKS) throw new LinkError("BUSY", "Server sedang memeriksa link lain. Coba lagi sebentar.");
      runningChecks += 1;
      try {
        const signal = AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(INFO_TIMEOUT_MS)]);
        const url = await resolveLink(body.data.url, signal, fetcher);
        return c.json((await probeLink(url, { signal, searchPath })).info);
      } finally {
        runningChecks -= 1;
      }
    } catch (error) {
      if (error instanceof LinkError) return reply(c, error);
      if (!c.req.raw.signal.aborted) console.error("[link-download] info failed:", error instanceof Error ? error.message : String(error));
      return c.json({ error: "Link gagal diperiksa karena kesalahan di server." }, 500);
    }
  });

  app.post("/jobs", async (c) => {
    const body = jobBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "Link atau pilihan kualitas tidak valid." }, 400);
    try {
      checkLink(body.data.url);
    } catch (error) {
      if (error instanceof LinkError) return reply(c, error);
      throw error;
    }
    if (!jobLimit.hit(c.get("userId"))) return c.json({ error: "Terlalu banyak unduhan. Batasnya 20 per jam." }, 429);
    const id = randomUUID();
    const job: Job = {
      id, userId: c.get("userId"), ...body.data, dir: path.join(root, id), control: new AbortController(),
      status: "queued", title: null, progress: null, error: null, errorCode: null, result: null,
    };
    jobs.set(id, job);
    queue.push(job);
    startNext();
    return c.json({ id }, 202);
  });

  app.get("/jobs/:id", (c) => {
    const job = findJob(c);
    return job ? c.json(view(job)) : missing(c);
  });

  app.post("/jobs/:id/cancel", (c) => {
    const job = findJob(c);
    if (!job) return missing(c);
    const waiting = queue.indexOf(job);
    if (waiting >= 0) {
      queue.splice(waiting, 1);
      job.status = "cancelled";
      forgetLater(job);
    } else if (!["done", "error", "cancelled"].includes(job.status)) {
      job.control.abort(new Cancelled());
    }
    return c.json({ ok: true });
  });

  app.get("/jobs/:id/file", (c) => {
    const job = findJob(c);
    if (!job) return missing(c);
    if (!job.result || job.status !== "done") return c.json({ error: "File belum siap." }, 409);
    const extension = path.extname(job.result.fileName);
    const stream = createReadStream(path.join(job.dir, OUTPUT_NAME + extension));
    return c.body(Readable.toWeb(stream) as ReadableStream, 200, {
      "Content-Type": extension === ".mp3" ? "audio/mpeg" : "video/mp4",
      "Content-Length": String(job.result.size),
      "Content-Disposition": `attachment; filename="video${extension}"; filename*=UTF-8''${encodeFileName(job.result.fileName)}`,
      "X-Content-Type-Options": "nosniff",
    });
  });

  return app;
}

/** Judul menjadi nama file: tanpa karakter kontrol, pemisah folder, atau surrogate yang rusak. */
function safeTitle(title: string) {
  const clean = title.replace(/[\p{Cc}\p{Cs}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, " ").replace(/[\\/:*?"<>|]/g, "-").replace(/\s+/g, " ");
  return Array.from(clean).slice(0, 120).join("").replace(/^[.\s]+|[.\s]+$/g, "") || "video";
}

const encodeFileName = (name: string) => encodeURIComponent(name)
  .replace(/['()*]/g, (char) => "%" + char.charCodeAt(0).toString(16).toUpperCase());
