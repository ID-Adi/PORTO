import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { createLinkDownloadRoutes } from "../tools-link-download.js";

process.env.ADMIN_EMAIL = "admin@example.org";

// yt-dlp dan ffprobe tiruan berjalan sebagai proses sungguhan, jadi spawn, pembatalan, dan pembersihan ikut teruji.
const sandbox = mkdtempSync(path.join(tmpdir(), "link-download-test-"));
const bin = path.join(sandbox, "bin"), calls = path.join(sandbox, "calls.log"), pids = path.join(sandbox, "pids.log");
const YT_DLP = `#!/usr/bin/env node
const fs = require("fs"), { spawn } = require("child_process");
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ args, secret: process.env.DATABASE_URL ?? null }) + "\\n");
const video = (title, extra) => ({ _type: "video", title, duration: 5, formats: [
  { vcodec: "none", acodec: "mp4a" }, { vcodec: "avc1", acodec: "none", width: 720, height: 1280 }, { vcodec: "vp9", width: 1080, height: 1920 }], ...extra });
if (args.includes("--dump-single-json")) {
  const id = new URL(args.at(-1)).searchParams.get("v");
  if (id === "private") { console.error("ERROR: [youtube] x: Private video. Sign in if you've been granted access"); process.exit(1); }
  if (id === "broken") { console.error("ERROR: [youtube] x: Something broke"); process.exit(1); }
  if (id === "refused") { console.error("ERROR: [twitter] x: Unable to download JSON metadata: HTTP Error 403: Forbidden"); process.exit(1); }
  if (id === "list") console.log(JSON.stringify({ _type: "playlist", entries: [{ _type: "url" }, { _type: "url" }] }));
  else if (id === "live") console.log(JSON.stringify(video("live", { is_live: true })));
  else if (id === "nosize") console.log(JSON.stringify(video("nosize", { formats: [{}] })));
  else console.log(JSON.stringify(video(id)));
} else {
  const { title } = JSON.parse(fs.readFileSync(args[args.indexOf("--load-info-json") + 1], "utf8"));
  const out = args[args.indexOf("--output") + 1].replace("%(ext)s", args.includes("--extract-audio") ? "mp3" : "mp4");
  console.log("@progress 50 100 NA 10 avc1");
  if (title === "empty") process.exit(0);
  if (title === "announced") { console.log("@progress 1 5000 NA 10 avc1"); setTimeout(() => {}, 60000); return; }
  if (title === "aborted") { console.log("[download] File is larger than max-filesize (9 bytes > 1 bytes). Aborting."); process.exit(0); }
  fs.writeFileSync(out, title === "huge" ? Buffer.alloc(5000) : "hasil");
  if (title === "slow" || title === "huge") {
    const child = spawn("sleep", ["60"]);
    fs.appendFileSync(${JSON.stringify(pids)}, process.pid + "\\n" + child.pid + "\\n");
    setTimeout(() => {}, 60000);
  }
}
`;
const FFPROBE = `#!/usr/bin/env node
console.log(JSON.stringify({ streams: [{ codec_type: "video", width: 720, height: 1280 }, { codec_type: "audio" }] }));
`;

const users: Record<string, { id: string; email: string; role: string }> = {
  admin: { id: "1", email: "admin@example.org", role: "user" },
  admin2: { id: "2", email: "second@example.org", role: "admin" },
  customer: { id: "3", email: "buyer@example.org", role: "user" },
};
const redirects: Record<string, string> = {
  "https://fb.watch/evil/": "http://169.254.169.254/latest/meta-data",
  "https://fb.watch/other/": "https://example.com/video",
  "https://fb.watch/ok/": "https://www.facebook.com/share/v/next/",
  "https://www.facebook.com/share/v/next/": "https://www.facebook.com/watch/?v=ok",
  "https://fb.watch/loop/": "https://fb.watch/loop/",
  "https://fb.watch/login/": "https://www.facebook.com/login/?next=x",
};
const fetched: string[] = [];
const fetcher = (async (input: URL, init: RequestInit) => {
  assert.equal(init.redirect, "manual");
  fetched.push(input.href);
  return new Response(null, { status: 302, headers: { location: redirects[input.href]! } });
}) as unknown as typeof fetch;
const make = (name: string, extra = {}) => createLinkDownloadRoutes(async headers => users[headers.get("cookie") ?? ""] ?? null, {
  dir: path.join(sandbox, name), searchPath: bin + path.delimiter + process.env.PATH, fetcher, ...extra,
});
type App = ReturnType<typeof make>;
let app: App;

