# Kingdoms of Ruin — System & Technical Architecture

**Versi:** 2.0 (MVP v0.1 Vertical Slice)
**Frontend:** TypeScript (Strict), Vite, Three.js (WebGL2), `pmndrs/postprocessing`, React, Tailwind CSS, Zustand (dibungkus Nginx via Docker)
**Backend:** Go 1.25+, Go Fiber v2, PostgreSQL 16 (`pgx/v5`) (dibungkus Docker multi-stage)
**Shared Contract:** Static JSON (`shared-data/`) via `//go:embed` (Go) & static ES import (TypeScript)
**Containerization:** Docker & Docker Compose (`postgres`, `server`, `client`)

---

## 1. Arsitektur Tingkat Tinggi (High-Level Architecture)

Aplikasi dipisahkan secara tegas menjadi tiga lapisan tanggung jawab agar performa 60 FPS di browser tetap stabil sekaligus menjaga integritas data di server:

```mermaid
graph TD
    subgraph Client [Desktop Browser Client]
        ECS[Pure ECS Simulation - 60Hz Fixed Step]
        GFX[Three.js HD-2D Renderer - Variable FPS]
        BRIDGE[Zustand Event Bridge - Snapshot Only]
        UI[React + Tailwind HUD Overlay]
        API_C[Typed HTTP Client]
    end

    subgraph Shared [Shared Data Contract]
        JSON[shared-data/*.json]
    end

    subgraph Server [Go Fiber Backend]
        MW[Auth & Rate-Limit Middleware]
        HDL[HTTP Handlers - Intent Validation]
        SVC[Domain Services - Game Rules]
        REPO[PostgreSQL Repository - pgx/v5]
    end

    DB[(PostgreSQL 16)]

    JSON -.-> ECS
    JSON -.-> SVC
    ECS -- Interpolated State --> GFX
    ECS -- Discrete Events --> BRIDGE
    BRIDGE --> UI
    UI -- User Intents --> API_C
    ECS -- Run/Action Intents --> API_C
    API_C -- HTTPS + JWT/Cookie --> MW
    MW --> HDL --> SVC --> REPO --> DB
```

### Prinsip Arsitektur Inti
1. **Zero OOP Inheritance di Simulasi:** Entitas game bukan kelas (`class Slime extends EnemyBase`). Entitas hanyalah integer ID (`number`) yang memiliki komponen data datar.
2. **Pemisahan Loop Simulasi & Render:** Logika fisika, combat, dan AI berjalan pada *fixed timestep* (`1/60s`). Renderer Three.js hanya membaca state terinterpolasi tanpa pernah memodifikasi data gameplay.
3. **DOM untuk UI, Canvas untuk Dunia:** React merender seluruh HUD, Inventory, Build Menu, dan Auth. Three.js murni merender dunia 3D dan sprite 2D.
4. **Server-Authoritative berbasis Intent:** Klien tidak pernah mengirim saldo item atau stat akhir secara mentah; klien mengirim *intent* (niat aksi) yang divalidasi penuh oleh server Go.

---

## 2. Struktur Repositori

```text
kingdoms-of-ruin-v2/
├── docs/
│   ├── PRD.md
│   ├── DESIGN.md
│   ├── ARCHITECTURE.md
│   └── TASKS.md
├── shared-data/                  # Sumber kebenaran tunggal (Single Source of Truth)
│   ├── items.json                # Definisi material, weapon, armor, consumable
│   ├── recipes.json              # Resep crafting Workbench
│   ├── buildings.json            # Biaya & efek Lumber Mill, Herb Garden (Lv 1-3)
│   ├── enemies.json              # Stat Crypt Stalker & Ash Acolyte
│   └── combat.json               # Formula stat turunan, durasi i-frames, penalti mati
├── apps/
│   ├── client/                   # Vite + React + Three.js + TS (Docker: Node build + Nginx)
│   │   ├── Dockerfile            # Multi-stage build client + Nginx static/proxy
│   │   ├── nginx.conf            # SPA fallback & reverse proxy /api/ -> server:8080
│   │   └── src/
│   │       ├── engine/           # GameLoop (fixed step), World (ECS), InputManager
│   │       ├── simulation/       # Pure ECS Components & Systems (combat, ai, dungeon)
│   │       ├── graphics/         # Three.js scene, PBR baker, Pixel+Normal baker, PostFX
│   │       ├── bridge/           # Zustand stores (UI snapshots) & API client
│   │       └── ui/               # React components (HUD, Inventory, Build, Auth)
│   └── server/                   # Go Fiber Backend (Docker: Go build + Alpine runtime)
│       ├── Dockerfile            # Multi-stage build binary Go statis
│       ├── cmd/api/              # Entrypoint main.go
│       └── internal/
│           ├── config/           # Env loader & validation
│           ├── database/         # pgxpool setup & SQL migrations
│           ├── middleware/       # JWT auth, CORS, security headers, rate limiter
│           ├── auth/             # Register, login, refresh rotation, logout
│           ├── character/        # Profile, stats, equipment
│           ├── settlement/       # Build/upgrade plots, crafting
│           └── dungeon/          # Start run (seed), extract/fail validation
├── .dockerignore                 # Eksklusi node_modules, dist, .env, artefak build
├── docker-compose.yml            # Orkestrasi 3 container: postgres, server, client
├── go.mod                        # Root Go module (membungkus apps/server & shared-data)
└── AGENTS.md                     # Guardrails untuk AI Coding Agent
```

