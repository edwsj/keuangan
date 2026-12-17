# Keuangan – Catatan Keuangan Pribadi (PWA)

Aplikasi pencatat keuangan pribadi yang berjalan sepenuhnya offline di browser dan bisa di-install seperti aplikasi di Android.
Dibuat dengan HTML, JavaScript (tanpa framework) dan SQLite (sql.js / WebAssembly).

**Alamat aplikasi:** https://edwsj.github.io/keuangan/

**Data tetap di perangkat.** Database disimpan di IndexedDB milik browser. GitHub Pages hanya menyimpan file program; data Anda tidak pernah diunggah ke mana pun.

## Ringkasan fitur

| Fitur | Fungsi utama | Lokasi di aplikasi |
|---|---|---|
| Beranda | Ringkasan kondisi keuangan periode ini dalam satu layar | Menu bawah **Beranda** |
| Transaksi | Mencatat pengeluaran, pemasukan, transfer, dan penyesuaian saldo | Tombol **＋** di tengah menu bawah |
| Riwayat | Melihat, menyaring, dan mencari transaksi per periode | Menu bawah **Riwayat** |
| Kalender pengeluaran | Melihat pengeluaran per hari dalam bentuk kalender | **Riwayat → 📅** |
| Akun | Mengelola dompet, rekening bank, dompet digital, kartu kredit, investasi | **Lainnya → Akun** |
| Kartu kredit | Limit & sisa limit (termasuk limit gabungan), tagihan per siklus, pengingat jatuh tempo, cicilan | Halaman akun Kartu Kredit |
| Kategori | Mengelompokkan pemasukan dan pengeluaran (2 tingkat) | **Lainnya → Kategori** |
| Tag | Label bebas lintas kategori, mis. satu liburan atau proyek | Formulir transaksi; **Lainnya → Tag** |
| Anggaran | Membatasi pengeluaran per kategori atau secara keseluruhan | **Lainnya → Anggaran** |
| Transaksi rutin | Menjadwalkan gaji, tagihan, langganan, dan cicilan | **Lainnya → Transaksi rutin** |
| Target tabungan | Menetapkan target menabung dan memantau progresnya | **Lainnya → Target tabungan** |
| Laporan | Grafik dan tabel analisis keuangan, ekspor CSV | Menu bawah **Laporan** |
| Cadangan & Pemulihan | Mengunduh dan memulihkan seluruh data | **Lainnya → Cadangan & Pemulihan** |
| Pengaturan | Tema terang/gelap, tanggal awal periode, pengingat cadangan, hapus semua data | **Lainnya → Pengaturan** |
| Kunci aplikasi | PIN dan sidik jari untuk menjaga privasi | **Lainnya → Kunci aplikasi** |

## Penjelasan fitur

### Beranda (dashboard)

Fungsi utama: melihat kondisi keuangan secara cepat tanpa membuka banyak halaman.

- **Total saldo** semua akun yang dihitung di total. Tombol **Sembunyikan** menutup semua nominal, berguna saat ada orang lain di dekat Anda.
- **Pemasukan, pengeluaran, dan selisih** periode berjalan.
- **Rata-rata harian dan perkiraan** pengeluaran sampai akhir periode, plus perbandingan dengan titik yang sama di periode lalu (misalnya "▲ 12% lebih banyak").
- **Kartu kredit:** tagihan yang jatuh tempo dalam 7 hari atau terlambat, dan cicilan di tagihan berikutnya.
- **Akan datang (7 hari):** transaksi rutin yang jatuh tempo, siap dikonfirmasi.
- **Anggaran:** 4 anggaran dengan pemakaian tertinggi.
- **Target tabungan:** 3 target yang belum tercapai.
- **Kartu akun**, **pengeluaran terbesar** per kategori, dan **transaksi terakhir**.
- **Pengingat cadangan** muncul bila sudah lama tidak membuat cadangan.

### Transaksi

Fungsi utama: mencatat setiap pergerakan uang. Ada empat jenis:

- **Pengeluaran:** uang keluar dari akun, wajib memilih kategori.
- **Pemasukan:** uang masuk ke akun, wajib memilih kategori.
- **Transfer:** memindahkan uang antar akun sendiri (misalnya tarik tunai dari BCA ke Tunai). Tidak dihitung sebagai pemasukan/pengeluaran, kecuali **biaya transfer** (opsional) yang dihitung sebagai pengeluaran.
- **Penyesuaian:** koreksi saldo agar sama dengan saldo sebenarnya. Tidak dihitung sebagai pemasukan/pengeluaran.

