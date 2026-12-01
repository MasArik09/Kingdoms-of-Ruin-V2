# AGENTS.md — Workspace Guardrails (Kingdoms of Ruin v2)

Dokumen ini adalah kontrak teknis wajib bagi setiap AI Coding Agent yang bekerja di repositori ini. Baca dan patuhi seluruh aturan di bawah sebelum membuat, mengubah, atau menghapus file apa pun.

---

## 1. Protokol Membaca Konteks (Wajib Sebelum Coding)

1. **Sumber Kebenaran Tunggal:** Sebelum memulai tugas apa pun, baca dokumen relevan di folder `docs/`:
   - `docs/PRD.md` — Aturan main, cakupan MVP v0.1, dan daftar **Non-Goals**.
   - `docs/DESIGN.md` — Palet warna hex, parameter kamera/lighting/post-fx HD-2D, pipeline aset prosedural, dan aturan UI.
   - `docs/ARCHITECTURE.md` — Struktur folder, Pure ECS, jembatan Zustand, kontrak API Go Fiber, dan skema PostgreSQL.
   - `docs/TASKS.md` — Urutan eksekusi fase dan *Verification Gate*.
2. **Larangan Kebocoran Scope:** **Dilarang keras** mengimplementasikan fitur dari daftar Non-Goals (WebSocket, Redis, faksi, ekonomi dinamis, NPC mandiri, companion, bioma tambahan, atau kontrol mobile) selama MVP v0.1 belum selesai.
3. **Eksekusi Berurutan:** Kerjakan tugas sesuai urutan fase di `docs/TASKS.md`. Jangan melompat ke fase berikutnya sebelum *Verification Gate* fase aktif lulus. Setelah tugas terverifikasi, perbarui status checklist `[x]` di `docs/TASKS.md`.

---

## 2. Aturan Arsitektur Frontend (Three.js + Pure ECS + React)

1. **Pure Data-Oriented ECS (Zero OOP Inheritance):**
   - Entitas game hanyalah `EntityId` (`number`), **bukan** instance kelas.
   - **Dilarang** membuat hierarki pewarisan OOP seperti `class EnemyBase`, `class Slime extends EnemyBase`, atau `class Campfire extends Landmark`.
   - Komponen hanya boleh berisi data datar (*plain data structures*). Logika hanya boleh berada di dalam `Systems`.
2. **Pemisahan Loop Simulasi & Render:**
   - Simulasi (`src/engine/` & `src/simulation/`) berjalan pada *fixed timestep* `60Hz` dan **dilarang** mengimpor Three.js, React, atau API DOM.
   - Renderer Three.js (`src/graphics/`) bersifat *read-only* terhadap state simulasi dan menggunakan interpolasi posisi (`prevX/Z` -> `x/z`) untuk render mulus.
3. **Jembatan State (Anti Frame-Drop):**
   - **Dilarang** memanggil `setState` Zustand di dalam loop `60Hz` atau `requestAnimationFrame`.
   - Zustand (`src/bridge/`) hanya menerima *snapshot* dari event diskrit (HP berubah, item masuk, prompt interaksi berubah, panel dibuka).
4. **UI Wajib di DOM (React + Tailwind):**
   - **Dilarang** menggambar HUD, Inventory, Tooltip, atau Menu di dalam canvas Three.js.
   - Patuhi palet *Dark Atmospheric Fantasy* di `docs/DESIGN.md`. **Dilarang** menggunakan gradien neon SaaS, sudut `rounded-3xl`, atau warna putih murni `#FFFFFF` untuk teks utama.
5. **Pipeline Aset Prosedural & Manajemen VRAM:**
   - Seluruh tekstur PBR (`OffscreenCanvas`) dan sprite piksel + Normal Map (Sobel) wajib di-bake sekali saat *boot time*. **Dilarang** membuat tekstur/geometri baru di dalam render loop.
   - Pemuatan sprite wajib melewati interface `SpriteAtlasProvider`.
   - Saat transisi scene (`Hub <-> Dungeon`), wajib memanggil `.dispose()` pada geometri, material, dan render target yang tidak lagi digunakan.

