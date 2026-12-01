# Kingdoms of Ruin — Product Requirements Document (PRD)

**Versi:** 2.0 (MVP v0.1 Vertical Slice)  
**Genre:** HD-2D Action Roguelike & Settlement Builder  
**Platform Target:** Desktop Web Browser Modern (Akselerasi GPU WebGL2/WebGPU, Kontrol Keyboard + Mouse)  
**Estetika:** Dark Atmospheric Fantasy HD-2D (Sprite 2D prosedural tajam di atas lingkungan 3D dengan pencahayaan dinamis, bayangan real-time, dan Tilt-Shift Depth of Field)

---

## 1. Visi Produk

*Kingdoms of Ruin* adalah game web HD-2D yang memadukan ketegangan eksplorasi dungeon roguelike real-time dengan progres jangka panjang membangun kembali pemukiman di dunia yang hancur akibat bencana magis (*The Shattering*).

Berbeda dari iterasi sebelumnya yang melebar ke puluhan sistem sebelum inti permainan selesai, **MVP v0.1** difokuskan pada satu **Vertical Slice** yang padat, responsif, dan dapat dimainkan dari awal hingga akhir dalam satu siklus penuh, lengkap dengan autentikasi akun dan penyimpanan cloud sebagai fondasi multiplayer di masa depan.

---

## 2. Core Gameplay Loop (MVP v0.1)

```text
[1. Login / Load Cloud Save]
             │
             ▼
[2. Hub Pemukiman (Safe Zone)]
   • Pulih di Rift Bonfire
   • Bangun / Upgrade Struktur & Craft Gear
             │
             ▼ (Masuk Portal)
[3. Dungeon Prosedural: Shattered Crypt]
   • Eksplorasi ruangan berbasis seed deterministik
   • Combat real-time (Melee, Dash, i-frames)
   • Kumpulkan material & loot dari musuh / peti
             │
      ┌──────┴──────┐
      ▼             ▼
[4A. Ekstraksi]  [4B. Gugur]
• Bawa 100% loot • Kembali ke Hub
• Bonus XP run   • Kehilangan 75% material run
      │             │
      └──────┬──────┘
             ▼
[5. Auto-Save ke Server & Progres Permanen]
```

---

## 3. Spesifikasi Fitur MVP v0.1

### 3.1. Autentikasi Akun & Cloud Save
* **Registrasi & Login:** Pengguna dapat membuat akun baru dan masuk menggunakan email serta password.
* **Manajemen Karakter:** Setiap akun memiliki 1 karakter aktif pada MVP v0.1 (pembuatan nama karakter saat pertama kali masuk).
* **Penyimpanan Persisten:** Seluruh progres (level karakter, inventory, equipment terpasang, status bangunan pemukiman, dan riwayat run) tersimpan di server PostgreSQL.
* **Pemicu Auto-Save:** Sinkronisasi otomatis terjadi saat pemain menyelesaikan ekstraksi dungeon, gugur, membangun/meng-upgrade struktur, atau melakukan crafting.

### 3.2. Karakter, Kontrol & Combat Real-Time
* **Kontrol Utama:**
  * `W A S D`: Pergerakan 8-arah relatif terhadap kamera perspektif.
  * `Mouse Cursor`: Arah bidik serangan dan orientasi karakter.
  * `Left Click`: Serangan melee kombo 3-tahap dengan *arc* hitbox.
  * `Space` / `Shift`: *Dash* cepat ke arah gerak dengan *invulnerability frames* (i-frames) dan konsumsi Stamina.
  * `E`: Interaksi kontekstual (buka peti, gunakan Rift Bonfire, akses Workbench/Plot, masuk portal).
  * `Q`: Gunakan *Consumable* cepat (misalnya Healing Salve).
  * `Tab` / `I`: Buka/tutup panel Inventory & Equipment.
  * `B`: Buka/tutup panel Bangunan saat berada di Hub Pemukiman.
* **Statistik Dasar & Turunan:**
  * Atribut inti: `Vitality`, `Strength`, `Agility`.
  * Stat turunan: `Max HP`, `Max Stamina`, `Attack Power`, `Defense`, `Move Speed`.
* **Game Feel (Wajib Ada di MVP):**
  * *Hit-stop* singkat (40–60ms) saat serangan mengenai musuh.
  * *Screen shake* halus saat terkena damage atau serangan berat.
  * *Flash* putih/merah pada sprite saat menerima damage dan teks damage melayang (*floating combat text*).

### 3.3. Dungeon Prosedural (*Shattered Crypt*)
* **Bioma Tunggal:** *Shattered Crypt* (reruntuhan batu gelap dingin, lantai berlumut, obor dinding amber, dan kabut tipis).
* **Generasi Deterministik:** Tata letak dungeon dihasilkan dari `seed` numerik yang dibentuk/dicatat server saat run dimulai, terdiri dari:
  * 1 Ruang Awal (*Entrance*).
  * 4–6 Ruang Pertempuran & Eksplorasi yang saling terhubung koridor.
  * 1 Ruang Harta (*Treasure Room*) berisi peti loot.
  * 1 Ruang Ekstraksi (*Rift Exit*) yang dijaga musuh elit atau gelombang musuh terakhir.