Setiap transaksi punya tanggal, catatan, dan **tag** opsional. Ketuk transaksi mana pun untuk mengubah atau menghapusnya. Aplikasi mengingat akun terakhir yang dipakai.

**Salin (duplikat):** buka transaksi lama lalu ketuk **📄 Salin**. Formulir baru terisi dengan jenis, jumlah, akun, kategori, catatan, dan tag yang sama, dengan tanggal hari ini. Ubah seperlunya (misalnya jumlahnya) lalu simpan; transaksi aslinya tidak berubah.

### Riwayat

Fungsi utama: menelusuri transaksi lama.

- Pindah periode dengan tombol ‹ ›.
- Saring berdasarkan **jenis**, **akun**, dan **tag**, atau **cari** berdasarkan catatan, kategori, nama akun, atau tag.
- Total pemasukan, pengeluaran, dan selisih dari hasil saringan.
- Transaksi dikelompokkan per hari dengan selisih harian.
- Tombol **📅** di kanan atas membuka **Kalender pengeluaran**.

### Kalender pengeluaran

Fungsi utama: melihat pola pengeluaran harian sekilas, misalnya hari-hari boros atau akhir pekan.

- Satu periode ditampilkan sebagai kalender (Senin–Minggu), mengikuti **tanggal awal periode**.
- Setiap tanggal menampilkan total pengeluarannya. Warna kotak makin gelap bila pengeluaran makin besar dibanding hari lain di periode itu (keterangan **Sedikit → Banyak** di bawah kalender). Biaya transfer ikut dihitung.
- Ringkasan: total pengeluaran, rata-rata per hari, jumlah **hari tanpa pengeluaran**, dan **hari terboros**.
- Ketuk tanggal untuk melihat transaksinya; ketuk transaksi untuk mengubahnya. Pindah periode dengan tombol ‹ ›.

### Akun

Fungsi utama: mencatat di mana uang Anda berada.

- Jenis akun: **Tunai, Bank, Dompet Digital, Kartu Kredit, Investasi, Lainnya**.
- **Saldo awal**, ikon, dan warna. Untuk kartu kredit, isi hutang sebagai angka negatif.
- **Hitung di total saldo:** matikan untuk akun yang tidak ingin dijumlahkan (misalnya uang titipan).
- **Arsipkan** akun yang sudah tidak dipakai tanpa menghapus riwayatnya.
- **Sesuaikan saldo:** isi saldo sebenarnya (misalnya dari aplikasi bank), selisihnya dicatat otomatis sebagai penyesuaian.
- Halaman detail akun menampilkan saldo dan semua transaksi akun tersebut.
- Akun yang sudah punya transaksi, transaksi rutin, atau target tabungan tidak bisa dihapus (gunakan arsip).

### Kartu kredit

Fungsi utama: memantau limit, tagihan per siklus, jatuh tempo, dan cicilan kartu kredit.

- **Pengaturan kartu** (✏️ di halaman akun berjenis Kartu Kredit): **limit kredit**, **tanggal cetak tagihan**, dan **tanggal jatuh tempo** (lihat lembar tagihan kartu). Semuanya opsional.
- **Saldo kartu** = hutang ke bank (angka negatif). Belanja dicatat sebagai **pengeluaran** dari kartu; pembayaran tagihan dicatat sebagai **transfer** dari rekening ke kartu.
- **Limit:** limit, terpakai, **sisa limit**, dan persentase pemakaian (kuning mulai 80%, merah bila terlampaui). Sisa pokok cicilan ikut mengurangi limit, seperti di bank.
- **Limit gabungan** (beberapa kartu dari bank yang sama memakai satu limit, tagihan tetap per kartu): isi total limit di **kartu induk**, lalu di kartu lain pilih **Limit gabungan dengan → kartu induk**. Di kartu anggota, kolom limit menjadi **batas kartu ini** (opsional), mis. total 20 jt dan kartu B maksimal 8 jt.
  - Sisa limit kartu induk = limit gabungan − terpakai semua kartu.
  - Sisa limit kartu anggota = yang lebih kecil antara sisa batas kartunya dan sisa limit gabungan.
  - Halaman kartu menampilkan rincian pemakaian per kartu. Bila kartu induk diarsipkan atau dihapus, kartu anggota kembali memakai limitnya sendiri.