---

## 3. Kontrak Data Bersama (`shared-data/`)

1. **Single Source of Truth:** Seluruh angka keseimbangan game (daftar item, harga craft, biaya & efek bangunan, stat musuh, formula *derived stats*, retensi 25% saat gugur) wajib didefinisikan **hanya** di `shared-data/*.json`.
2. **Dilarang Hardcode Ganda:** Jangan pernah menyalin konstanta gameplay secara manual ke dalam kode TypeScript maupun Go.
   - Sisi Go membaca via `//go:embed` di `apps/server/internal/gamedata/`.
   - Sisi TypeScript mengimpor langsung file JSON tersebut secara statis.

---

## 4. Aturan Backend Go Fiber & Keamanan (Security Baked-In)

1. **Intent-Based API Only:**
   - **Dilarang** membuat endpoint mutasi mentah seperti `POST /inventory/add` atau `PUT /character/stats`.
   - Klien hanya mengirim *intent* (`/settlement/build`, `/settlement/craft`, `/dungeon/complete`), dan server Go yang menghitung serta memvalidasi hasilnya berdasarkan `shared-data/`.
2. **Transaksi Atomik & Anti-IDOR:**
   - Seluruh mutasi item, equipment, bangunan, dan penyelesaian run wajib dibungkus transaksi PostgreSQL (`pgx.Tx`) dengan `SELECT ... FOR UPDATE`.
   - Seluruh query kepemilikan wajib menggunakan `user_id` / `character_id` dari klaim JWT yang sudah diverifikasi middleware, **tidak pernah** mempercayai ID dari body request klien.
3. **Autentikasi & Token:**
   - Password wajib di-hash dengan **Argon2id**.
   - Access Token JWT (15 menit) hanya disimpan di memori RAM klien (Zustand), **dilarang** disimpan di `localStorage` atau `sessionStorage`.
   - Refresh Token (7 hari) wajib menggunakan cookie `HttpOnly`, `SameSite=Lax` (`Secure` di produksi), dengan hash SHA-256 di tabel `sessions` dan rotasi token saat refresh.
4. **Keamanan Memori Go Fiber (`fasthttp`):**
   - Karena Fiber mendaur ulang buffer request, setiap string dari `c.Params()`, `c.Query()`, atau `c.Body()` yang disimpan atau diteruskan lintas goroutine wajib disalin secara eksplisit (`utils.CopyString` / `strings.Clone`).
5. **Larangan Mengabaikan Error:**
   - Di Go, **dilarang** membuang error dengan `_ = ...` pada operasi DB, I/O, kriptografi, atau transaksi.
   - Di TypeScript, **dilarang** menulis blok `catch (e) {}` kosong atau menggunakan tipe `any` (gunakan `unknown` + type guard).

---

## 5. Kebersihan Kode & Batas Dependensi

1. **Anti God-File:** Jaga agar setiap file tetap fokus pada satu tanggung jawab (target ideal di bawah 300 baris). Pecah modul secara bersih sebelum membengkak.
2. **Zero Dependency Bloat:** Jangan menambahkan library npm atau modul Go baru di luar stack yang tertulis di `docs/ARCHITECTURE.md` tanpa alasan teknis yang jelas dan persetujuan pengguna.

---

## 6. Verification Gate (Wajib Lulus Sebelum Selesai)

Sebelum menyatakan sebuah tugas selesai, jalankan perintah verifikasi yang relevan dan pastikan **nol error**:

- **Frontend:** `cd apps/client && npx tsc --noEmit && npm run build`
- **Backend:** `go build ./apps/server/cmd/api && go test -race ./...`
- **Docker Stack:** `docker compose up -d --build && docker compose ps` (memastikan `postgres`, `server`, dan `client` berstatus `healthy`)
- Jika mengubah skema DB atau API, pastikan unit/integration test Go mencakup skenario sukses dan skenario penolakan (material kurang, IDOR, atau double-submit).