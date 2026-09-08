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
#   ./deploy.sh --preview       # contoh tampilan terminal, tanpa menjalankan deploy
#   ./deploy.sh --no-color      # output tanpa ANSI (juga mendukung NO_COLOR)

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

FORCE=0
DO_BACKUP=1
DO_PULL=1
DO_BACKEND=1
DO_FRONTEND=1
ASSUME_YES=0
PREVIEW=0
PLAIN_OUTPUT=0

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

# Presentasi terminal: monokrom, tanpa dependency dan tanpa ANSI di log/pipeline.
UI_LIVE=0
if [ -t 1 ] && [ "${TERM:-dumb}" != "dumb" ] && [ -z "${NO_COLOR:-}" ] && [ "$PLAIN_OUTPUT" -eq 0 ]; then
  C_BOLD=$'\033[1m'; C_DIM=$'\033[2m'; C_RST=$'\033[0m'
  UI_LIVE=1
else
  C_BOLD=''; C_DIM=''; C_RST=''
fi
UI_WIDTH="${COLUMNS:-80}"
case "$UI_WIDTH" in ''|*[!0-9]*) UI_WIDTH=80 ;; esac
# COLUMNS berasal dari environment; hindari interpretasi oktal seperti "080".
UI_WIDTH=$((10#$UI_WIDTH))
[ "$UI_WIDTH" -gt 80 ] && UI_WIDTH=80
[ "$UI_WIDTH" -lt 24 ] && UI_WIDTH=24
UI_WIDTH=$((UI_WIDTH - 4))
UI_STARTED=$SECONDS
UI_PHASE_STARTED=$SECONDS
UI_PHASE=""
UI_WAITING=0
UI_FINISHED=0

ui_duration() { printf '%02dm %02ds' "$(( $1 / 60 ))" "$(( $1 % 60 ))"; }
ui_rule() {
  local line
  printf -v line '%*s' "$UI_WIDTH" ''
  printf '  %s%s%s\n' "$C_DIM" "${line// /─}" "$C_RST"
}
ui_wait_clear() {
  if [ "$UI_WAITING" -eq 1 ]; then printf '\r\033[2K'; fi
  UI_WAITING=0
}
ui_message() {
  ui_wait_clear
  printf '  %s%-5s%s %s\n' "$C_BOLD" "$1" "$C_RST" "$2"
}
step() { ui_message 'INFO' "$*"; }
ok()   { ui_message 'OK' "$*"; }
warn() { ui_message 'WARN' "$*"; }
skip() { ui_message 'SKIP' "$*"; }
die()  { ui_wait_clear; ui_message 'FAIL' "$*" >&2; exit 1; }
ui_field() { printf '  %s%-10s%s %s\n' "$C_DIM" "$1" "$C_RST" "$2"; }
ui_phase_end() {
  ui_wait_clear
  if [ -n "$UI_PHASE" ]; then
    printf '  %sDurasi tahap %s%s\n' "$C_DIM" "$(ui_duration "$((SECONDS - UI_PHASE_STARTED))")" "$C_RST"
  fi
  UI_PHASE=""
}
section() {
  ui_phase_end
  UI_PHASE="$2"
  UI_PHASE_STARTED=$SECONDS
  printf '\n  %s%02d / 07  %s%s\n' "$C_BOLD" "$1" "$2" "$C_RST"
  ui_rule
}
ui_header() {
  local services='backend + frontend' source='origin/main' backup='aktif' mode='STANDARD'
  [ "$DO_BACKEND" -eq 0 ] && services='frontend'
  [ "$DO_FRONTEND" -eq 0 ] && services='backend'
  [ "$DO_PULL" -eq 0 ] && source='checkout lokal'
  [ "$DO_BACKUP" -eq 0 ] && backup='dilewati (--no-backup)'
  [ "$DO_BACKEND" -eq 0 ] && backup='dilewati (frontend saja)'
  [ "$FORCE" -eq 1 ] && mode='FORCE'
  [ "$PREVIEW" -eq 1 ] && mode='PREVIEW / simulasi tampilan'
  printf '\n  %sPORTO / DEPLOY%s\n' "$C_BOLD" "$C_RST"
  ui_rule
  ui_field 'Mode' "$mode"
  ui_field 'Source' "$source"
  ui_field 'Services' "$services"
  ui_field 'Backup DB' "$backup"
  ui_rule
}
ui_wait_status() {
  local line="$1 · $3 · $2/$HEALTH_RETRIES"
  if [ "$UI_LIVE" -eq 1 ]; then
    printf '\r\033[2K  %sWAIT%s %s' "$C_DIM" "$C_RST" "${line:0:$((UI_WIDTH - 5))}"
    UI_WAITING=1
  elif [ "$2" -eq 1 ] || [ "$2" -eq "$HEALTH_RETRIES" ] || [ "$(( $2 % 5 ))" -eq 0 ]; then
    ui_message 'WAIT' "$line"
  fi
}
ui_summary() {
  ui_phase_end
  printf '\n  %s%s%s\n' "$C_BOLD" "$1" "$C_RST"
  ui_rule
  ui_field 'Commit' "$2"
  ui_field 'Backend' "$3"
  ui_field 'Frontend' "$4"
  ui_field 'Backup' "$5"
  ui_field 'Durasi' "$(ui_duration "$((SECONDS - UI_STARTED))")"
  ui_rule
  printf '\n'
  UI_FINISHED=1
}
ui_on_exit() {
  local code="$1"
  if [ "$code" -ne 0 ] && [ "$UI_FINISHED" -eq 0 ]; then
    ui_wait_clear
    printf '\n  %sDEPLOY TERHENTI%s\n' "$C_BOLD" "$C_RST" >&2
    ui_field 'Tahap' "${UI_PHASE:-inisialisasi}" >&2
    ui_field 'Exit code' "$code" >&2
    ui_field 'Durasi' "$(ui_duration "$((SECONDS - UI_STARTED))")" >&2
  fi
}
trap 'ui_on_exit "$?"' EXIT

ui_header
if [ "$PREVIEW" -eq 1 ]; then
  # Jalur ini berakhir sebelum membaca env, Docker, Git, atau database.
  section 1 'PREFLIGHT'; ok 'Docker, Compose, dan env siap. [contoh]'
  section 2 'BACKUP DATABASE'
  if [ "$DO_BACKEND" -eq 1 ] && [ "$DO_BACKUP" -eq 1 ]; then
    ok 'backups/porto_db_contoh.sql.gz · 2.4 MB [contoh]'
  else
    skip 'Backup tidak dipilih.'
  fi
  section 3 'SINKRONISASI KODE'
  if [ "$DO_PULL" -eq 1 ]; then ok 'origin/main → abc12345 [contoh]'; else skip 'Menggunakan checkout lokal.'; fi
  section 4 'DATABASE & CACHE'
  if [ "$DO_BACKEND" -eq 1 ]; then ok 'Postgres dan Redis siap. [contoh]'; else skip 'Backend tidak dipilih.'; fi
  section 5 'BACKEND'
  if [ "$DO_BACKEND" -eq 1 ]; then
    step 'Build → restart → health check [contoh]'
    ui_wait_status "$BACKEND_CONTAINER" 1 'starting'
    ok 'Backend sehat. [contoh]'
  else
    skip 'Backend tidak dipilih.'
  fi
  section 6 'FRONTEND'
  if [ "$DO_FRONTEND" -eq 1 ]; then
    step 'Build → restart → health check [contoh]'
    ui_wait_status "$FRONTEND_CONTAINER" 1 'starting'
    ok 'Frontend sehat. [contoh]'
  else
    skip 'Frontend tidak dipilih.'
  fi
  section 7 'VERIFIKASI & LOG'; step 'Log build dan service tetap ditampilkan saat deploy.'
  preview_backend='SKIP'; preview_frontend='SKIP'; preview_backup='dilewati'
  [ "$DO_BACKEND" -eq 1 ] && preview_backend='HEALTHY [contoh]'
  [ "$DO_FRONTEND" -eq 1 ] && preview_frontend='HEALTHY [contoh]'
  if [ "$DO_BACKEND" -eq 1 ] && [ "$DO_BACKUP" -eq 1 ]; then preview_backup='backups/porto_db_contoh.sql.gz'; fi
  ui_summary 'PREVIEW SELESAI' 'abc12345 [contoh]' "$preview_backend" "$preview_frontend" "$preview_backup"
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
  echo "  Commit saat ini: ${prev_commit}"
  echo "  Perubahan lokal yang akan hilang:"
  git status --short
  printf "Ketik RESET untuk lanjut: "
  local answer
  read -r answer
  [ "$answer" = "RESET" ] || die "Deploy dibatalkan."
}

print_health_details() {
  local container="$1"

  warn "Detail healthcheck ${container}:"
  docker inspect -f '  state={{.State.Status}} health={{if .State.Health}}{{.State.Health.Status}}{{else}}n/a{{end}} exitCode={{.State.ExitCode}} error={{.State.Error}}' "$container" 2>/dev/null || {
    warn "Container ${container} tidak ditemukan."
    return 0
  }

  if docker inspect -f '{{if .State.Health}}{{range .State.Health.Log}}{{.ExitCode}}|{{.Output}}{{end}}{{end}}' "$container" 2>/dev/null | grep -q .; then
    echo "  health log terbaru:"
    docker inspect -f '{{if .State.Health}}{{range .State.Health.Log}}{{printf "    exit=%d output=%q\n" .ExitCode .Output}}{{end}}{{end}}' "$container" 2>/dev/null || true
  else
    echo "  health log: n/a"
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
      pending_list="${pending_list}    • ${tag}\n"
    fi
  done < <(awk -F'[:,]' '
      /"when"/ { gsub(/[" ]/,"",$2); w=$2 }
      /"tag"/  { gsub(/[" ]/,"",$2); print w"\t"$2 }
    ' "$journal")

  if [ "$pending_count" -eq 0 ]; then
    ok "Database sudah up-to-date — tidak ada migrasi pending."
  else
    warn "${pending_count} migrasi akan diterapkan saat backend start:"
    printf "%b" "$pending_list"
  fi
}

# Tunggu sebuah container jadi 'healthy' (atau 'running' bila tak punya
# healthcheck). Return 0 kalau sehat, 1 kalau gagal/timeout.
wait_healthy() {
  local container="$1" status i
  for i in $(seq 1 "$HEALTH_RETRIES"); do
    status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$container" 2>/dev/null || echo 'missing')"
    ui_wait_status "$container" "$i" "$status"
    case "$status" in
      healthy) ui_wait_clear; return 0 ;;
      # 'running' tanpa healthcheck: anggap ok setelah beberapa detik stabil.
      running) if [ "$i" -ge 2 ]; then ui_wait_clear; return 0; fi ;;
      exited|dead|missing) ui_wait_clear; return 1 ;;
    esac
    sleep "$HEALTH_INTERVAL"
  done
  ui_wait_clear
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
step "Preflight check..."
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
    step "Backup database sebelum deploy..."
    mkdir -p "$BACKUP_DIR"
    ts="$(date +%Y%m%d_%H%M%S)"
    backup_file="${BACKUP_DIR}/${PGDB}_${ts}.sql.gz"
    # pg_dump dari dalam container, kompres di host. Gagal = abort deploy.
    if docker exec "$PG_CONTAINER" pg_dump -U "$PGUSER" -d "$PGDB" --clean --if-exists \
         | gzip > "$backup_file"; then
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
    git status --short
    die "Working tree kotor. Commit/stash dulu, atau jalankan dengan --force untuk menimpa."
  elif [ -n "$(git status --porcelain)" ]; then
    confirm_force_reset "$PREV_COMMIT"
  fi
  step "Menarik main terbaru dari origin..."
  git fetch origin main
  git reset --hard origin/main
  NEW_COMMIT="$(git rev-parse HEAD)"
  if [ "$PREV_COMMIT" = "$NEW_COMMIT" ]; then
    ok "Sudah di commit terbaru (${NEW_COMMIT:0:8}) — tetap rebuild."
  else
    ok "Update: ${PREV_COMMIT:0:8} → ${NEW_COMMIT:0:8}"
  fi
else
  skip "Skip git pull (--skip-pull) — deploy dari kode lokal saat ini."
fi

# ──────────────────────────────────────────────────────────────────────────
# 4. Pastikan Postgres hidup & sehat lebih dulu
# ──────────────────────────────────────────────────────────────────────────
section 4 'DATABASE & CACHE'
if [ "$DO_BACKEND" -eq 1 ]; then
  step "Memastikan Postgres hidup..."
  $DC up -d "$PG_SERVICE"
  # Tunggu healthcheck postgres lulus supaya migrasi backend tidak kena race.
  for i in $(seq 1 "$HEALTH_RETRIES"); do
    ui_wait_status "$PG_CONTAINER" "$i" 'starting'
    if docker exec "$PG_CONTAINER" pg_isready -U "$PGUSER" -d "$PGDB" >/dev/null 2>&1; then
      ok "Postgres siap."
      break
    fi
    if [ "$i" -eq "$HEALTH_RETRIES" ]; then
      print_health_details "$PG_CONTAINER"
      die "Postgres tidak siap setelah $((HEALTH_RETRIES * HEALTH_INTERVAL))s."
    fi
    sleep "$HEALTH_INTERVAL"
  done

  step "Memastikan Redis hidup..."
  $DC up -d "$REDIS_SERVICE"
  for i in $(seq 1 "$HEALTH_RETRIES"); do
    ui_wait_status "$REDIS_CONTAINER" "$i" 'starting'
    if docker exec "$REDIS_CONTAINER" redis-cli ping >/dev/null 2>&1; then
      ok "Redis siap."
      break
    fi
    if [ "$i" -eq "$HEALTH_RETRIES" ]; then
      print_health_details "$REDIS_CONTAINER"
      warn "Redis tidak siap setelah $((HEALTH_RETRIES * HEALTH_INTERVAL))s — lanjut tanpa cache (app tetap jalan)."
      break
    fi
    sleep "$HEALTH_INTERVAL"
  done

  # Tampilkan migrasi yang akan dijalankan (informasional) sebelum start backend.
  step "Cek migrasi pending..."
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
  step "Build image backend..."
  $DC build "$BACKEND_SERVICE"

  step "Restart backend (migrasi DB jalan via entrypoint)..."
  $DC up -d "$BACKEND_SERVICE"

  # ──────────────────────────────────────────────────────────────────────────
  # Verifikasi backend sehat
  # ──────────────────────────────────────────────────────────────────────────
  step "Menunggu backend sehat..."
  backend_ok=0
  if wait_healthy "$BACKEND_CONTAINER"; then
    backend_ok=1
    ok 'Backend sehat.'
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
  step "Build image frontend..."
  $DC build "$FRONTEND_SERVICE"

  step "Restart frontend..."
  $DC up -d "$FRONTEND_SERVICE"

  step "Menunggu frontend sehat..."
  frontend_ok=0
  if wait_healthy "$FRONTEND_CONTAINER"; then
    frontend_ok=1
    ok 'Frontend sehat.'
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
if [ "$DO_BACKEND" -eq 1 ]; then
  step "Log backend terbaru:"
  $DC logs --tail=30 "$BACKEND_SERVICE" || true
fi
if [ "$DO_FRONTEND" -eq 1 ]; then
  echo
  step "Log frontend terbaru:"
  $DC logs --tail=30 "$FRONTEND_SERVICE" || true
fi
echo
step "Log Redis terbaru:"
$DC logs --tail=10 "$REDIS_SERVICE" 2>/dev/null || true
echo
step "Status container:"
$DC ps

backend_status='SKIP'; frontend_status='SKIP'
if [ "$DO_BACKEND" -eq 1 ]; then
  if [ "$backend_ok" -eq 1 ]; then backend_status='HEALTHY'; else backend_status='BELUM SEHAT'; fi
fi
if [ "$DO_FRONTEND" -eq 1 ]; then
  if [ "$frontend_ok" -eq 1 ]; then frontend_status='HEALTHY'; else frontend_status='BELUM SEHAT'; fi
fi

if [ "$backend_ok" -eq 1 ] && [ "$frontend_ok" -eq 1 ]; then
  ui_summary 'DEPLOY SELESAI' "$(git rev-parse --short HEAD)" "$backend_status" "$frontend_status" "${backup_file:-dilewati}"
else
  ui_summary 'DEPLOY PERLU PERHATIAN' "${NEW_COMMIT:-$PREV_COMMIT}" "$backend_status" "$frontend_status" "${backup_file:-dilewati}"
  warn "Ada service yang belum sehat — cek log di atas untuk penyebabnya."
  rollback_services=""
  [ "$DO_BACKEND" -eq 1 ] && rollback_services="${rollback_services} ${BACKEND_SERVICE}"
  [ "$DO_FRONTEND" -eq 1 ] && rollback_services="${rollback_services} ${FRONTEND_SERVICE}"
  echo "  Rollback kode:     git reset --hard ${PREV_COMMIT} && ${DC} up -d --build${rollback_services}"
  if [ "$DO_BACKUP" -eq 1 ] && [ -n "${backup_file:-}" ]; then
    echo "  Restore database:  gunzip -c ${backup_file} | docker exec -i ${PG_CONTAINER} psql -U ${PGUSER} -d ${PGDB}"
  fi
  exit 1
fi