- **Tagihan** (perlu tanggal cetak): periode tagihan terakhir, total tagihan, sudah dibayar, **sisa tagihan**, jatuh tempo, dan statusnya (Lunas / X hari lagi / Terlambat). Tombol **💸 Bayar tagihan** membuka formulir transfer yang sudah terisi sisa tagihan.
  - Total tagihan = hutang pada tanggal cetak, dikurangi sisa pokok cicilan yang belum ditagih.
  - Sudah dibayar = transfer masuk dan pengembalian dana ke kartu setelah tanggal cetak.
- **Pengingat di Beranda:** kartu **Kartu kredit** muncul bila sisa tagihan jatuh tempo dalam 7 hari atau sudah terlambat, beserta total cicilan di tagihan berikutnya.

**Cicilan**

- Saat mencatat (atau mengubah) pengeluaran dari kartu kredit, pilih **💳 Cicilan**: 3/6/12/18/24/36 bulan, lalu **tagihan tempat cicilan pertama masuk** (bawaan: tagihan bulan pembelian, menurut tanggal cetak).
- Cicilan per bulan = total transaksi ÷ tenor (selisih pembulatan masuk ke cicilan terakhir). Bila ada bunga/biaya, masukkan ke total transaksinya.
- **Pengeluaran tetap dicatat penuh** di tanggal pembelian (laporan dan anggaran bulan itu). Cicilan hanya mengatur berapa yang masuk ke setiap tagihan.
- Halaman kartu menampilkan **Cicilan aktif** (cicilan ke-berapa, nominal per bulan, sisa pokok) dan **Cicilan selesai**. Ketuk untuk melihat jadwal lengkap per bulan, **pelunasan dipercepat** (sisa pokok masuk ke tagihan berikutnya), membatalkan pelunasan, atau **membatalkan cicilan** (transaksi dianggap dibayar penuh).
- Transaksi cicilan ditandai **💳 Cicilan N×** di daftar transaksi.

### Kategori

Fungsi utama: mengelompokkan transaksi agar laporan dan anggaran bermakna.

- Dua tingkat: **kategori → subkategori**, terpisah untuk pemasukan dan pengeluaran.
- Sudah tersedia kategori bawaan (Makan & Minum, Transportasi, Tempat Tinggal, Gaji, dan lain-lain) yang bisa diubah.
- Ikon dan warna bisa dipilih. Kategori yang tidak dipakai bisa diarsipkan atau dihapus (yang sudah dipakai transaksi hanya bisa diarsipkan).

### Tag

Fungsi utama: mengelompokkan transaksi yang kategorinya berbeda-beda, misalnya semua biaya **#liburan-bali** (hotel, makan, bensin, oleh-oleh) atau **#renovasi**.

- Ketik tag di kolom **Tag** pada formulir transaksi, lalu tekan Enter atau koma. Satu transaksi boleh punya beberapa tag. Tag yang pernah dipakai muncul sebagai saran untuk diketuk.
- Huruf besar/kecil dianggap sama ("liburan bali" = "Liburan Bali"); tanda # di depan diabaikan.
- Tag tampil di bawah setiap transaksi pada daftar.
- **Lainnya → Tag:** daftar semua tag dengan jumlah transaksinya. Ketuk tag untuk melihat laporannya, melihatnya di Riwayat, **mengganti nama**, atau **menghapus** (transaksinya tetap ada). Mengganti nama menjadi nama tag lain akan **menggabungkan** keduanya.
- Laporan **Per tag** menampilkan total pengeluaran, pemasukan, dan **selisihnya** (pemasukan − pengeluaran), rincian per kategori, dan daftar transaksinya.

### Anggaran

Fungsi utama: mengendalikan pengeluaran agar tidak melebihi batas.

- Batas per **kategori utama** (pengeluaran di subkategori ikut dihitung), plus anggaran **Semua pengeluaran** opsional.
- Berulang otomatis setiap periode.
- **Bawa sisa anggaran** ke periode berikutnya (opsional).
- Indikator menunjukkan persen terpakai, sisa, dan jatah per hari. Warna berubah kuning di 80% dan merah bila terlampaui.
- Bisa melihat anggaran periode-periode sebelumnya.

### Transaksi rutin

Fungsi utama: tidak lupa mencatat transaksi yang berulang.

