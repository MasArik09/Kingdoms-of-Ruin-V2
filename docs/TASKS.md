# Kingdoms of Ruin — Atomic Execution Plan (TASKS)

**Versi:** 2.0 (MVP v0.1 Vertical Slice)
**Aturan Eksekusi:** Kerjakan satu fase secara berurutan. Dilarang melompat ke fase berikutnya sebelum seluruh **Verification Gate** pada fase aktif lulus tanpa error.

**Legenda Status:**
- `[ ]` Belum dikerjakan
- `[/]` Sedang dikerjakan
- `[x]` Selesai & terverifikasi

---

## Phase 0 — Monorepo Foundation & Shared Data Contract

**Tujuan:** Menyiapkan struktur repositori, orkestrasi Docker Compose (PostgreSQL 16, Backend Go Fiber, Frontend Vite+React), kontrak data bersama (`shared-data/`), serta fondasi proyek Vite+React+TS dan Go Fiber yang bisa di-build dengan bersih.

### Tasks
- [ ] **0.1. Inisialisasi Struktur & Docker:** Buat struktur folder `docs/`, `shared-data/`, `apps/client/`, `apps/server/`, serta bungkus seluruh layanan inti (`postgres`, `server`, `client`) menggunakan `apps/server/Dockerfile`, `apps/client/Dockerfile` (+ `nginx.conf`), `.dockerignore`, dan `docker-compose.yml`.
- [ ] **0.2. Shared Data Contract (`shared-data/`):** Buat 5 file JSON sumber kebenaran tunggal:
  - `shared-data/items.json` (Timber, Ruin Stone, Iron Shard, Ashen Herb, Rusty Sword, Iron Blade, Traveler Cloak, Healing Salve)
  - `shared-data/recipes.json` (3 resep Workbench)
  - `shared-data/buildings.json` (Lumber Mill & Herb Garden Lv 1–3)
  - `shared-data/enemies.json` (Crypt Stalker & Ash Acolyte)
  - `shared-data/combat.json` (formula derived stats, durasi dash/i-frames, retensi 25% saat gugur)
- [ ] **0.3. Bootstrap Client (`apps/client/`):** Setup Vite + React + TypeScript (`strict: true`) + Tailwind CSS + Three.js + `postprocessing` + Zustand, beserta `Dockerfile` multi-stage (Node build + Nginx static & `/api/` reverse proxy). Konfigurasi path alias agar dapat mengimpor `shared-data/*.json`.
- [ ] **0.4. Bootstrap Server (`apps/server/`):** Setup Go 1.25+ module (`go.mod` di root monorepo), Go Fiber v2, `pgx/v5`, loader `internal/config/`, `shared-data/` menggunakan `//go:embed`, beserta `Dockerfile` multi-stage (Go build + Alpine runtime).

### Verification Gate (Phase 0)
- `docker compose up -d --build` berhasil membangun dan menyalakan seluruh container (`postgres`, `server`, `client`) dengan status `healthy`.
- `cd apps/client && npm run build && npx tsc --noEmit` lulus tanpa error.
- `go build ./apps/server/cmd/api && go test ./...` lulus tanpa error, dan unit test `shared-data` membuktikan seluruh file JSON terbaca valid.

---

## Phase 1 — Backend Auth, Database Schema & Cloud Save Core

**Tujuan:** Menyelesaikan fondasi keamanan, migrasi tabel PostgreSQL, autentikasi akun, dan endpoint state awal sebelum masuk ke logika gameplay.

### Tasks
- [ ] **1.1. SQL Migrations (`apps/server/internal/database/`):** Buat skrip migrasi untuk 6 tabel sesuai `ARCHITECTURE.md`: `users`, `sessions`, `characters`, `inventory_items`, `settlement_states`, dan `run_history`.
- [ ] **1.2. Security & Auth Service (`apps/server/internal/auth/`):** Implementasikan hashing password **Argon2id**, pembuatan JWT Access Token (15 menit), dan Refresh Token (7 hari, SHA-256 hash di DB, cookie `HttpOnly`).
- [ ] **1.3. Auth Endpoints & Middleware:** Implementasikan `POST /api/v1/auth/register` (auto-seed karakter + starter gear dalam 1 transaksi), `/login`, `/refresh` (dengan rotasi token), `/logout`, serta middleware JWT + rate limiter.
- [ ] **1.4. Game State & Equipment API (`apps/server/internal/character/`):** Implementasikan `GET /api/v1/game/state` dan `POST /api/v1/game/equipment/equip` (dengan `SELECT ... FOR UPDATE` dan validasi kepemilikan).
- [ ] **1.5. Client Auth Bridge & UI (`apps/client/src/bridge/` & `src/ui/`):** Buat typed HTTP client (dengan auto-refresh token pada 401), `useAuthStore` (access token di RAM), serta layar Login & Register bergaya *Dark Atmospheric Fantasy*.

