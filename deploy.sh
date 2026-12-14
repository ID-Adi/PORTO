#!/usr/bin/env bash
# Deploy PORTO dari main terbaru di origin — aman terhadap database.
#
# Yang dilakukan script ini:
#   1. Preflight: pastikan docker, compose, dan .env tersedia.
#   2. Backup database (pg_dump) SEBELUM menyentuh backend -> ./backups/.
#   3. Tarik kode terbaru dari origin/main (dengan proteksi working tree kotor).
#   4. Pastikan Postgres hidup & sehat lebih dulu.
#   5. Rebuild + restart backend (migrasi drizzle jalan otomatis via entrypoint).
#      Lewati dengan --skip-backend.
#   6. Rebuild + restart frontend (porto-frontend, dilayani via cloudflared-pawa
#      tunnel -> localhost:3001). Lewati dengan --skip-frontend.
#   7. Verifikasi kedua service sehat; kalau gagal, tampilkan log + cara rollback.
#
# Database container (porto-postgres) & volume postgres_data TIDAK PERNAH disentuh
# script ini — tidak ada `down`, tidak ada `-v`. Data aman lintas deploy.
#
# Usage:
#   ./deploy.sh                 # deploy normal (abort kalau working tree kotor)
#   ./deploy.sh --force         # paksa lanjut walau ada perubahan lokal (akan di-reset)
#   ./deploy.sh --force --yes   # force non-interaktif (untuk automation)
#   ./deploy.sh --no-backup     # skip backup DB (TIDAK disarankan)
#   ./deploy.sh --skip-pull     # deploy ulang dari kode yang sudah ada (tanpa git fetch/reset)
#   ./deploy.sh --skip-frontend # hanya redeploy backend, jangan sentuh frontend
#   ./deploy.sh --skip-backend  # hanya redeploy frontend, jangan sentuh backend
#   ./deploy.sh --preview       # contoh tampilan terminal (animasi jalan), tanpa deploy
#   ./deploy.sh --no-color      # output tanpa ANSI/animasi (juga mendukung NO_COLOR)
#   ./deploy.sh --verbose       # stream output mentah tiap perintah (tanpa spinner)
#
# Tampilan terminal:
#   Di TTY, perintah panjang (build, health check) tampil sebagai satu baris
#   spinner + durasi; output mentahnya ditangkap ke file log dan hanya dicetak
#   bila gagal. Tiap baris log berprefix jam dinding + durasi: [HH:MM:SS +mm:ss].
#   Non-TTY (tee/cron/CI), TERM=dumb, atau --verbose → output polos di-stream
#   apa adanya. Env DEPLOY_VERBOSE=1 setara --verbose; SPIN_LOG_TAIL (default 60)
#   = jumlah baris terakhir output yang dicetak saat perintah gagal.

set -euo pipefail

cd "$(dirname "$0")"

# ──────────────────────────────────────────────────────────────────────────
# Konfigurasi
# ──────────────────────────────────────────────────────────────────────────
PG_SERVICE="postgres"            # nama service postgres di docker-compose.yml
REDIS_SERVICE="redis"            # nama service redis di docker-compose.yml
BACKEND_SERVICE="backend"        # nama service backend
FRONTEND_SERVICE="frontend"      # nama service frontend
PG_CONTAINER="porto-postgres"    # container_name postgres
REDIS_CONTAINER="porto-redis"    # container_name redis
BACKEND_CONTAINER="porto-backend"
FRONTEND_CONTAINER="porto-frontend"
BACKUP_DIR="./backups"
BACKUP_RETENTION=10              # jumlah backup terakhir yang disimpan
HEALTH_RETRIES=30                # percobaan health check (x interval)
HEALTH_INTERVAL=3                # detik antar percobaan
SPIN_LOG_TAIL="${SPIN_LOG_TAIL:-60}"

FORCE=0
DO_BACKUP=1
DO_PULL=1
DO_BACKEND=1
DO_FRONTEND=1
ASSUME_YES=0
PREVIEW=0
PLAIN_OUTPUT=0
VERBOSE="${DEPLOY_VERBOSE:-0}"

for arg in "$@"; do
  case "$arg" in
    --force)         FORCE=1 ;;
    --yes)           ASSUME_YES=1 ;;
    --no-backup)     DO_BACKUP=0 ;;
    --skip-pull)     DO_PULL=0 ;;
    --skip-backend)  DO_BACKEND=0 ;;
    --skip-frontend) DO_FRONTEND=0 ;;
    --preview)       PREVIEW=1 ;;
    --no-color)      PLAIN_OUTPUT=1 ;;
    --verbose)       VERBOSE=1 ;;
    -h|--help)
      sed -n '2,/^$/s/^# \{0,1\}//p' "$0"
      exit 0
      ;;
    *)
      echo "✗ Argumen tidak dikenal: $arg (pakai --help)" >&2
      exit 2
      ;;
  esac
done

if [ "$DO_BACKEND" -eq 0 ] && [ "$DO_FRONTEND" -eq 0 ]; then
  echo "✗ Tidak ada service untuk dideploy: --skip-backend dan --skip-frontend dipakai bersamaan." >&2
  exit 2
fi

# ──────────────────────────────────────────────────────────────────────────
# Presentasi terminal
# ──────────────────────────────────────────────────────────────────────────
# Warna hanya di TTY interaktif; --no-color, env NO_COLOR (no-color.org), atau
# TERM=dumb → polos. Animasi (spinner/progress/countdown) butuh warna + bukan
# --verbose, karena output mentah yang di-stream akan menabrak baris spinner.
if [ -t 1 ] && [ "${TERM:-dumb}" != "dumb" ] && [ -z "${NO_COLOR:-}" ] && [ "$PLAIN_OUTPUT" -eq 0 ]; then
  USE_COLOR=1
else
  USE_COLOR=0
fi
if [ "$USE_COLOR" -eq 1 ] && [ "$VERBOSE" -eq 0 ]; then ANIMATE=1; else ANIMATE=0; fi