before(() => {
  mkdirSync(bin);
  for (const [name, source] of [["yt-dlp", YT_DLP], ["ffprobe", FFPROBE]]) {
    writeFileSync(path.join(bin, name), source);
    chmodSync(path.join(bin, name), 0o755);
  }
  mkdirSync(path.join(sandbox, "main", "leftover"), { recursive: true });
  app = make("main");
});
after(() => rmSync(sandbox, { recursive: true, force: true }));

const call = (user: string, route: string, body?: object, target = app) => target.request("http://localhost" + route, body
  ? { method: "POST", body: JSON.stringify(body), headers: { cookie: user, "Content-Type": "application/json" } }
  : { headers: { cookie: user } });
const watch = (id: string) => "https://www.youtube.com/watch?v=" + id;
const callCount = () => (existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n").length : 0);
const lastCall = () => JSON.parse(readFileSync(calls, "utf8").trim().split("\n").at(-1)!) as { args: string[]; secret: string | null };
async function start(id: string, quality: unknown = "best", target = app, user = "admin") {
  const response = await call(user, "/jobs", { url: watch(id), quality }, target);
  assert.equal(response.status, 202);
  return (await response.json() as { id: string }).id;
}
async function until(id: string, done: (job: any) => boolean, target = app) {
  for (let n = 0; n < 200; n++) {
    const job = await (await call("admin", "/jobs/" + id, undefined, target)).json();
    if (done(job)) return job;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw Error("job did not reach the expected state");
}
const finished = (job: any) => ["done", "error", "cancelled"].includes(job.status);
const alive = (pid: number) => {
  try { return !/^\d+ \(.*\) Z/.test(readFileSync(`/proc/${pid}/stat`, "utf8")); } catch { return false; }
};

test("every route needs an admin, not just a signed in user", async () => {
  const routes: [string, object?][] = [["/info", { url: watch("a") }], ["/jobs", { url: watch("a"), quality: "best" }],
    ["/jobs/x"], ["/jobs/x/cancel", {}], ["/jobs/x/file"]];
  for (const [route, body] of routes) {
    assert.equal((await call("", route, body)).status, 401, route);
    assert.equal((await call("customer", route, body)).status, 403, route);
  }
  assert.equal(callCount(), 0);
});

test("a form post from another site is refused", async () => {
  const response = await app.request("http://localhost/info", { method: "POST", body: "{}", headers: { cookie: "admin", "Content-Type": "text/plain" } });
  assert.equal(response.status, 415);
});

test("links outside the allowlist never reach yt-dlp", async () => {
  const before = callCount();
  for (const url of ["https://example.com/v.mp4", "https://youtube.com.evil.com/watch?v=a", "https://evilyoutube.com/", "https://doodstream.com/e/x",
    "http://127.0.0.1:5432/", "http://10.0.0.5/", "http://[::1]/", "http://2130706433/", "http://porto-redis:6379/", "http://localhost:4002/",
    "https://youtube.com@127.0.0.1/", "https://www.youtube.com:6379/", "https://user:pass@www.youtube.com/", "https://l.facebook.com/l.php?u=x",
    "file:///etc/passwd", "--exec=id", "constructor"]) {
    for (const [route, body] of [["/info", { url }], ["/jobs", { url, quality: "best" }]] as const) {
      const response = await call("admin2", route, body);
      assert.equal(response.status, 400, url);
    }
  }
  assert.equal(callCount(), before);
});

test("facebook short links are followed by hand and checked at every step", async () => {
  const ask = (name: string) => call("admin", "/info", { url: `https://fb.watch/${name}/` });
  const before = callCount();
  for (const name of ["evil", "other"]) {
    const response = await ask(name);
    assert.equal(response.status, 400);
    assert.equal((await response.json() as any).code, "UNSUPPORTED");
  }
  assert.equal((await (await ask("login")).json() as any).code, "LOGIN_REQUIRED");
  fetched.length = 0;
  assert.equal((await (await ask("loop")).json() as any).code, "FAILED");
  assert.equal(fetched.length, 3);
  assert.equal(callCount(), before);
  assert.equal((await ask("ok")).status, 200);
  assert.equal(lastCall().args.at(-1), "https://www.facebook.com/watch/?v=ok");
});

test("info uses the short side and explains each refusal", async () => {
  process.env.DATABASE_URL = "postgres://secret";
  const info = await (await call("admin", "/info", { url: watch("a") })).json() as any;
  assert.deepEqual(info.resolutions, [1080, 720]);
  assert.equal(info.platform, "YouTube");
  const { args, secret } = lastCall();
  assert.equal(secret, null);
  assert.deepEqual(args.slice(-2), ["--", watch("a")]);
  for (const flag of ["--ignore-config", "--no-playlist", "--use-extractors"]) assert.ok(args.includes(flag));
  assert.ok(!args.join(" ").includes("generic"));
  const code = async (id: string) => (await (await call("admin", "/info", { url: watch(id) })).json() as any).code;
  assert.equal(await code("list"), "PLAYLIST");
  assert.equal(await code("live"), "LIVE");
  assert.equal(await code("private"), "LOGIN_REQUIRED");
  assert.equal(await code("refused"), "BLOCKED");
  assert.equal(await code("broken"), "FAILED");
  assert.deepEqual((await (await call("admin", "/info", { url: watch("nosize") })).json() as any).resolutions, []);
});

test("a finished job reports the real resolution and streams only to its owner", async () => {
  const title = "Kucing \"lucu\" (1)/é 猫";
  const id = await start(encodeURIComponent(title), 1080);
  const job = await until(id, finished);
  assert.equal(job.status, "done", job.error);
  assert.equal(job.result.resolution, 720);
  assert.equal(job.quality, 1080);
  for (const route of ["", "/file"]) assert.equal((await call("admin2", `/jobs/${id}${route}`)).status, 404);
  assert.equal((await call("admin2", `/jobs/${id}/cancel`, {})).status, 404);
  const file = await call("admin", `/jobs/${id}/file`);
  assert.equal(await file.text(), "hasil");
  assert.equal(file.headers.get("Content-Length"), "5");
  const encoded = file.headers.get("Content-Disposition")!.split("filename*=UTF-8''")[1]!;
  assert.equal(decodeURIComponent(encoded), "Kucing -lucu- (1)-é 猫.mp4");
  assert.match(encoded, /^[\w.%!~-]+$/);
});

test("mp3 is encoded at 192 kbps", async () => {
  const job = await until(await start("lagu", "audio"), finished);
  assert.equal(job.result.fileName, "lagu.mp3");
  const { args } = lastCall();
  assert.equal(args[args.indexOf("--audio-quality") + 1], "192K");
});

test("a clean exit without a file is an error, and failed jobs leave nothing on disk", async () => {
  const empty = await start("empty"), aborted = await start("aborted");
  assert.equal((await until(empty, finished)).errorCode, "FAILED");
  assert.equal((await until(aborted, finished)).errorCode, "TOO_LARGE");
  assert.equal((await call("admin", `/jobs/${empty}/file`)).status, 409);
  const left = readdirSync(path.join(sandbox, "main"));
  assert.ok(!left.includes("leftover"));
  assert.ok(!left.includes(empty) && !left.includes(aborted));
});

test("only two jobs run at once, and cancel stops the process and its children", async () => {
  const own = make("cancel");
  const [first, second, third] = [await start("slow", "best", own), await start("slow", "best", own), await start("a", "best", own)];
  await until(first, job => job.status === "downloading" && job.progress, own);
  await until(second, job => job.status === "downloading" && job.progress, own);
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.equal((await (await call("admin", "/jobs/" + third, undefined, own)).json() as any).status, "queued");
  const started = readFileSync(pids, "utf8").trim().split("\n").map(Number);
  assert.equal(started.length, 4);
  assert.ok(started.every(alive));
  await call("admin", `/jobs/${first}/cancel`, {}, own);
  assert.equal((await until(first, finished, own)).status, "cancelled");
  assert.equal((await until(third, finished, own)).status, "done");
  await call("admin", `/jobs/${second}/cancel`, {}, own);
  await until(second, finished, own);
  assert.ok(!started.some(alive));
  assert.deepEqual(readdirSync(path.join(sandbox, "cancel")), [third]);
});

test("size is watched on disk and the whole job has a deadline", async () => {
  const small = make("small", { maxFileBytes: 1000 });
  assert.equal((await until(await start("huge", "best", small), finished, small)).errorCode, "TOO_LARGE");
  assert.equal((await until(await start("announced", "best", small), finished, small)).errorCode, "TOO_LARGE");
  const short = make("short", { jobTimeoutMs: 1500 });
  assert.equal((await until(await start("slow", "best", short), finished, short)).errorCode, "TIMEOUT");
});

test("requests are rate limited per user", async () => {
  const own = make("limit");
  const ask = (user: string) => call(user, "/info", { url: "https://example.com/" }, own);
  for (let n = 0; n < 30; n++) assert.equal((await ask("admin")).status, 400);
  assert.equal((await ask("admin")).status, 429);
  assert.equal((await ask("admin2")).status, 400);
});
