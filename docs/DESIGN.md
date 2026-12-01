# Kingdoms of Ruin — Visual, Shader & UI Design System (DESIGN)

**Versi:** 2.0 (MVP v0.1)
**Arah Visual:** Dark Atmospheric Fantasy HD-2D
**Referensi Suasana:** *Octopath Traveler* (reruntuhan malam/senja dengan kontras batu gelap dingin, cahaya obor amber hangat, kabut lembut, dan efek miniatur Tilt-Shift).
**Aturan Aset:** 100% Prosedural & Shader-Driven (tanpa file gambar/model eksternal di MVP v0.1, tetapi dibungkus kontrak modular agar siap menerima aset eksternal di masa depan).

---

## 1. Palet Warna (Color System)

### 1.1. Palet Dunia 3D & Pencahayaan
| Peran | Nama Token | Kode Hex | Penggunaan |
| :--- | :--- | :--- | :--- |
| **Ambient / Langit** | `Night Slate` | `#0E131F` | Background scene, warna dasar kabut (`FogExp2`), bayangan terdalam |
| **Batu Reruntuhan** | `Cold Basalt` | `#232A38` | Dinding, pilar, dan ubin lantai *Shattered Crypt* |
| **Highlight Batu** | `Weathered Ash` | `#3D4659` | Tepi bevel batu, puing, dan variasi noise lantai |
| **Aksen Alam** | `Crypt Moss` | `#243B32` | Lumut lantai, rumput billboard di Hub Pemukiman |
| **Cahaya Hangat** | `Ember Amber` | `#FF9B3D` | Sumber cahaya obor, *Rift Bonfire*, api unggun |
| **Inti Api** | `Solar Gold` | `#FFE08A` | Inti bloom api dan highlight interaksi |
| **Cahaya Magis / Rift** | `Rift Cyan` | `#4CE0D2` | Portal dungeon, *Rift Exit*, efek dash / i-frames |
| **Bahaya / Telegraph** | `Blood Crimson` | `#E03A4E` | Indikator serangan musuh di lantai, proyektil *Ash Acolyte* |

### 1.2. Palet Antarmuka (React HUD & Panel)
* **Panel Dasar:** `#0D1017` dengan opasitas `88%` dan `backdrop-blur-md`.
* **Permukaan Sekunder (Slot/Card):** `#161B26` (hover: `#1F2736`).
* **Border Utama:** `#2E374A` (aksen aktif/terpilih: `#C99A5B` — *Muted Antique Gold*).
* **Teks Utama:** `#E8E6DF` (*Warm Ivory*, hindari putih murni `#FFFFFF` agar mata nyaman di layar gelap).
* **Teks Sekunder / Label:** `#8C96A8`.
* **Bar Status:**
  * HP: `#B8333E` (dengan *damage trail* putih/kuning lambat saat berkurang).
  * Stamina: `#3FA37C`.
  * XP: `#C99A5B`.

---

## 2. Kamera, Pencahayaan & Post-Processing (Three.js)

### 2.1. Konfigurasi Kamera Diorama HD-2D
* **Tipe:** `PerspectiveCamera` (bukan Orthographic, agar efek kedalaman 3D dan paralaks lantai terasa kuat).
* **Field of View (FOV):** `38°` (sudut sempit untuk menciptakan kesan miniatur/diorama).
* **Elevasi & Jarak:** Sudut kemiringan `40°` dari bidang datar horizontal, mengikuti posisi pemain dengan interpolasi eksponensial (*smooth damp*) dan sedikit *look-ahead* ke arah kursor mouse (maksimal offset `1.2` unit dunia).

### 2.2. Pencahayaan & Bayangan Real-Time
* **Hemisphere Light:** Sky `#2A3A59` (biru malam dingin), Ground `#121016`, intensitas `0.45`.
* **Directional Light (Cahaya Bulan):** Warna `#7A94C4`, intensitas `0.85`, `castShadow = true`, resolusi shadow map `2048x2048` (`PCFSoftShadowMap`), dengan frustum kamera bayangan yang bergerak mengikuti pemain agar bayangan selalu tajam.
* **Dynamic Point Lights (Obor & Bonfire):** Warna `#FF9B3D`, jarak jangkau `8–12` unit, `decay = 2`. Intensitas dan posisi berosilasi halus menggunakan fungsi sinus + noise untuk efek nyala api hidup (*flicker*).
* **Atmospheric Fog:** `FogExp2('#0E131F', 0.032)` di Dungeon; `#131A29` dengan densitas `0.022` di Hub Pemukiman.

### 2.3. Pipeline Post-Processing (`pmndrs/postprocessing`)
Seluruh efek digabung ke dalam satu `EffectComposer` untuk menjaga performa 60 FPS:
1. **Tone Mapping:** `ACESFilmicToneMapping` (exposure `1.05`).
2. **Selective Bloom:** `luminanceThreshold = 0.85`, `intensity = 0.65`, `mipmapBlur = true`. Hanya objek dengan material emissive di atas ambang batas (api, portal, proyektil, mata musuh) yang berpendar.
3. **Tilt-Shift Depth of Field:** Fokus terkunci pada bidang jarak pemain; area atas (15% layar) dan bawah (12% layar) diberi blur halus untuk menonjolkan estetika HD-2D.
4. **Vignette:** `offset = 0.35`, `darkness = 0.55` untuk membingkai atmosfer gelap.

---

## 3. Pipeline Aset 100% Prosedural (Boot-Time Baking)

Seluruh tekstur disintesis sekali saat aplikasi dimuat (*boot time*) dan disimpan dalam cache GPU. Dilarang membuat tekstur baru di dalam render loop.