- Untuk pengeluaran, pemasukan, atau transfer.
- Jadwal **setiap N hari / minggu / bulan / tahun**, dengan tanggal akhir opsional. Jadwal bulanan menjaga tanggalnya (tanggal 31 jatuh di hari terakhir bulan yang lebih pendek).
- **Catat otomatis:** langsung dicatat saat aplikasi dibuka pada atau setelah tanggalnya. Cocok untuk gaji atau cicilan tetap.
- **Konfirmasi manual:** muncul di Beranda untuk **Catat sekarang** (jumlah bisa diubah) atau **Lewati**. Cocok untuk tagihan yang berubah-ubah seperti listrik.
- Bisa dijeda atau dihapus; transaksi yang sudah tercatat tetap tersimpan.

### Target tabungan

Fungsi utama: menabung dengan tujuan yang jelas.

- Isi **jumlah target** dan **tanggal target** (opsional). Aplikasi menghitung berapa yang perlu ditabung per bulan dan memberi peringatan bila tanggal target terlewat.
- Dua cara melacak progres:
  - **Saldo akun:** progres mengikuti saldo akun tertentu (cocok untuk rekening tabungan khusus).
  - **Catatan manual:** tombol **Tambah dana** / **Ambil**. Hanya mencatat progres target, saldo akun tidak berubah.
- Target yang sudah tercapai ditandai 🎉 dan bisa diarsipkan.

### Laporan

Fungsi utama: memahami pola keuangan dari waktu ke waktu. Semua grafik punya tooltip dan tombol **Tampilkan tabel** untuk angka persisnya.

- **Arus kas:** pemasukan vs pengeluaran per periode (3/6/12 periode), rata-rata, total ditabung, dan rasio tabungan.
- **Pengeluaran per kategori:** porsi tiap kategori dan perubahannya dibanding rentang sebelumnya; ketuk kategori untuk melihat subkategori. Tersedia juga untuk pemasukan.
- **Tren kategori:** satu kategori dari periode ke periode dengan garis rata-rata.
- **Anggaran vs realisasi:** hasil setiap anggaran di periode mana pun.
- **Per tag:** total pengeluaran, pemasukan, dan selisih untuk satu tag, rincian kategori, dan daftar transaksi; bisa untuk semua waktu atau rentang tertentu.
- **Mutasi rekening:** saldo awal, uang masuk, uang keluar, saldo akhir, dan saldo berjalan per transaksi untuk satu akun.
- **Kekayaan bersih:** total saldo akhir periode, aset, dan hutang dari waktu ke waktu.
- **Ekspor CSV:** transaksi untuk Excel / Google Sheets (termasuk kolom tag), pemisah koma atau titik koma. Pengeluaran bernilai negatif sehingga SUM langsung menghasilkan selisih.

Pilihan rentang: periode ini, periode lalu, 3/6/12 periode terakhir, tahun ini, tahun lalu.

### Cadangan & Pemulihan

Fungsi utama: menjaga data agar tidak hilang dan memindahkan data ke HP baru.

- **Unduh cadangan:** seluruh database diunduh sebagai satu file `keuangan-cadangan-TTTTBBHH-JJMM.sqlite` ke folder Download.
- **Pulihkan:** pilih file cadangan; aplikasi memeriksa keaslian dan keutuhan file sebelum mengganti data. Cadangan dari versi lama otomatis di-upgrade.
- Menampilkan waktu cadangan terakhir, jumlah transaksi, ukuran database, dan apakah penyimpanan terlindung dari pembersihan otomatis browser.

### Pengaturan

- **Tampilan:** pilih **☀️ Terang** atau **🌙 Gelap**. Langsung berlaku dan tersimpan di perangkat ini; tidak mengikuti pengaturan HP.
- **Tanggal awal periode:** isi dengan tanggal gajian (misalnya 25) agar "bulan ini" dihitung dari gajian ke gajian. Berlaku untuk Beranda, Riwayat, Anggaran, dan Laporan.
- **Pengingat cadangan:** mati, atau setiap 3 hari / minggu / 2 minggu / bulan.
- **Hapus semua data** (dengan konfirmasi dua kali).

### Kunci aplikasi

Fungsi utama: mencegah orang lain yang memegang HP Anda melihat data keuangan.

- PIN **4 atau 6 digit**. PIN yang mudah ditebak (1111, 1234, dan sejenisnya) ditolak. PIN hanya disimpan sebagai hash (PBKDF2-SHA256 dengan salt), bukan angka aslinya.
- Terkunci **langsung** atau **setelah 1 / 5 / 15 menit** aplikasi ditinggal.
- Setelah 5 kali salah, harus menunggu 30 detik; waktu tunggu berlipat setiap kali salah lagi (maksimal 15 menit).
- **Sidik jari / wajah** opsional, memakai sensor HP (WebAuthn). PIN tetap bisa dipakai sebagai cadangan.
- Catatan penting:
  - Kunci hanya menyembunyikan tampilan. Database dan file cadangan **tidak dienkripsi**.
  - PIN tidak bisa dipulihkan. **Lupa PIN?** menghapus semua data di perangkat, lalu Anda memulihkan dari cadangan. Cadangan memakai PIN yang berlaku saat cadangan dibuat.

