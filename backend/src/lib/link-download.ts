import { spawn } from "node:child_process";

export type LinkErrorCode =
  | "INVALID_LINK" | "UNSUPPORTED" | "PLAYLIST" | "LIVE" | "LOGIN_REQUIRED" | "BLOCKED"
  | "NO_AUDIO" | "TOO_LARGE" | "TIMEOUT" | "BUSY" | "FAILED";

/** Kesalahan yang pesannya aman ditampilkan ke pengguna. */
export class LinkError extends Error {
  constructor(readonly code: LinkErrorCode, message: string) {
    super(message);
  }
}

export type VideoInfo = {
  title: string;
  uploader: string | null;
  platform: string;
  duration: number | null;
  /** Sisi terpendek tiap resolusi, dari yang terbesar. Kosong kalau platform tidak memberi ukuran. */
  resolutions: number[];
  hasVideo: boolean;
  hasAudio: boolean;
};

const PLATFORM_HOSTS: Record<string, string> = Object.fromEntries(
  Object.entries({
    YouTube: ["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"],
    TikTok: ["tiktok.com", "www.tiktok.com", "m.tiktok.com", "vm.tiktok.com", "vt.tiktok.com"],
    Instagram: ["instagram.com", "www.instagram.com"],
    Facebook: ["facebook.com", "www.facebook.com", "m.facebook.com", "web.facebook.com", "fb.watch"],
    X: ["x.com", "www.x.com", "mobile.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"],
  }).flatMap(([platform, hosts]) => hosts.map((host) => [host, platform])),
);

// Lapis kedua setelah allowlist host. Extractor generic sengaja tidak ada: backend satu
// jaringan dengan Postgres, Redis, dan n8n, jadi link bebas membuka celah SSRF.
const EXTRACTORS = "youtube.*,tiktok.*,vm\\.tiktok,instagram.*,facebook.*,twitter.*";

export const YT_DLP_BASE_ARGS = [
  "--ignore-config", "--no-playlist", "--js-runtimes", "node", "--use-extractors", EXTRACTORS,
  "--socket-timeout", "20", "--color", "never",
];

const MAX_REDIRECTS = 3;
const MAX_OUTPUT_CHARS = 30_000_000;