### 3.1. Lingkungan 3D (Procedural PBR)
* **Geometri:** Ubin lantai, dinding reruntuhan, pilar, dan struktur pemukiman dibangun dari geometri low-poly dengan tepi miring (*beveled edges*) agar menangkap pantulan cahaya obor.
* **Sintesis Tekstur (`OffscreenCanvas` 256x256):**
  * Menggunakan *Simplex Noise* dan *Voronoi* untuk menghasilkan 3 peta per material: **Albedo** (pola batu/kayu/tanah), **Roughness** (batu basah vs kering), dan **Normal Map** (celah antar batu bata).
  * Tekstur lingkungan menggunakan filter linear dengan mipmap untuk mencegah *aliasing* di kejauhan.
* **Vegetasi & Partikel:** Rumput dan debu udara (*floating embers/dust motes*) menggunakan `InstancedMesh` dengan *vertex shader* sederhana untuk gerakan bergoyang tertiup angin.

### 3.2. Sprite 2D Ber-Normal Map (Pixel Matrix Baker)
Untuk mencegah visual kaku akibat gambar vektor manual, seluruh karakter, musuh, peti, dan ikon item didefinisikan sebagai **matriks piksel berbasis palet** di file data (`16x16` untuk item/proyektil, `24x24` untuk karakter/musuh):
1. **Rasterisasi Tajam:** Matriks piksel dirender ke `CanvasTexture` dengan `magFilter = NearestFilter`, `minFilter = NearestFilter`, `generateMipmaps = false`.
2. **Auto Normal Map (Sobel Filter):** Mesin secara otomatis membaca luminansi dan tepi alpha matriks piksel untuk membangkitkan tekstur Normal Map 2D.
3. **Material Sprite 3D:** Sprite ditempatkan pada bidang 3D vertikal (*billboard* terkunci pada sumbu Y atau sedikit miring menghadap kamera) menggunakan `MeshStandardMaterial` (`alphaTest = 0.5`, `roughness = 0.7`, `castShadow = true`, `receiveShadow = true`). Dengan Normal Map, cahaya obor dari samping akan menerangi sisi tubuh sprite secara fisik.
4. **Animasi Prosedural (Shader & Transform):**
   * *Idle:* Napas halus (*squash-and-stretch* sumbu Y sebesar $\pm 3\%$).
   * *Walk:* Ayunan rotasi sumbu Z ($\pm 6^\circ$) + pantulan vertikal ritmis.
   * *Attack:* Kemiringan maju cepat + *slash arc* geometris bercahaya emissive.
   * *Hit Feedback:* Uniform shader `uFlashAmount` memutihkan sprite selama `80ms` saat terkena serangan.

*Kontrak Modular:* Seluruh pemuatan sprite wajib melewati interface `SpriteAtlasProvider` agar di masa depan sprite prosedural dapat diganti dengan sprite sheet eksternal tanpa mengubah kode simulasi.

---

## 4. Visualisasi Combat & Game Feel

* **Telegraph Musuh:** Sebelum *Crypt Stalker* menerjang atau *Ash Acolyte* menembak, tampilkan *decal* lingkaran/garis merah `#E03A4E` di lantai 3D yang mengisi (*fill progress*) sesuai sisa waktu ancang-ancang.
* **Dash & i-Frames:** Meninggalkan 2–3 *afterimage* siluet transparan berwarna `Rift Cyan` (`#4CE0D2`) di belakang pemain.
* **Floating Combat Text:** Dirender pada lapisan overlay ringan (atau instanced sprite), muncul ke atas dengan kurva easing cepat; warna putih gading untuk damage normal, emas untuk kritikal, dan merah untuk damage yang diterima pemain.

---

## 5. Sistem Desain UI (React + Tailwind CSS)

### 5.1. Tipografi
* **Judul & Nama Lokasi / Item:** Font Serif bernuansa fantasi klasik (`Cinzel`, fallback `Georgia, serif`) dengan *letter-spacing* sedikit lebar (`tracking-wider`).
* **Teks Deskripsi & Label:** Sans-serif bersih (`Inter`, fallback `system-ui, sans-serif`).
* **Angka Stat, HP, Damage & Timer:** Monospace atau `tabular-nums` (`JetBrains Mono`, fallback `monospace`) agar angka tidak bergeser saat berubah cepat.

### 5.2. Tata Letak HUD (Minimalis & Tidak Menghalangi Layar)
* **Pojok Kiri Atas:** Profil ringkas karakter (Nama, Level, Bar HP, Bar Stamina, dan slot *Consumable* cepat `[Q]`).
* **Pojok Kanan Atas:** Nama lokasi saat ini (*Sanctuary Outpost* atau *Shattered Crypt — Seed #XXXX*) + tombol ikon kecil untuk Inventory `[Tab]`, Build `[B]` (hanya di Hub), dan Menu Akun/Logout.
* **Tengah Bawah (Kontekstual):** Prompt interaksi tipis `[E] Open Chest` / `[E] Enter Shattered Crypt` hanya muncul saat pemain berada dalam radius objek.
* **Pojok Kanan Bawah:** Toast notifikasi bertumpuk untuk perolehan item dan status Auto-Save (ikon kecil berputar singkat lalu centang halus).

### 5.3. Larangan Desain UI (Anti-Generic Guardrails)
* **Dilarang** menggunakan gradien neon mencolok (ungu/biru SaaS), sudut membulat berlebihan (`rounded-3xl`), atau bayangan berwarna neon pada panel UI. Gunakan sudut tajam/sedikit tumpul (`rounded-sm` atau `rounded`) dengan garis tepi tipis bergaya bingkai RPG klasik.
* **Dilarang** merender elemen UI, tooltip, atau menu autentikasi di dalam canvas Three.js; seluruh antarmuka wajib menggunakan DOM React + Tailwind di atas canvas.