### Verification Gate (Phase 1)
- Unit/integration test Go untuk alur Register -> Login -> Refresh -> Get State -> Equip -> Logout lulus (`go test ./...`).
- Di browser: daftar akun baru, refresh halaman (sesi tetap aktif lewat refresh cookie), dan logout berjalan tanpa error konsol.

---

## Phase 2 — HD-2D Procedural Graphics Engine & Pure ECS Core

**Tujuan:** Membangun mesin simulasi Pure ECS 60Hz, pipeline aset 100% prosedural (PBR + Pixel Matrix Baker ber-Normal Map), serta scene 3D HD-2D dengan pencahayaan dinamis dan post-processing.

### Tasks
- [ ] **2.1. Pure ECS & Fixed Game Loop (`apps/client/src/engine/`):** Implementasikan `EntityManager`, penyimpanan komponen datar (`Transform`, `Velocity`, `SpriteVisual`, `Interactable`), `InputManager` (WASD + Mouse world raycast), dan fixed timestep 60Hz dengan faktor interpolasi render.
- [ ] **2.2. Procedural PBR & Pixel Matrix Baker (`apps/client/src/graphics/`):**
  - Buat `PbrTextureBaker` (`OffscreenCanvas` 256x256: Albedo, Roughness, Normal Map untuk batu *Cold Basalt*, kayu, tanah, lumut).
  - Buat `PixelSpriteBaker` di balik interface `SpriteAtlasProvider` untuk meraster matriks piksel `24x24` / `16x16` dengan `NearestFilter` + **Auto Normal Map (Sobel Filter)**.
- [ ] **2.3. Three.js HD-2D Scene & Post-Processing (`apps/client/src/graphics/`):**
  - Setup `PerspectiveCamera` (FOV `38°`, elevasi `40°`, smooth follow + mouse look-ahead).
  - Setup `HemisphereLight`, `DirectionalLight` (shadow map `2048x2048` mengikuti pemain), `FogExp2`, dan `PointLight` api berkedip (*flicker*).
  - Setup `pmndrs/postprocessing` (`ACESFilmicToneMapping`, Selective Bloom, Tilt-Shift DoF, Vignette).
- [ ] **2.4. Render Sync System:** Hubungkan komponen `Transform` (terinterpolasi) dan `SpriteVisual` (idle squash-stretch, walk tilt, flipX) ke mesh billboard 3D ber-`MeshStandardMaterial`.

### Verification Gate (Phase 2)
- `npx tsc --noEmit` lulus.
- Di browser: karakter sprite 2D tajam dapat digerakkan dengan WASD di atas lantai 3D bertekstur prosedural, menerima pantulan cahaya obor amber pada sisi tubuhnya, memproyeksikan bayangan real-time, dan berjalan stabil di 60 FPS.

---

## Phase 3 — Sanctuary Outpost (Hub), Settlement & Crafting

**Tujuan:** Menghidupkan area Hub Pemukiman persisten dengan 3 elemen fungsional utama yang terhubung penuh ke database PostgreSQL.

### Tasks
- [ ] **3.1. Backend Settlement & Crafting API (`apps/server/internal/settlement/`):** Implementasikan `POST /api/v1/settlement/build` (Lumber Mill & Herb Garden Lv 1–3) dan `POST /api/v1/settlement/craft` (validasi bahan dari `shared-data/` dalam transaksi `SELECT ... FOR UPDATE`).
- [ ] **3.2. Hub 3D Scene Builder (`apps/client/src/graphics/`):** Bangun diorama *Sanctuary Outpost* berisi **Rift Bonfire & Portal**, **Workbench & Storage**, serta **2 Build Plots** yang visual 3D-nya berubah sesuai level bangunan (Lv 0–3).
- [ ] **3.3. Interaction System & HUD Overlay (`apps/client/src/simulation/` & `src/ui/`):**
  - Implementasikan `InteractionSystem` (radius deteksi + tombol `E`) dan `useHudStore`.
  - Buat React HUD (pojok kiri atas: HP/Stamina/Consumable `[Q]`; pojok kanan atas: lokasi & tombol panel; tengah bawah: prompt `[E]`; pojok kanan bawah: Toast & ikon Auto-Save).
- [ ] **3.4. Inventory, Equipment, Build & Workbench Panels (`apps/client/src/ui/`):** Bangun panel React + Tailwind sesuai palet `DESIGN.md` untuk melihat item, memasang Weapon/Armor, meng-upgrade bangunan, dan melakukan crafting.

### Verification Gate (Phase 3)
- `go test ./...` untuk transaksi build & craft (termasuk uji penolakan saat material kurang) lulus.
- Di browser: pemain dapat berjalan ke Workbench/Build Plot, menekan `E`, membuat item atau upgrade bangunan, dan setelah refresh browser perubahan tetap tersimpan.

---

## Phase 4 — Procedural Dungeon (*Shattered Crypt*) & Real-Time Combat

**Tujuan:** Membangun generator dungeon deterministik berbasis seed, sistem combat real-time yang responsif, serta 2 arketipe musuh dengan indikator *telegraph*.