* **Arketipe Musuh (2 Tipe Inti):**
  1. **Crypt Stalker (Melee Rusher):** Bergerak cepat mendekati pemain, berhenti sejenak dengan animasi/indikator *telegraph* merah sebelum menerjang.
  2. **Ash Acolyte (Ranged Caster):** Menjaga jarak, mengisi energi dengan *telegraph* cahaya amber, lalu menembakkan proyektil lambat yang bisa dihindari dengan *dash*.

### 3.4. Aturan Risiko Ekstraksi & Kematian
* **Ekstraksi Berhasil:** Pemain berinteraksi dengan *Rift Exit* setelah ruangan aman. Seluruh item dan material yang dikumpulkan selama run dipindahkan permanen ke penyimpanan utama di server.
* **Gugur di Dungeon (`HP <= 0`):** Run langsung berakhir. Pemain dibangkitkan di *Rift Bonfire* Hub Pemukiman. Pemain tetap menyimpan **25%** material dasar (dibulatkan ke bawah) yang didapat selama run, sedangkan sisa material dan loot non-permanen hangus. Equipment yang sudah terpasang sebelum masuk dungeon **tidak hilang**.

### 3.5. Hub Pemukiman Persisten (*Sanctuary Outpost*)
Area 3D kecil dan aman yang menjadi markas pemain dengan **3 elemen fungsional utama**:
1. **Rift Bonfire & Portal:**
   * Memulihkan HP dan Stamina penuh secara otomatis di sekitar api unggun.
   * Menjadi titik interaksi untuk memulai run baru ke *Shattered Crypt*.
2. **Workbench & Storage:**
   * Akses penyimpanan material dan *crafting* dasar (minimal 3 resep: *Iron Blade*, *Traveler Cloak*, dan *Healing Salve*).
3. **Build Plots (2 Lahan Bangunan):**
   * **Lumber Mill (Lv. 1–3):** Menghasilkan pasokan `Timber` tambahan setiap kali pemain menyelesaikan 1 run dungeon.
   * **Herb Garden (Lv. 1–3):** Menghasilkan `Ashen Herb` (bahan *Healing Salve*) dan memberikan bonus `+Max HP` pasif bagi karakter.

### 3.6. Sistem Item & Inventory Minimalis
* **Kategori Item:** `Material`, `Weapon`, `Armor`, `Consumable`.
* **Daftar Material Inti MVP:** `Timber`, `Ruin Stone`, `Iron Shard`, `Ashen Herb`.
* **Slot Equipment MVP:** `Weapon` (1 slot) dan `Armor` (1 slot).
* **Validasi Server:** Seluruh penambahan loot hasil ekstraksi, pengurangan bahan bangunan, dan hasil crafting divalidasi oleh backend.

---

## 4. Non-Goals (Dilarang Dikerjakan di MVP v0.1)

Untuk mencegah kebocoran scope, fitur-fitur berikut **secara eksplisit dikeluarkan** dari MVP v0.1 dan baru boleh dirancang setelah seluruh Acceptance Criteria terpenuhi:

* Multiplayer real-time, WebSocket sync, Redis, matchmaking, chat global, dan sistem guild.
* Sistem faksi, reputasi, diplomasi, dan perang antar kerajaan.
* Ekonomi dinamis (*supply-demand*) dan rute perdagangan regional.
* Simulasi NPC mandiri (kebutuhan makan, tidur, jadwal harian) dan sistem Companion/Party.
* Peta dunia terbuka (*open world map*) dan bioma tambahan di luar *Shattered Crypt*.
* Sistem Quest bercabang dan *Skill Tree* kompleks.
* Dukungan kontrol sentuh (*mobile browser*) dan optimasi perangkat tanpa GPU memadai.

---

## 5. Acceptance Criteria (Definition of Done MVP v0.1)

MVP v0.1 dinyatakan selesai jika seluruh skenario berikut berjalan mulus tanpa error konsol maupun kebocoran data:

1. **Alur Akun:** Pemain dapat mendaftar, login, refresh browser tanpa kehilangan sesi, dan logout dengan aman.
2. **Alur Visual:** Scene Hub dan Dungeon tampil stabil di **60 FPS** pada desktop browser modern dengan pencahayaan dinamis, bayangan real-time, sprite 2D tajam ber-normal map, dan efek post-processing HD-2D.
3. **Alur Dungeon & Combat:** Pemain dapat masuk *Shattered Crypt*, bertarung melawan *Crypt Stalker* dan *Ash Acolyte*, menghindari serangan dengan *dash*, membuka peti, dan melakukan ekstraksi.
4. **Alur Risiko:** Saat HP mencapai 0 di dungeon, pemain kembali ke Hub dengan penalti kehilangan 75% material run secara akurat di sisi server.
5. **Alur Settlement & Persistensi:** Pemain dapat menggunakan material hasil dungeon untuk membangun/meng-upgrade *Lumber Mill* atau *Herb Garden* serta membuat item di *Workbench*, lalu saat login ulang seluruh perubahan tetap utuh.