### 2.1. Orkestrasi Container Docker (`docker-compose.yml`)
Seluruh stack aplikasi dibungkus dalam 3 layanan container terpisah yang terhubung di jaringan internal Docker Compose dengan build context pada root monorepo (`.`) agar `shared-data/` tetap menjadi *Single Source of Truth* saat build:
1. **`postgres` (`kor_postgres`):** PostgreSQL 16 Alpine dengan volume persisten `kor_pgdata` dan *healthcheck* `pg_isready`.
2. **`server` (`kor_server`):** Multi-stage build Go 1.25 -> Alpine runtime yang meng-embed `shared-data/*.json` ke dalam binary statis, terhubung ke `postgres:5432`, dan diekspos pada `${APP_PORT:-8080}:8080` dengan *healthcheck* `/api/health`.
3. **`client` (`kor_client`):** Multi-stage build Node 22 (`vite build` + resolusi `@shared/*`) -> Nginx Alpine yang melayani SPA statis pada `${CLIENT_PORT:-5173}:80` serta meneruskan permintaan `/api/*` ke `http://server:8080`.

---

## 3. Arsitektur Frontend (Pure ECS + Three.js + React)

### 3.1. Pure Data-Oriented ECS (`src/engine/` & `src/simulation/`)
* **Entity:** `type EntityId = number` (dikelola oleh `EntityManager` dengan daur ulang ID).
* **Components (Plain Data Structures):**
  * `Transform`: `{ x, y, z, prevX, prevY, prevZ, facingX, facingZ }` (menyimpan posisi frame sebelumnya untuk interpolasi render).
  * `Velocity`: `{ vx, vz, maxSpeed }`
  * `Health`: `{ current, max, invulnTimer }`
  * `Stamina`: `{ current, max, regenDelay }`
  * `Combat`: `{ attackCooldown, comboStep, hitStopTimer, attackPower, defense }`
  * `Dash`: `{ activeTimer, cooldownTimer, dirX, dirZ }`
  * `EnemyAI`: `{ archetype, state, stateTimer, targetId, telegraphProgress }`
  * `Interactable`: `{ kind, label, radius, payloadId }`
  * `SpriteVisual`: `{ spriteKey, flashTimer, scaleY, tiltZ, flipX }`
* **Systems (Urutan Eksekusi Fixed Step 60Hz):**
  1. `InputSystem` -> Membaca keyboard/mouse, menerjemahkan ke niat gerak, dash, dan serangan.
  2. `AISystem` -> Menjalankan state machine *Crypt Stalker* & *Ash Acolyte* serta mengisi `telegraphProgress`.
  3. `MovementAndCollisionSystem` -> Integrasi kecepatan, resolusi tabrakan AABB/Circle terhadap grid dinding dungeon.
  4. `CombatSystem` -> Evaluasi hitbox melee arc, proyektil, i-frames, kalkulasi damage, dan pemicu hit-stop.
  5. `InteractionSystem` -> Mencari `Interactable` terdekat dalam radius pemain dan memicu aksi saat tombol `E` ditekan.
  6. `EventFlushSystem` -> Mengirim event diskrit (HP berubah, loot didapat, damage muncul, run selesai) ke `bridge/`.