/** Hanya https ke host platform yang dikenal, tanpa port atau kredensial. */
export function checkLink(raw: string, base?: URL): URL {
  let url: URL;
  try {
    url = new URL(raw.trim(), base);
  } catch {
    throw new LinkError("INVALID_LINK", "Link tidak valid. Salin link lengkap yang diawali https://.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new LinkError("INVALID_LINK", "Link harus diawali https://.");
  }
  if (!Object.hasOwn(PLATFORM_HOSTS, url.hostname) || url.port || url.username || url.password) {
    throw new LinkError("UNSUPPORTED", "Platform tidak didukung. Gunakan link YouTube, TikTok, Instagram, Facebook, atau X.");
  }
  url.protocol = "https:";
  return url;
}

const isFacebookShortLink = (url: URL) => url.hostname === "fb.watch"
  || (PLATFORM_HOSTS[url.hostname] === "Facebook" && /^\/share(\/|$)/.test(url.pathname));

/** yt-dlp tidak mengenali fb.watch dan facebook.com/share, jadi tujuannya dicari di sini. */
export async function resolveLink(raw: string, signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<URL> {
  let url = checkLink(raw);
  for (let hop = 0; isFacebookShortLink(url); hop += 1) {
    if (hop === MAX_REDIRECTS) {
      throw new LinkError("FAILED", "Link Facebook ini dialihkan terlalu banyak kali.");
    }
    let response: Response;
    try {
      response = await fetcher(url, {
        redirect: "manual",
        headers: { "User-Agent": "Mozilla/5.0", "Accept-Language": "en" },
        signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
      });
    } catch {
      if (signal.aborted) throw abortError(signal);
      throw new LinkError("FAILED", "Link Facebook ini tidak bisa dibuka dari server.");
    }
    await response.body?.cancel();
    const location = response.headers.get("location");
    if (response.status < 300 || response.status >= 400 || !location) {
      throw new LinkError("LOGIN_REQUIRED", "Link Facebook ini tidak mengarah ke video publik. Videonya mungkin privat, dihapus, atau butuh login.");
    }
    url = checkLink(location, url);
  }
  if (PLATFORM_HOSTS[url.hostname] === "Facebook" && /^\/login(\/|\.php|$)/.test(url.pathname)) {
    throw new LinkError("LOGIN_REQUIRED", "Facebook meminta login untuk membuka video ini.");
  }
  return url;
}

export function abortError(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  if (reason instanceof LinkError) return reason;
  if (reason instanceof DOMException && reason.name === "TimeoutError") {
    return new LinkError("TIMEOUT", "Waktu habis. Platform terlalu lama menjawab, coba lagi.");
  }
  return reason instanceof Error ? reason : new Error("Dibatalkan");
}

/**
 * Menjalankan program tanpa shell dalam process group sendiri, supaya pembatalan juga
 * menghentikan anak prosesnya (ffmpeg, node). Selesai hanya setelah semuanya berhenti.
 */
export function runProcess(command: string, args: string[], options: {
  signal: AbortSignal;
  searchPath?: string;
  onLine?: (line: string) => void;
}): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const { signal, onLine } = options;
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(abortError(signal));
    const child = spawn(command, args, {
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
      // Env backend berisi rahasia, jadi hanya yang diperlukan yang diteruskan.
      env: {
        PATH: options.searchPath ?? process.env.PATH,
        HOME: process.env.HOME,
        PYTHONUTF8: "1",
      } as unknown as NodeJS.ProcessEnv,
    });
    let stdout = "", stderr = "", pending = "", overflow = false;
    const signalGroup = (name: NodeJS.Signals) => {
      if (!child.pid) return;
      try {
        process.kill(-child.pid, name);
      } catch {
        // prosesnya sudah berhenti
      }
    };
    // SIGINT memberi yt-dlp kesempatan menunggu ffmpeg-nya berhenti. SIGKILL langsung
    // meninggalkan proses zombie di container karena PID 1 tidak membereskannya.
    let forceKill: NodeJS.Timeout | undefined;
    const kill = () => {
      signalGroup("SIGINT");
      forceKill ??= setTimeout(() => signalGroup("SIGKILL"), 3000);
    };
    signal.addEventListener("abort", kill, { once: true });
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      if (!onLine) {
        stdout += chunk;
        if (stdout.length > MAX_OUTPUT_CHARS) {
          overflow = true;
          kill();
        }
        return;
      }
      const lines = (pending + chunk).split("\n");
      pending = lines.pop()!;
      for (const line of lines) onLine(line);
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-16_000);
    });
    child.on("error", (error: NodeJS.ErrnoException) => {
      clearTimeout(forceKill);
      signal.removeEventListener("abort", kill);
      reject(error.code === "ENOENT" ? new LinkError("FAILED", `${command} belum terpasang di server.`) : error);
    });
    child.on("close", (code) => {
      clearTimeout(forceKill);
      signal.removeEventListener("abort", kill);
      if (signal.aborted) return reject(abortError(signal));
      if (overflow) return reject(new LinkError("FAILED", "Data dari platform terlalu besar untuk diproses."));
      if (pending) onLine?.(pending);
      resolve({ code, stdout, stderr });
    });
  });
}