### Lain-lain

- **Offline penuh:** setelah dibuka pertama kali, aplikasi berjalan tanpa internet.
- **Bisa di-install** ke layar utama Android seperti aplikasi biasa.
- **Pembaruan otomatis:** bila ada versi baru, muncul bar **Versi baru tersedia → Muat ulang**.
- **Mode terang/gelap** dipilih sendiri di Pengaturan (bawaan: terang).
- Satu mata uang (Rupiah), format angka Indonesia (Rp 1.250.000; ringkas: rb / jt / M).
- Tombol **Kembali** di Android menutup formulir yang sedang terbuka.

## Menjalankan di komputer

```powershell
node tools/serve.js 5173
```

Lalu buka http://localhost:5173.

## Publikasi ke GitHub Pages

1. Buat repository GitHub baru, misalnya `keuangan`. Boleh publik, karena isinya hanya kode tanpa data.
2. Push folder ini ke branch `main`.
3. Di GitHub, buka **Settings → Pages → Build and deployment**, pilih **Source: Deploy from a branch**, **Branch: main / (root)**, lalu klik **Save**.
4. Sekitar satu menit kemudian aplikasi tersedia di `https://<username>.github.io/keuangan/`.

### Install di Android

1. Buka alamat aplikasi di **Chrome**.
2. Ketuk menu **⋮ → Instal aplikasi** (atau **Tambahkan ke Layar utama**).
3. Buka dari ikon di layar utama. Setelah dimuat pertama kali, aplikasi bisa dipakai tanpa internet.

### Penting

- **Jangan ganti nama repository atau alamatnya.** Data terikat ke alamat situs. Jika terpaksa, buat cadangan dulu lalu pulihkan di alamat yang baru.
- Menghapus data situs Chrome atau meng-uninstall Chrome akan menghapus data. **Rutinlah membuat cadangan** dan simpan salinannya di luar HP (misalnya Google Drive).
- Ganti HP: buat cadangan di HP lama, lalu pulihkan di HP baru.
- Data tidak tersinkron antar perangkat; setiap perangkat punya datanya sendiri.

## Merilis pembaruan

Setelah mengubah file apa pun, naikkan `CACHE` di `sw.js` dan `APP_VERSION` di `js/config.js`, lalu push.
Aplikasi yang sudah ter-install akan menampilkan *"Versi baru tersedia → Muat ulang"*.
Jika menambah file baru, tambahkan juga ke daftar `FILES` di `sw.js`.

Perubahan struktur database ditulis di `MIGRATIONS` pada `js/db.js` sebagai **entri baru**. Jangan pernah mengubah entri lama, agar data yang ada dan cadangan lama tetap bisa di-upgrade otomatis.

## Struktur folder

```
index.html              Kerangka aplikasi
manifest.webmanifest    Manifest PWA
sw.js                   Service worker (cache offline)
css/app.css             Tampilan (terang & gelap)
js/app.js               Router & proses awal
js/config.js            Nomor versi aplikasi
js/db.js                SQLite + IndexedDB, skema, migrasi, cadangan/pemulihan
js/repo.js              Akses data & ringkasan
js/ui.js                Format angka/tanggal, formulir, dialog, notifikasi
js/plan.js              Anggaran & jadwal transaksi rutin
js/goals.js             Target tabungan
js/credit.js            Kartu kredit: siklus tagihan, limit, jadwal cicilan
js/tags.js              Tag: daftar, ganti nama/gabung, hapus, laporan per tag
js/theme.js             Tema terang/gelap (dimuat sebelum tampilan agar tidak berkedip)
js/lock.js              Kunci aplikasi: hash PIN, papan PIN, layar kunci, sidik jari
js/reports.js           Query laporan
js/charts.js            Grafik kolom/garis SVG dengan tooltip + tampilan tabel
js/views/*.js           Halaman (beranda, riwayat, kalender, akun, kategori, tag, anggaran, transaksi rutin, laporan, target, keamanan, lainnya) dan formulir transaksi
js/vendor/              sql.js 1.17.0 (MIT)
tools/                  Server lokal dan pembuat ikon (tidak diperlukan di HP)
```