if [ "$USE_COLOR" -eq 1 ]; then
  C_RST=$'\033[0m';   C_BOLD=$'\033[1m';    C_DIM=$'\033[2m'
  C_OK=$'\033[32m';   C_WARN=$'\033[33m';   C_ERR=$'\033[31m'
  C_ACC=$'\033[38;5;141m'                    # violet — aksen utama PORTO
  C_ACC2=$'\033[38;5;51m'                    # cyan   — aksen sekunder (gradasi)
  C_RULE=$'\033[38;5;240m'
  # Gradasi violet → cyan untuk wordmark banner (satu warna per baris).
  C_GRAD=($'\033[38;5;141m' $'\033[38;5;135m' $'\033[38;5;99m' $'\033[38;5;75m' $'\033[38;5;81m' $'\033[38;5;51m')
else
  C_RST=''; C_BOLD=''; C_DIM=''
  C_OK=''; C_WARN=''; C_ERR=''
  C_ACC=''; C_ACC2=''; C_RULE=''
  C_GRAD=('' '' '' '' '' '')
fi

# Glyph Unicode hanya bila locale UTF-8; konsol minimal (LANG=C) turun ke ASCII.
case "${LC_ALL:-${LC_CTYPE:-${LANG:-}}}" in
  *UTF-8*|*utf-8*|*UTF8*|*utf8*)
    UTF8=1
    G_STEP='▸'; G_OK='✓'; G_WARN='⚠'; G_ERR='✗'; G_SEC='◆'; G_SUB='·'; G_BAR='─'
    G_FILL='█'; G_EMPTY='░'; G_ARROW='→'
    SPIN_FRAMES=('⠋' '⠙' '⠹' '⠸' '⠼' '⠴' '⠦' '⠧' '⠇' '⠏')
    ;;
  *)
    UTF8=0
    G_STEP='>'; G_OK='+'; G_WARN='!'; G_ERR='x'; G_SEC='*'; G_SUB='-'; G_BAR='-'
    G_FILL='#'; G_EMPTY='.'; G_ARROW='->'
    SPIN_FRAMES=('|' '/' '-' '\')
    ;;
esac

# Lebar garis mengikuti terminal, dijepit 40–100 kolom.
_term_cols() {
  local cols=""
  if command -v tput >/dev/null 2>&1; then cols="$(tput cols 2>/dev/null || true)"; fi
  [[ "$cols" =~ ^[0-9]+$ ]] || cols="${COLUMNS:-80}"
  [[ "$cols" =~ ^[0-9]+$ ]] || cols=80
  cols=$((10#$cols))
  (( cols > 100 )) && cols=100
  (( cols < 40 ))  && cols=40
  printf '%s' "$cols"
}
RULE_WIDTH="$(_term_cols)"
RULE="$(printf -- "${G_BAR}%.0s" $(seq 1 "$RULE_WIDTH"))"

STEP_TOTAL=7
SECTION_TITLE_WIDTH=22            # judul terpanjang: "VERIFIKASI & LOG" + margin
UI_STARTED=$SECONDS
UI_PHASE=""
UI_FINISHED=0

# Jam dinding: printf %T (bash ≥4.2) tanpa fork; bash 3.2 jatuh ke date.
if printf '%(%H)T' -1 >/dev/null 2>&1; then
  now() { printf '%(%H:%M:%S)T' -1; }
else
  now() { date '+%H:%M:%S'; }
fi
fmt_mmss() { printf '%02d:%02d' $(( $1 / 60 )) $(( $1 % 60 )); }
elapsed()  { fmt_mmss "$SECONDS"; }
# Prefix tiap baris: jam dinding (kapan) + durasi sejak mulai (berapa lama).
stamp()    { printf '%s[%s +%s]%s' "$C_DIM" "$(now)" "$(elapsed)" "$C_RST"; }

_line() {
  local glyph="$1" color="$2"; shift 2
  printf '%s %s%s%s %s\n' "$(stamp)" "$color" "$glyph" "$C_RST" "$*"
}
step() { _line "$G_STEP" "$C_DIM"  "$*"; }
ok()   { _line "$G_OK"   "$C_OK"   "$*"; }
warn() { _line "$G_WARN" "$C_WARN" "$*" >&2; }
skip() { _line "$G_SUB"  "$C_DIM"  "${C_DIM}$*${C_RST}"; }
die()  { spin_kill; _line "$G_ERR" "$C_ERR" "${C_ERR}$*${C_RST}" >&2; exit 1; }
# Detail turunan; indentasi 18 kolom = lebar prefix waktu, rata dengan glyph.
sub()  { printf '%18s%s%s %s%s\n' '' "$C_DIM" "$G_SUB" "$*" "$C_RST"; }
subsection() { printf '\n %s%s %s%s\n' "$C_DIM" "$G_SUB" "$*" "$C_RST"; }
kv()   { printf '   %s%-12s%s %s\n' "$C_DIM" "$1" "$C_RST" "$2"; }

# Pad kanan ke lebar tetap; ${#s} menghitung karakter (bukan byte) di UTF-8.
pad_right() {
  local s="$1" w="$2" n
  n=$(( w - ${#s} ))
  if (( n > 0 )); then printf '%s%*s' "$s" "$n" ''; else printf '%s' "$s"; fi
}

# Bar progres: 2 blok per langkah, terisi violet, sisa redup.
progress_bar() {
  local width=$(( STEP_TOTAL * 2 )) filled=$(( $1 * 2 )) fill="" rest="" i
  for (( i = 0; i < filled; i++ )); do fill+="$G_FILL"; done
  for (( i = filled; i < width; i++ )); do rest+="$G_EMPTY"; done
  printf '%s%s%s%s%s' "$C_ACC" "$fill" "$C_RULE" "$rest" "$C_RST"
}

# Header langkah: garis + nomor + judul (kolom tetap → grid) + bar + jam + durasi.
section() {
  local num="$1" title="$2"
  UI_PHASE="$title"
  printf '\n%s%s%s\n' "$C_RULE" "$RULE" "$C_RST"
  printf ' %s%s %02d%s %s%s%s %s  %s%s/%s %s %s %s +%s%s\n' \
    "$C_ACC" "$G_SEC" "$num" "$C_RST" \
    "$C_BOLD" "$(pad_right "$title" "$SECTION_TITLE_WIDTH")" "$C_RST" \
    "$(progress_bar "$num")" \
    "$C_DIM" "$num" "$STEP_TOTAL" "$G_SUB" "$(now)" "$G_SUB" "$(elapsed)" "$C_RST"
  printf '%s%s%s\n' "$C_RULE" "$RULE" "$C_RST"
}

# Chip status untuk ringkasan akhir.
chip_ok()   { printf '%s%s HEALTHY%s'      "$C_OK"   "$G_OK"   "$C_RST"; }
chip_bad()  { printf '%s%s BELUM SEHAT%s'  "$C_WARN" "$G_WARN" "$C_RST"; }
chip_skip() { printf '%s%s SKIP%s'         "$C_DIM"  "$G_SUB"  "$C_RST"; }

# ── Spinner ──────────────────────────────────────────────────────────────
SPIN_PID=""
SPIN_LABEL=""
SPIN_T0=0

spin_start() {
  SPIN_LABEL="$1"; SPIN_T0=$SECONDS
  if [ "$ANIMATE" -ne 1 ]; then step "$SPIN_LABEL"; return 0; fi
  local base=$SECONDS
  (
    # Tanpa trap TERM: bash 5.x bisa salah parse string trap bila sinyal tiba
    # saat subshell di dalam $(now). Pembersihan baris + kursor oleh spin_kill.
    t0=$SECONDS; i=0; n=${#SPIN_FRAMES[@]}
    printf '\033[?25l'
    while :; do
      run=$(( SECONDS - t0 ))
      printf '\r\033[2K%s[%s +%s]%s %s%s%s %s %s(%ss)%s' \
        "$C_DIM" "$(now)" "$(fmt_mmss $(( base + run )))" "$C_RST" \
        "$C_ACC2" "${SPIN_FRAMES[i]}" "$C_RST" \
        "$SPIN_LABEL" "$C_DIM" "$run" "$C_RST"
      i=$(( (i + 1) % n ))
      sleep 0.08
    done
  ) &
  SPIN_PID=$!
}

# Hentikan spinner tanpa mencetak status (dipakai die & trap).
spin_kill() {
  if [ -n "${SPIN_PID:-}" ]; then
    kill "$SPIN_PID" 2>/dev/null || true
    wait "$SPIN_PID" 2>/dev/null || true
    SPIN_PID=""
    printf '\r\033[2K\033[?25h'
  fi
}

spin_stop() {
  local status="$1"; shift
  local took=$(( SECONDS - SPIN_T0 )) msg="${*:-$SPIN_LABEL}"
  spin_kill
  case "$status" in
    ok)   ok   "$msg ${C_DIM}(${took}s)${C_RST}" ;;
    warn) warn "$msg ${C_DIM}(${took}s)${C_RST}" ;;
    *)    _line "$G_ERR" "$C_ERR" "$msg ${C_DIM}(${took}s)${C_RST}" >&2 ;;
  esac
}

# run_spin <label> <tail_ok> <cmd…>
#   tail_ok = baris terakhir output yang tetap ditampilkan (redup) saat sukses.
#   Return code = return code perintah, agar pemanggil bisa die()/warn sendiri.
run_spin() {
  local label="$1" tail_ok="$2"; shift 2
  local rc=0 t0=$SECONDS

  if [ "$ANIMATE" -ne 1 ]; then
    step "$label"
    "$@" || rc=$?
    if [ "$rc" -eq 0 ]; then
      ok "$label ${C_DIM}($(( SECONDS - t0 ))s)${C_RST}"
    else
      _line "$G_ERR" "$C_ERR" "$label ${C_ERR}gagal (exit $rc)${C_RST} ${C_DIM}($(( SECONDS - t0 ))s)${C_RST}" >&2
    fi
    return "$rc"
  fi

  local log=""
  log="$(mktemp "${TMPDIR:-/tmp}/porto-deploy.XXXXXX" 2>/dev/null)" || log=""
  spin_start "$label"
  if [ -n "$log" ]; then "$@" >"$log" 2>&1 || rc=$?; else "$@" || rc=$?; fi

  local l
  if [ "$rc" -eq 0 ]; then
    spin_stop ok "$label"
    if [ -n "$log" ] && [ "$tail_ok" -gt 0 ] && [ -s "$log" ]; then
      while IFS= read -r l; do sub "$l"; done < <(tail -n "$tail_ok" "$log")
    fi
    [ -n "$log" ] && rm -f "$log"
  else
    spin_stop err "$label ${C_ERR}gagal (exit $rc)${C_RST}"
    # Log dibiarkan di disk agar bisa dibaca utuh setelah deploy berhenti.
    if [ -n "$log" ] && [ -s "$log" ]; then
      subsection "Output ${label} (${SPIN_LOG_TAIL} baris terakhir ${G_SUB} log lengkap: ${log})" >&2
      while IFS= read -r l; do printf '   %s\n' "$l"; done < <(tail -n "$SPIN_LOG_TAIL" "$log") >&2
    fi
  fi
  return "$rc"
}

# Wordmark blok (figlet "ANSI Shadow") bergradasi violet→cyan; ASCII fallback
# untuk locale non-UTF-8.
banner_wordmark() {
  if [ "$UTF8" -eq 1 ]; then
    local lines=(
      '██████╗  ██████╗ ██████╗ ████████╗ ██████╗ '
      '██╔══██╗██╔═══██╗██╔══██╗╚══██╔══╝██╔═══██╗'
      '██████╔╝██║   ██║██████╔╝   ██║   ██║   ██║'
      '██╔═══╝ ██║   ██║██╔══██╗   ██║   ██║   ██║'
      '██║     ╚██████╔╝██║  ██║   ██║   ╚██████╔╝'
      '╚═╝      ╚═════╝ ╚═╝  ╚═╝   ╚═╝    ╚═════╝ '
    )
    local i
    for i in "${!lines[@]}"; do
      printf '  %s%s%s\n' "${C_GRAD[i]}" "${lines[i]}" "$C_RST"
    done
  else
    printf '  %s%sP O R T O%s\n' "$C_BOLD" "$C_ACC" "$C_RST"
  fi
}

ui_header() {
  local services='backend + frontend' source='origin/main' backup='aktif' mode='STANDARD' view
  [ "$DO_BACKEND" -eq 0 ] && services='frontend'
  [ "$DO_FRONTEND" -eq 0 ] && services='backend'
  [ "$DO_PULL" -eq 0 ] && source='checkout lokal'
  [ "$DO_BACKUP" -eq 0 ] && backup='dilewati (--no-backup)'
  [ "$DO_BACKEND" -eq 0 ] && backup='dilewati (frontend saja)'
  [ "$FORCE" -eq 1 ] && mode='FORCE'
  [ "$PREVIEW" -eq 1 ] && mode='PREVIEW / simulasi tampilan'
  if [ "$ANIMATE" -eq 1 ]; then view="animasi (TTY) ${C_DIM}${G_SUB} --verbose untuk output mentah${C_RST}"
  elif [ "$VERBOSE" -eq 1 ]; then view="verbose ${C_DIM}${G_SUB} output mentah di-stream${C_RST}"
  else view="polos ${C_DIM}${G_SUB} non-TTY / --no-color${C_RST}"; fi

  echo
  banner_wordmark
  printf '  %s%s deploy%s %s%s pawa.my.id %s backend + frontend via cloudflared%s\n' \
    "$C_BOLD" "$C_ACC2" "$C_RST" "$C_DIM" "$G_SUB" "$G_SUB" "$C_RST"
  printf '%s%s%s\n' "$C_ACC" "$RULE" "$C_RST"
  kv 'Mode'      "$mode"
  kv 'Source'    "$source"
  kv 'Services'  "$services"
  kv 'Backup DB' "$backup"
  kv 'Commit'    "$(git rev-parse --short HEAD 2>/dev/null || echo '-')"
  kv 'Host'      "$(hostname 2>/dev/null || echo '-')"
  kv 'Waktu'     "$(date '+%Y-%m-%d %H:%M:%S %Z')"
  kv 'Tampilan'  "$view"
  printf '%s%s%s\n' "$C_ACC" "$RULE" "$C_RST"
}

# Ringkasan akhir: chip status per service + URL live.
ui_summary() {
  local title="$1" commit="$2" be="$3" fe="$4" backup="$5" color="$6"
  printf '\n%s%s%s\n' "$C_RULE" "$RULE" "$C_RST"
  printf ' %s%s%s %s%s%s  %s  %s%s %s +%s%s\n' \
    "$color" "$G_SEC" "$C_RST" "$C_BOLD" "$title" "$C_RST" \
    "$(progress_bar "$STEP_TOTAL")" \
    "$C_DIM" "$(now)" "$G_SUB" "$(elapsed)" "$C_RST"
  printf '%s%s%s\n' "$C_RULE" "$RULE" "$C_RST"
  kv 'Commit'   "$commit"
  kv 'Backend'  "$be"
  kv 'Frontend' "$fe"
  kv 'Backup'   "$backup"
  [ "$DO_FRONTEND" -eq 1 ] && kv 'Live'  "${C_ACC2}${NEXT_PUBLIC_SITE_URL:-https://pawa.my.id}${C_RST}"
  [ "$DO_BACKEND" -eq 1 ]  && kv 'API'   "${C_ACC2}${NEXT_PUBLIC_BACKEND_URL:-https://api.pawa.my.id}${C_RST}"
  kv 'Selesai'  "$(date '+%Y-%m-%d %H:%M:%S %Z')"
  kv 'Durasi'   "$(fmt_mmss "$((SECONDS - UI_STARTED))")"
  printf '%s%s%s\n\n' "$C_RULE" "$RULE" "$C_RST"
  UI_FINISHED=1
}

ui_on_exit() {
  local code="$1"
  spin_kill
  [ "$ANIMATE" -eq 1 ] && printf '\033[?25h'
  if [ "$code" -ne 0 ] && [ "$UI_FINISHED" -eq 0 ]; then
    printf '\n %s%s DEPLOY TERHENTI%s\n' "$C_ERR" "$G_ERR" "$C_RST" >&2
    kv 'Tahap'     "${UI_PHASE:-inisialisasi}" >&2
    kv 'Exit code' "$code" >&2
    kv 'Durasi'    "$(fmt_mmss "$((SECONDS - UI_STARTED))")" >&2
    echo >&2
  fi
}
trap 'ui_on_exit "$?"' EXIT
trap 'spin_kill; printf "\n"; _line "$G_ERR" "$C_ERR" "${C_ERR}Deploy dibatalkan (Ctrl+C).${C_RST}" >&2; exit 130' INT

# Ringkasan ala `git pull`: commit baru + file berubah dengan +/-.
show_pull_summary() {
  local from="$1" to="$2" color="never" count l
  [ "$USE_COLOR" -eq 1 ] && color="always"
  count="$(git rev-list --count "${from}..${to}" 2>/dev/null || echo 0)"
  subsection "Commit baru (${count})"
  git --no-pager log --oneline --no-decorate --color="$color" -n 15 "${from}..${to}" \
    | while IFS= read -r l; do printf '   %s\n' "$l"; done
  if (( count > 15 )); then
    printf '   %s%s %s commit lagi%s\n' "$C_DIM" "$G_SUB" "$(( count - 15 ))" "$C_RST"
  fi
  subsection "File berubah"
  git --no-pager diff --stat="$(( RULE_WIDTH - 4 )),$(( RULE_WIDTH - 30 ))" --stat-count=40 --color="$color" \
      "${from}" "${to}" \
    | while IFS= read -r l; do printf '   %s\n' "$l"; done
}

ui_header
if [ "$PREVIEW" -eq 1 ]; then
  # Jalur ini berakhir sebelum membaca env, Docker, Git, atau database.
  # sleep singkat agar spinner/progress terlihat bergerak seperti deploy asli.
  section 1 'PREFLIGHT'
  run_spin 'Memeriksa docker, compose, .env [contoh]' 0 sleep 0.6
  ok 'Preflight lolos. [contoh]'
  section 2 'BACKUP DATABASE'
  if [ "$DO_BACKEND" -eq 1 ] && [ "$DO_BACKUP" -eq 1 ]; then
    run_spin "Backup database (pg_dump) ${G_ARROW} porto_db_contoh.sql.gz [contoh]" 0 sleep 1
    ok 'Backup tersimpan: backups/porto_db_contoh.sql.gz (2.4M) [contoh]'
  else
    skip 'Backup tidak dipilih.'
  fi
  section 3 'SINKRONISASI KODE'
  if [ "$DO_PULL" -eq 1 ]; then
    run_spin 'Menarik main terbaru dari origin [contoh]' 0 sleep 0.8
    ok "Update: 1a2b3c4d ${G_ARROW} abc12345 [contoh]"
    subsection 'Commit baru (2)'
    printf '   %s\n' 'abc12345 feat(frontend): hero motion [contoh]' '9f8e7d6c fix(backend): rate limit [contoh]'
    subsection 'File berubah'
    printf '   %s\n' 'frontend/app/page.tsx      |  24 ++++++++----' 'backend/src/index.ts       |   6 +-' '2 files changed, 22 insertions(+), 8 deletions(-)'
  else
    skip 'Menggunakan checkout lokal.'
  fi
  section 4 'DATABASE & CACHE'
  if [ "$DO_BACKEND" -eq 1 ]; then
    run_spin 'Menunggu Postgres siap (pg_isready) [contoh]' 0 sleep 0.7
    run_spin 'Menunggu Redis siap (PING) [contoh]' 0 sleep 0.4
    ok 'Database sudah up-to-date — tidak ada migrasi pending. [contoh]'
  else
    skip 'Backend tidak dipilih.'
  fi
  section 5 'BACKEND'
  if [ "$DO_BACKEND" -eq 1 ]; then
    run_spin 'Build image backend [contoh]' 0 sleep 1.2
    run_spin 'Menunggu backend sehat (healthcheck) [contoh]' 0 sleep 0.8
  else
    skip 'Backend tidak dipilih.'
  fi
  section 6 'FRONTEND'
  if [ "$DO_FRONTEND" -eq 1 ]; then
    run_spin 'Build image frontend [contoh]' 0 sleep 1.2
    run_spin 'Menunggu frontend sehat (healthcheck) [contoh]' 0 sleep 0.8
  else
    skip 'Frontend tidak dipilih.'
  fi
  section 7 'VERIFIKASI & LOG'; step 'Log build dan service tetap ditampilkan saat deploy.'
  preview_backend="$(chip_skip)"; preview_frontend="$(chip_skip)"; preview_backup='dilewati'
  [ "$DO_BACKEND" -eq 1 ] && preview_backend="$(chip_ok) ${C_DIM}[contoh]${C_RST}"
  [ "$DO_FRONTEND" -eq 1 ] && preview_frontend="$(chip_ok) ${C_DIM}[contoh]${C_RST}"
  if [ "$DO_BACKEND" -eq 1 ] && [ "$DO_BACKUP" -eq 1 ]; then preview_backup='backups/porto_db_contoh.sql.gz'; fi
  ui_summary 'PREVIEW SELESAI' 'abc12345 [contoh]' "$preview_backend" "$preview_frontend" "$preview_backup" "$C_OK"
  exit 0
fi
require_env() {
  local name="$1"
  local hint="${2:-}"
  local value="${!name:-}"
  if [ -z "$value" ]; then
    if [ -n "$hint" ]; then
      die "Env ${name} wajib diisi di .env root. ${hint}"
    fi
    die "Env ${name} wajib diisi di .env root."
  fi
}

require_http_url_env() {
  local name="$1"
  local value="${!name:-}"
  require_env "$name"
  case "$value" in
    http://*|https://*) ;;
    *) die "Env ${name} harus berupa URL http(s), sekarang: ${value}" ;;
  esac
}

validate_deploy_env() {
  step "Validasi env deploy..."

  require_env POSTGRES_PASSWORD "Dibutuhkan oleh service postgres dan backup pg_dump."

  if [ "$DO_BACKEND" -eq 1 ]; then
    require_env BACKEND_DATABASE_URL "Contoh: postgresql://porto:PASS@porto-postgres:5432/porto_db"
  fi

  if [ "$DO_FRONTEND" -eq 1 ]; then
    export NEXT_PUBLIC_BACKEND_URL="${NEXT_PUBLIC_BACKEND_URL:-https://api.pawa.my.id}"
    export NEXT_PUBLIC_ADMIN_EMAIL="${NEXT_PUBLIC_ADMIN_EMAIL:-adi@pawa.my.id}"
    export NEXT_PUBLIC_SITE_URL="${NEXT_PUBLIC_SITE_URL:-https://pawa.my.id}"

    require_http_url_env NEXT_PUBLIC_BACKEND_URL
    require_http_url_env NEXT_PUBLIC_SITE_URL
    require_env NEXT_PUBLIC_ADMIN_EMAIL
    case "$NEXT_PUBLIC_ADMIN_EMAIL" in
      *@*) ;;
      *) die "Env NEXT_PUBLIC_ADMIN_EMAIL harus berupa email, sekarang: ${NEXT_PUBLIC_ADMIN_EMAIL}" ;;
    esac
  fi

  ok "Env deploy valid."
}

confirm_force_reset() {
  local prev_commit="$1"

  if [ "$FORCE" -ne 1 ] || [ "$DO_PULL" -ne 1 ]; then
    return 0
  fi

  if [ "$ASSUME_YES" -eq 1 ]; then
    warn "--force --yes dipakai: perubahan lokal akan ditimpa oleh origin/main."
    return 0
  fi

  if [ ! -t 0 ]; then
    die "--force butuh konfirmasi interaktif. Untuk automation, jalankan: ./deploy.sh --force --yes"
  fi

  echo
  warn "--force akan menjalankan git reset --hard origin/main."
  kv "Commit saat ini" "${prev_commit}"
  subsection "Perubahan lokal yang akan HILANG"
  git status --short | sed 's/^/   /'
  echo
  printf '%sKetik %sRESET%s untuk lanjut: %s' "$C_WARN" "$C_BOLD" "$C_RST$C_WARN" "$C_RST"
  local answer
  read -r answer
  [ "$answer" = "RESET" ] || die "Deploy dibatalkan."
}

print_health_details() {
  local container="$1"

  warn "Detail healthcheck ${container}:"
  # Indentasi 18 spasi = rata dengan kolom pesan di bawah prefix waktu.
  docker inspect -f '                  state={{.State.Status}} health={{if .State.Health}}{{.State.Health.Status}}{{else}}n/a{{end}} exitCode={{.State.ExitCode}} error={{.State.Error}}' "$container" 2>/dev/null || {
    warn "Container ${container} tidak ditemukan."
    return 0
  }

  if docker inspect -f '{{if .State.Health}}{{range .State.Health.Log}}{{.ExitCode}}|{{.Output}}{{end}}{{end}}' "$container" 2>/dev/null | grep -q .; then
    sub "health log terbaru:"
    docker inspect -f '{{if .State.Health}}{{range .State.Health.Log}}{{printf "                    exit=%d output=%q\n" .ExitCode .Output}}{{end}}{{end}}' "$container" 2>/dev/null || true
  else
    sub "health log: n/a"
  fi
}

# Laporkan migrasi yang belum diterapkan dengan membandingkan _journal.json
# (sumber kebenaran di repo) vs tabel drizzle.__drizzle_migrations di DB.
# Drizzle menerapkan migrasi yang `when` (folderMillis)-nya > MAX(created_at)
# yang sudah tercatat — logika yang sama kita pakai di sini.
report_pending_migrations() {
  local journal="backend/src/db/migrations/meta/_journal.json"
  [ -f "$journal" ] || { warn "Journal migrasi tidak ditemukan, lewati cek pending."; return 0; }

  # MAX(created_at) yang sudah diterapkan. Kalau schema/tabel belum ada
  # (DB fresh / deploy pertama), psql error -> anggap 0 (semua pending).
  local applied_max
  applied_max="$(docker exec "$PG_CONTAINER" psql -U "$PGUSER" -d "$PGDB" -tAc \
    "SELECT COALESCE(MAX(created_at),0) FROM drizzle.__drizzle_migrations;" 2>/dev/null | tr -d '[:space:]')"
  [ -z "$applied_max" ] && applied_max=0

  # Pasangan "<when>\t<tag>" tiap entri journal, urut sesuai file.
  local pending_count=0 pending_list=""
  while IFS=$'\t' read -r when tag; do
    [ -z "$when" ] && continue
    if [ "$when" -gt "$applied_max" ]; then
      pending_count=$((pending_count + 1))
      pending_list="${pending_list}${tag}\n"
    fi
  done < <(awk -F'[:,]' '
      /"when"/ { gsub(/[" ]/,"",$2); w=$2 }
      /"tag"/  { gsub(/[" ]/,"",$2); print w"\t"$2 }
    ' "$journal")

  if [ "$pending_count" -eq 0 ]; then
    ok "Database sudah up-to-date — tidak ada migrasi pending."
  else
    warn "${pending_count} migrasi akan diterapkan saat backend start:"
    local tag
    while IFS= read -r tag; do [ -n "$tag" ] && sub "$tag"; done < <(printf "%b" "$pending_list")
  fi
}

# Tunggu sebuah container jadi 'healthy' (atau 'running' bila tak punya
# healthcheck). Return 0 kalau sehat, 1 kalau gagal/timeout. Dipanggil lewat
# run_spin, jadi tanpa output sendiri — spinner yang menampilkan durasi tunggu.
wait_healthy() {
  local container="$1" status i
  for i in $(seq 1 "$HEALTH_RETRIES"); do
    status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$container" 2>/dev/null || echo 'missing')"
    case "$status" in
      healthy) return 0 ;;
      # 'running' tanpa healthcheck: anggap ok setelah beberapa detik stabil.
      running) if [ "$i" -ge 2 ]; then return 0; fi ;;
      exited|dead|missing) return 1 ;;
    esac
    sleep "$HEALTH_INTERVAL"
  done
  return 1
}

# Loop pg_isready / redis PING sebagai fungsi agar bisa dibungkus spinner.
wait_pg_ready() {
  local i
  for i in $(seq 1 "$HEALTH_RETRIES"); do
    docker exec "$PG_CONTAINER" pg_isready -U "$PGUSER" -d "$PGDB" >/dev/null 2>&1 && return 0
    sleep "$HEALTH_INTERVAL"
  done
  return 1
}
wait_redis_ready() {
  local i
  for i in $(seq 1 "$HEALTH_RETRIES"); do
    docker exec "$REDIS_CONTAINER" redis-cli ping >/dev/null 2>&1 && return 0
    sleep "$HEALTH_INTERVAL"
  done
  return 1
}

section 1 'PREFLIGHT'
# Pilih perintah compose yang tersedia (v2 plugin atau v1 standalone).
if docker compose version >/dev/null 2>&1; then
  DC="docker compose"
elif command -v docker-compose >/dev/null 2>&1; then
  DC="docker-compose"
else
  die "docker compose tidak ditemukan. Install Docker Compose dulu."
fi

# ──────────────────────────────────────────────────────────────────────────
# 1. Preflight
# ──────────────────────────────────────────────────────────────────────────
step "Memeriksa docker, compose, dan .env..."
command -v docker >/dev/null 2>&1 || die "docker tidak terpasang."
docker info >/dev/null 2>&1 || die "Docker daemon tidak berjalan / tidak punya akses."
[ -f docker-compose.yml ] || die "docker-compose.yml tidak ada di $(pwd)."
[ -f .env ] || die ".env (root) tidak ada. Salin dari .env.example dan isi nilainya."
if [ "$DO_BACKEND" -eq 1 ]; then
  [ -f backend/.env ] || die "backend/.env tidak ada — dibutuhkan oleh service backend."
fi
if [ "$DO_FRONTEND" -eq 1 ]; then
  [ -f frontend/.env ] || die "frontend/.env tidak ada — dibutuhkan oleh service frontend."
fi

# Muat kredensial Postgres dari .env root untuk keperluan pg_dump.
set -a
# shellcheck disable=SC1091
. ./.env
set +a
validate_deploy_env
PGUSER="${POSTGRES_USER:-porto}"
PGDB="${POSTGRES_DB:-porto_db}"
ok "Preflight lolos (compose: ${DC})."

# ──────────────────────────────────────────────────────────────────────────
# 2. Backup database (sebelum menyentuh backend)
# ──────────────────────────────────────────────────────────────────────────
section 2 'BACKUP DATABASE'
if [ "$DO_BACKEND" -eq 0 ]; then
  skip "Backup DB di-skip karena backend di-skip (--skip-backend)."
elif [ "$DO_BACKUP" -eq 1 ]; then
  if docker ps --format '{{.Names}}' | grep -qx "$PG_CONTAINER"; then
    mkdir -p "$BACKUP_DIR"
    ts="$(date +%Y%m%d_%H%M%S)"
    backup_file="${BACKUP_DIR}/${PGDB}_${ts}.sql.gz"
    # pg_dump dari dalam container, kompres di host. Gagal = abort deploy.
    # Pipeline sebagai fungsi agar bisa dibungkus spinner.
    dump_database() {
      docker exec "$PG_CONTAINER" pg_dump -U "$PGUSER" -d "$PGDB" --clean --if-exists \
        | gzip > "$backup_file"
    }
    if run_spin "Backup database (pg_dump) ${G_ARROW} $(basename "$backup_file")" 0 dump_database; then
      # Pastikan file tidak kosong.
      if [ -s "$backup_file" ]; then
        ok "Backup tersimpan: ${backup_file} ($(du -h "$backup_file" | cut -f1))"
      else
        rm -f "$backup_file"
        die "Backup kosong — abort. Periksa kredensial Postgres di .env."
      fi
    else
      rm -f "$backup_file"
      die "pg_dump gagal — abort deploy untuk melindungi data."
    fi
    # Retensi: simpan N backup terbaru saja.
    ls -1t "${BACKUP_DIR}/${PGDB}_"*.sql.gz 2>/dev/null | tail -n +$((BACKUP_RETENTION + 1)) | xargs -r rm -f
  else
    warn "Container ${PG_CONTAINER} belum jalan — lewati backup (kemungkinan deploy pertama)."
  fi
else
  warn "Backup DB di-skip (--no-backup)."
fi

# ──────────────────────────────────────────────────────────────────────────
# 3. Tarik kode terbaru
# ──────────────────────────────────────────────────────────────────────────
section 3 'SINKRONISASI KODE'
PREV_COMMIT="$(git rev-parse HEAD 2>/dev/null || echo 'unknown')"

if [ "$DO_PULL" -eq 1 ]; then
  # Proteksi: jangan reset --hard kalau ada perubahan lokal yang belum di-commit.
  if [ -n "$(git status --porcelain)" ] && [ "$FORCE" -ne 1 ]; then
    subsection "Perubahan lokal yang terdeteksi"
    git status --short | sed 's/^/   /'
    echo
    die "Working tree kotor. Commit/stash dulu, atau jalankan dengan --force untuk menimpa."
  elif [ -n "$(git status --porcelain)" ]; then
    confirm_force_reset "$PREV_COMMIT"
  fi
  run_spin "Menarik main terbaru dari origin" 0 git fetch origin main \
    || die "git fetch gagal — periksa koneksi/kredensial ke GitHub."
  run_spin "Reset ke origin/main" 0 git reset --hard origin/main \
    || die "git reset --hard origin/main gagal."
  NEW_COMMIT="$(git rev-parse HEAD)"
  if [ "$PREV_COMMIT" = "$NEW_COMMIT" ]; then
    ok "Sudah di commit terbaru (${NEW_COMMIT:0:8}) — tetap rebuild."
  else
    ok "Update: ${PREV_COMMIT:0:8} ${G_ARROW} ${NEW_COMMIT:0:8}"
    show_pull_summary "$PREV_COMMIT" "$NEW_COMMIT"
    echo
  fi
else
  skip "Skip git pull (--skip-pull) — deploy dari kode lokal saat ini."
fi

# ──────────────────────────────────────────────────────────────────────────
# 4. Pastikan Postgres hidup & sehat lebih dulu
# ──────────────────────────────────────────────────────────────────────────
section 4 'DATABASE & CACHE'
if [ "$DO_BACKEND" -eq 1 ]; then
  # shellcheck disable=SC2086
  run_spin "Memastikan container Postgres hidup" 0 $DC up -d "$PG_SERVICE" \
    || die "Gagal menyalakan Postgres."
  # Tunggu healthcheck postgres lulus supaya migrasi backend tidak kena race.
  if ! run_spin "Menunggu Postgres siap (pg_isready)" 0 wait_pg_ready; then
    print_health_details "$PG_CONTAINER"
    die "Postgres tidak siap setelah $((HEALTH_RETRIES * HEALTH_INTERVAL))s."
  fi

  # shellcheck disable=SC2086
  run_spin "Memastikan container Redis hidup" 0 $DC up -d "$REDIS_SERVICE" \
    || warn "Gagal menyalakan Redis — lanjut tanpa cache."
  if ! run_spin "Menunggu Redis siap (PING)" 0 wait_redis_ready; then
    print_health_details "$REDIS_CONTAINER"
    warn "Redis tidak siap setelah $((HEALTH_RETRIES * HEALTH_INTERVAL))s — lanjut tanpa cache (app tetap jalan)."
  fi

  # Tampilkan migrasi yang akan dijalankan (informasional) sebelum start backend.
  step "Cek migrasi pending (drizzle journal vs DB)..."
  report_pending_migrations
else
  skip "Backend di-skip (--skip-backend) — Postgres, Redis, dan migrasi tidak disentuh."
fi

# ──────────────────────────────────────────────────────────────────────────
# 5. Rebuild + restart backend (migrasi drizzle jalan otomatis di entrypoint)
# ──────────────────────────────────────────────────────────────────────────
section 5 'BACKEND'
backend_ok=1
if [ "$DO_BACKEND" -eq 1 ]; then
  # shellcheck disable=SC2086
  run_spin "Build image backend" 0 $DC build "$BACKEND_SERVICE" \
    || die "Docker compose build backend gagal. Container lama belum diganti."

  # shellcheck disable=SC2086
  run_spin "Restart backend (migrasi DB jalan via entrypoint)" 0 $DC up -d "$BACKEND_SERVICE" \
    || die "Gagal menyalakan container backend."

  # Verifikasi backend sehat — spinner menampilkan durasi tunggu.
  backend_ok=0
  if run_spin "Menunggu backend sehat (healthcheck)" 0 wait_healthy "$BACKEND_CONTAINER"; then
    backend_ok=1
  else
    print_health_details "$BACKEND_CONTAINER"
  fi
else
  skip 'Backend di-skip (--skip-backend).'
fi

# ──────────────────────────────────────────────────────────────────────────
# 6. Rebuild + restart frontend (Next.js standalone, origin tunnel localhost:3001)
# ──────────────────────────────────────────────────────────────────────────
# Build context = repo root; type-check butuh source backend (alias @porto/api).
section 6 'FRONTEND'
frontend_ok=1
if [ "$DO_FRONTEND" -eq 1 ]; then
  # shellcheck disable=SC2086
  run_spin "Build image frontend (Next.js standalone)" 0 $DC build "$FRONTEND_SERVICE" \
    || die "Docker compose build frontend gagal. Container lama belum diganti."

  # shellcheck disable=SC2086
  run_spin "Restart frontend" 0 $DC up -d "$FRONTEND_SERVICE" \
    || die "Gagal menyalakan container frontend."

  frontend_ok=0
  if run_spin "Menunggu frontend sehat (healthcheck)" 0 wait_healthy "$FRONTEND_CONTAINER"; then
    frontend_ok=1
  else
    print_health_details "$FRONTEND_CONTAINER"
  fi
else
  skip "Frontend di-skip (--skip-frontend)."
fi

# ──────────────────────────────────────────────────────────────────────────
# 7. Ringkasan + log
# ──────────────────────────────────────────────────────────────────────────
section 7 'VERIFIKASI & LOG'
# Output mentah docker diberi sub-header supaya batas antar blok tetap terbaca.
if [ "$DO_BACKEND" -eq 1 ]; then
  subsection "Log backend (30 baris terakhir)"
  $DC logs --tail=30 "$BACKEND_SERVICE" || true
fi
if [ "$DO_FRONTEND" -eq 1 ]; then
  subsection "Log frontend (30 baris terakhir)"
  $DC logs --tail=30 "$FRONTEND_SERVICE" || true
fi
subsection "Log Redis (10 baris terakhir)"
$DC logs --tail=10 "$REDIS_SERVICE" 2>/dev/null || true
subsection "Status container"
$DC ps

backend_status="$(chip_skip)"; frontend_status="$(chip_skip)"
if [ "$DO_BACKEND" -eq 1 ]; then
  if [ "$backend_ok" -eq 1 ]; then backend_status="$(chip_ok)"; else backend_status="$(chip_bad)  ${C_DIM}migrasi gagal? env salah?${C_RST}"; fi
fi
if [ "$DO_FRONTEND" -eq 1 ]; then
  if [ "$frontend_ok" -eq 1 ]; then frontend_status="$(chip_ok)"; else frontend_status="$(chip_bad)  ${C_DIM}build/env gagal?${C_RST}"; fi
fi

if [ "$backend_ok" -eq 1 ] && [ "$frontend_ok" -eq 1 ]; then
  ui_summary 'DEPLOY SELESAI' "$(git rev-parse --short HEAD)" "$backend_status" "$frontend_status" "${backup_file:-dilewati}" "$C_OK"
else
  ui_summary 'DEPLOY PERLU PERHATIAN' "${NEW_COMMIT:-$PREV_COMMIT}" "$backend_status" "$frontend_status" "${backup_file:-dilewati}" "$C_WARN"
  warn "Ada service yang belum sehat — cek log di atas untuk penyebabnya."
  rollback_services=""
  [ "$DO_BACKEND" -eq 1 ] && rollback_services="${rollback_services} ${BACKEND_SERVICE}"
  [ "$DO_FRONTEND" -eq 1 ] && rollback_services="${rollback_services} ${FRONTEND_SERVICE}"
  subsection "Perintah pemulihan manual"
  kv "Rollback kode" "git reset --hard ${PREV_COMMIT} && ${DC} up -d --build${rollback_services}"
  if [ "$DO_BACKUP" -eq 1 ] && [ -n "${backup_file:-}" ]; then
    kv "Restore DB" "gunzip -c ${backup_file} | docker exec -i ${PG_CONTAINER} psql -U ${PGUSER} -d ${PGDB}"
  fi
  echo
  exit 1
fi