### 3.2. Jembatan State (Simulation -> Zustand -> React)
* **Aturan Ketat:** Simulasi 60Hz **dilarang** memanggil `setState` Zustand di setiap frame.
* Zustand hanya menyimpan *snapshot* untuk UI:
  * `useAuthStore`: status login, access token (di memori, **bukan** `localStorage`), info akun.
  * `useHudStore`: HP/MaxHP, Stamina/MaxStamina, lokasi aktif, seed dungeon, prompt interaksi `[E]` aktif, daftar toast.
  * `useInventoryStore`: daftar item persisten, item sementara di run (*run bag*), equipment terpasang, status panel terbuka (`inventory` / `build` / `workbench`).

### 3.3. Generator Dungeon Deterministik
* Menggunakan PRNG deterministik (`Mulberry32`) yang diinisialisasi dengan `seed` integer dari server.
* Menghasilkan grid tile 2D untuk *Shattered Crypt*: 1 *Entrance*, 4–6 ruang pertempuran terhubung koridor, 1 *Treasure Room*, dan 1 *Rift Exit*.
* Grid 2D tersebut langsung dipetakan oleh `DungeonMeshBuilder` menjadi geometri 3D beveled (lantai, dinding, pilar, obor) menggunakan `InstancedMesh` untuk meminimalkan *draw calls*.

---

## 4. Kontrak Data Bersama (`shared-data/`)

Untuk mencegah ketidaksinkronan antara Go dan TypeScript:
* Seluruh konstanta gameplay (daftar item, harga craft, biaya & bonus *Lumber Mill* / *Herb Garden*, stat musuh, formula *derived stats*, dan persentase retensi material 25% saat gugur) didefinisikan **hanya** di dalam `shared-data/*.json`.
* **Sisi Go:** Paket `internal/gamedata` menyematkan file JSON via `//go:embed` dan mem-parsingnya ke struct read-only saat server start.
* **Sisi TypeScript:** Diimpor langsung sebagai modul JSON statis saat build Vite.

---

## 5. Skema Database PostgreSQL (Hybrid Relational + Versioned JSONB)

Menggunakan kombinasi tabel relasional ketat untuk data berisiko tinggi (akun, item, transaksi) dan JSONB berversi untuk tata letak pemukiman agar mudah dikembangkan.

```sql
-- 1. Akun Pengguna
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Sesi Refresh Token (Mendukung Rotasi & Pencabutan)
CREATE TABLE sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    refresh_token_hash TEXT UNIQUE NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Karakter (MVP: 1 Karakter per User)
CREATE TABLE characters (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name VARCHAR(32) NOT NULL,
    level INT NOT NULL DEFAULT 1 CHECK (level >= 1),
    xp INT NOT NULL DEFAULT 0 CHECK (xp >= 0),
    stats_json JSONB NOT NULL DEFAULT '{"vitality":10,"strength":10,"agility":10}',
    equipment_json JSONB NOT NULL DEFAULT '{"weapon":null,"armor":null}',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Inventory Permanen (Integritas Ketat)
CREATE TABLE inventory_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    character_id UUID NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    item_def_id VARCHAR(64) NOT NULL,
    quantity INT NOT NULL CHECK (quantity > 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (character_id, item_def_id)
);

-- 5. State Pemukiman (Sanctuary Outpost)
CREATE TABLE settlement_states (
    character_id UUID PRIMARY KEY REFERENCES characters(id) ON DELETE CASCADE,
    schema_version INT NOT NULL DEFAULT 1,
    buildings_json JSONB NOT NULL DEFAULT '{"lumber_mill":0,"herb_garden":0}',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Riwayat & Validasi Run Dungeon
CREATE TABLE run_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    character_id UUID NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    dungeon_seed BIGINT NOT NULL,
    status VARCHAR(16) NOT NULL CHECK (status IN ('ACTIVE', 'EXTRACTED', 'FAILED')),
    loot_claimed_json JSONB NOT NULL DEFAULT '[]',
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_at TIMESTAMPTZ
);
```

---

## 6. Kontrak REST API (Go Fiber — Intent-Based)

Seluruh endpoint selain `/api/v1/auth/*` wajib menyertakan header `Authorization: Bearer <access_token>`.

### 6.1. Autentikasi (`/api/v1/auth`)
* `POST /register` — Buat akun baru (email, password, characterName) -> auto-seed karakter, settlement awal, dan starter gear dalam 1 transaksi DB.
* `POST /login` — Verifikasi Argon2id -> kembalikan `accessToken` di body JSON + set `refresh_token` pada cookie `HttpOnly`.
* `POST /refresh` — Validasi & rotasi refresh token -> kembalikan `accessToken` baru.
* `POST /logout` — Cabut sesi di tabel `sessions` dan hapus cookie.