/** Mengubah stderr yt-dlp menjadi pesan yang membedakan penyebabnya. */
export function explainYtDlp(stderr: string): LinkError {
  const line = stderr.split("\n").filter((entry) => entry.startsWith("ERROR:")).at(-1) ?? stderr.trim().split("\n").at(-1) ?? "";
  const detail = line
    .replace(/^ERROR:\s*/, "")
    .replace(/;? ?please report this issue.*$/i, "")
    .replace(/\s*(Use --cookies|See\s+https?:\/\/|Confirm you are on).*$/, "")
    .slice(0, 300)
    .trim();
  const low = line.toLowerCase();
  const fail = (code: LinkErrorCode, message: string) => new LinkError(code, detail ? `${message} Detail: ${detail}` : message);

  if (/unsupported url|no suitable extractor/.test(low)) {
    return new LinkError("UNSUPPORTED", "Halaman ini tidak didukung. Buka videonya, lalu salin link video itu.");
  }
  if (/not a bot/.test(low)) return fail("BLOCKED", "Platform menolak server ini dan meminta verifikasi bot.");
  if (/http error (403|429)/.test(low)) {
    return fail("BLOCKED", "Platform menolak permintaan dari server ini. Coba lagi beberapa menit lagi.");
  }
  if (/live event will begin|premieres in|not currently live/.test(low)) {
    return fail("LIVE", "Siaran langsung tidak didukung. Coba lagi setelah videonya selesai tayang.");
  }
  if (/unable to obtain file audio codec/.test(low)) return new LinkError("NO_AUDIO", "Video ini tidak punya suara.");
  if (/drm/.test(low)) return fail("FAILED", "Video ini dilindungi DRM dan tidak bisa diunduh.");
  if (/private|sign in|log in|logged.in|login|cookies|members-only|join this channel/.test(low)) {
    return fail("LOGIN_REQUIRED", "Video ini privat, dihapus, atau butuh login.");
  }
  if (/timed out|timeout/.test(low)) return fail("TIMEOUT", "Waktu habis saat menghubungi platform.");
  return fail("FAILED", "yt-dlp gagal memproses link ini.");
}

type RawFormat = { vcodec?: string | null; acodec?: string | null; width?: number | null; height?: number | null };
type RawInfo = {
  _type?: string;
  title?: string | null;
  uploader?: string | null;
  channel?: string | null;
  duration?: number | null;
  is_live?: boolean | null;
  live_status?: string | null;
  formats?: RawFormat[] | null;
  entries?: (RawInfo | null)[] | null;
};

/** Sisi terpendek, supaya video vertikal 720x1280 terbaca 720p. */
export const shortSide = (size: { width?: number | null; height?: number | null }) =>
  size.width && size.height ? Math.min(size.width, size.height) : size.height || size.width || null;

/** Membaca data video dan menolak playlist serta siaran langsung. `raw` bisa dipakai lagi lewat --load-info-json. */
export async function probeLink(url: URL, options: { signal: AbortSignal; searchPath?: string }) {
  const { code, stdout, stderr } = await runProcess("yt-dlp", [
    ...YT_DLP_BASE_ARGS, "--flat-playlist", "--playlist-end", "2", "--dump-single-json", "--", url.href,
  ], options);
  if (code !== 0) throw explainYtDlp(stderr);

  let raw: RawInfo | null;
  try {
    raw = JSON.parse(stdout) as RawInfo | null;
  } catch {
    raw = null;
  }
  if (!raw) throw explainYtDlp(stderr);
  if (raw._type === "playlist") {
    const entries = (raw.entries ?? []).filter((entry) => entry !== null);
    if (entries.length === 0) throw new LinkError("FAILED", "Tidak ada video di link ini.");
    // Postingan dengan satu video bisa datang sebagai playlist berisi satu entri lengkap.
    if (entries.length > 1 || !entries[0]!.formats?.length) {
      throw new LinkError("PLAYLIST", "Link ini berisi playlist atau beberapa video. Buka salah satu videonya, lalu tempel link video itu.");
    }
    raw = entries[0]!;
  }
  if (raw.is_live || raw.live_status === "is_live" || raw.live_status === "is_upcoming") {
    throw new LinkError("LIVE", "Siaran langsung tidak didukung. Coba lagi setelah siarannya selesai.");
  }

  const formats = raw.formats ?? [];
  const videos = formats.filter((format) => format.vcodec !== "none");
  const sides = videos.map(shortSide).filter((side) => side !== null);
  const info: VideoInfo = {
    title: raw.title?.trim() || "Tanpa judul",
    uploader: raw.uploader || raw.channel || null,
    platform: PLATFORM_HOSTS[url.hostname]!,
    duration: raw.duration ?? null,
    resolutions: [...new Set(sides)].sort((a, b) => b - a),
    hasVideo: videos.length > 0,
    hasAudio: formats.some((format) => format.acodec !== "none"),
  };
  return { info, raw };
}