### Tasks
- [ ] **4.1. Deterministic Dungeon Generator (`apps/client/src/simulation/dungeon/`):** Implementasikan PRNG `Mulberry32` + generator tata letak *Shattered Crypt* (1 *Entrance*, 4–6 ruang tempur, 1 *Treasure Room*, 1 *Rift Exit*) beserta `DungeonMeshBuilder` (`InstancedMesh` lantai, dinding, pilar, obor, dan peti).
- [ ] **4.2. Combat, Dash & Stamina Systems (`apps/client/src/simulation/`):**
  - Serangan melee kombo 3-tahap ke arah kursor mouse dengan *slash arc* emissive.
  - *Dash* (`Space`/`Shift`) dengan konsumsi Stamina, *i-frames*, dan *afterimage* `Rift Cyan`.
  - *Consumable* cepat (`Q`) untuk memulihkan HP menggunakan *Healing Salve*.
- [ ] **4.3. Enemy AI & Telegraphing (`apps/client/src/simulation/`):**
  - **Crypt Stalker:** Chase -> berhenti dengan *telegraph* merah di lantai -> lunge attack.
  - **Ash Acolyte:** Jaga jarak -> *telegraph* cahaya amber -> tembak proyektil lambat.
  - Drop material & peti loot di *Treasure Room* masuk ke *run bag* sementara.
- [ ] **4.4. Game Feel Polish:** Implementasikan *hit-stop* (40–60ms), *screen shake* kamera halus, shader `uFlashAmount` saat terkena hit, dan *floating combat text*.

### Verification Gate (Phase 4)
- `npx tsc --noEmit` lulus.
- Di browser: masuk *Shattered Crypt* menghasilkan ruangan yang konsisten untuk seed yang sama; pemain dapat menyerang, dash melewati proyektil, membunuh kedua tipe musuh, dan mengumpulkan loot ke *run bag*.

---

## Phase 5 — Extraction Loop, Death Penalty & End-to-End Persistence

**Tujuan:** Menutup seluruh *Core Gameplay Loop* dengan menghubungkan mulai run, ekstraksi, dan penalti kematian ke backend Go Fiber secara aman.

### Tasks
- [ ] **5.1. Backend Dungeon Run API (`apps/server/internal/dungeon/`):**
  - Implementasikan `POST /api/v1/dungeon/start` (buat `run_history` status `ACTIVE`, kembalikan `runId` & `seed`).
  - Implementasikan `POST /api/v1/dungeon/complete` dengan *sanity cap* loot:
    - `EXTRACTED`: simpan 100% loot + bonus produksi pasif *Lumber Mill* / *Herb Garden* + XP.
    - `FAILED`: simpan `floor(quantity * 0.25)` khusus `Material`; item lain hangus.
- [ ] **5.2. Client Scene Transition & Run Summary UI:**
  - Interaksi *Rift Bonfire* memanggil `/dungeon/start` dan memuat *Shattered Crypt*.
  - Interaksi *Rift Exit* (setelah ruang aman) atau saat `HP <= 0` memanggil `/dungeon/complete`, menampilkan layar ringkasan run (loot disimpan vs hilang, bonus pemukiman), lalu mengembalikan pemain ke *Sanctuary Outpost*.

### Verification Gate (Phase 5)
- `go test ./...` menguji skenario `EXTRACTED`, `FAILED` (retensi 25% material), dan penolakan double-submit pada `runId` yang sudah selesai.
- Di browser: satu siklus penuh (Hub -> Dungeon -> Ekstraksi -> Upgrade Bangunan -> Dungeon -> Gugur -> Verifikasi 25% material) berjalan mulus dan persisten setelah login ulang.

---

## Phase 6 — MVP v0.1 Hardening & Performance Audit

**Tujuan:** Memastikan seluruh *Acceptance Criteria* di `docs/PRD.md` terpenuhi tanpa kebocoran memori atau penurunan frame rate.

### Tasks
- [ ] **6.1. Memory & GPU Cleanup Audit:** Pastikan perpindahan scene Hub <-> Dungeon memanggil `.dispose()` pada geometri/material yang tidak dipakai agar VRAM tidak bocor.
- [ ] **6.2. Security & Fiber Audit:** Pastikan seluruh input request divalidasi, string dari `c.Params`/`c.Body` yang disimpan asinkron disalin aman, dan tidak ada token di `localStorage`.
- [ ] **6.3. End-to-End Playtest:** Jalankan seluruh 5 *Acceptance Criteria* di `docs/PRD.md` pada desktop browser modern dan pastikan frame rate stabil di 60 FPS.

### Verification Gate (Phase 6 — MVP v0.1 Done)
- Seluruh test backend (`go test -race ./...`) dan build produksi frontend (`npm run build`) lulus bersih.
- Seluruh 5 *Acceptance Criteria* pada `docs/PRD.md` tercentang selesai.