### 6.2. Karakter & State Awal (`/api/v1/game`)
* `GET /state` — Memuat snapshot lengkap saat login/refresh: data karakter, inventory permanen, equipment, status bangunan pemukiman, dan status run aktif (jika ada).
* `POST /equipment/equip` — Payload: `{ "slot": "weapon" | "armor", "itemDefId": string | null }`. Server memverifikasi kepemilikan item di `inventory_items`.

### 6.3. Pemukiman & Crafting (`/api/v1/settlement`)
* `POST /build` — Payload: `{ "buildingId": "lumber_mill" | "herb_garden" }`. Server memeriksa level saat ini, memotong material sesuai `buildings.json`, dan menaikkan level bangunan dalam 1 transaksi.
* `POST /craft` — Payload: `{ "recipeId": string }`. Server memotong bahan sesuai `recipes.json` dan menambahkan item hasil ke `inventory_items`.

### 6.4. Siklus Dungeon (`/api/v1/dungeon`)
* `POST /start` — Server membuat baris baru di `run_history` dengan `status = 'ACTIVE'` dan `dungeon_seed` acak, lalu mengembalikan `{ "runId", "seed" }`. (Mencegah duplikasi run aktif secara bersamaan).
* `POST /complete` — Payload: `{ "runId": uuid, "outcome": "EXTRACTED" | "FAILED", "collectedItems": [{ "itemDefId", "quantity" }], "enemiesDefeated": number }`.
  * Server memverifikasi `runId` milik karakter tersebut dan berstatus `ACTIVE`.
  * Server menerapkan batas kewajaran loot (*sanity cap* per jumlah musuh/ruangan).
  * Jika `EXTRACTED`: simpan 100% item + bonus produksi pasif dari *Lumber Mill* / *Herb Garden* + XP run.
  * Jika `FAILED`: simpan hanya `floor(quantity * 0.25)` untuk kategori `Material`; item non-material hangus.
  * Ubah status run menjadi `EXTRACTED` / `FAILED` dalam transaksi atomik.

---

## 7. Keamanan & Stabilitas Go Fiber (Security Baked-In)

1. **Password & Token:**
   * Hashing password wajib menggunakan **Argon2id**.
   * Access Token JWT berumur pendek (**15 menit**) disimpan di memori RAM klien (Zustand), tidak pernah di `localStorage`.
   * Refresh Token berumur **7 hari**, disimpan dalam cookie `HttpOnly`, `Secure` (di produksi), `SameSite=Lax`, dan di-hash (SHA-256) sebelum disimpan di tabel `sessions`.
2. **Integritas Transaksi & Anti-IDOR:**
   * Seluruh mutasi inventory/bangunan/run wajib berjalan di dalam transaksi PostgreSQL (`pgx.Tx`) dengan penguncian baris (`SELECT ... FOR UPDATE`) untuk menutup celah *race condition* duplikasi item.
   * Setiap query wajib menyertakan filter kepemilikan `WHERE character_id = $1` yang diambil dari klaim JWT, bukan dari body request klien.
3. **Catatan Khusus Go Fiber (`fasthttp`):**
   * Karena Fiber mendaur ulang buffer memori antar request, setiap nilai string dari `c.Params()`, `c.Query()`, atau `c.Body()` yang akan disimpan lintas goroutine atau diteruskan ke proses asinkron wajib disalin secara eksplisit (`utils.CopyString` / `strings.Clone`) untuk mencegah *data race*.

---

## 8. Kesiapan Ekspansi Multiplayer (Pasca-MVP)

Meskipun WebSocket dan Redis tidak dibangun di MVP v0.1, arsitektur ini telah menyiapkan jalur migrasi bersih:
* **Simulasi Terpisah:** Karena `simulation/` adalah Pure ECS ber-timestep tetap tanpa ketergantungan DOM/Three.js, sistem pergerakan dan combat dapat dipindahkan ke server atau digunakan sebagai *client-side prediction* tanpa menulis ulang logika game.
* **Determinisme Seed:** Generator dungeon berbasis seed memungkinkan beberapa pemain di masa depan merender ruangan yang 100% identik hanya dengan menerima satu angka `seed` dari server.