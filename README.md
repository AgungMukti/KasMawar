# KasMawar

Aplikasi kas warga berbasis React dan Vite. Semua halaman warga dan admin berada di satu halaman.

## Jalankan di komputer

```bash
npm install
npm run dev
```

Buka alamat lokal yang ditampilkan Vite, biasanya `http://localhost:5173`.

Login demo: `rtmawar` / `ganti123`.

## Deploy ke Vercel

1. Simpan proyek ini di repository Git (GitHub, GitLab, atau Bitbucket).
2. Di Vercel, pilih **Add New → Project**, lalu impor repository tersebut.
3. Biarkan framework terdeteksi sebagai Vite. Konfigurasi build sudah disediakan di `vercel.json`: perintah `npm run build` dan folder hasil `dist`.
4. Pilih **Deploy**. Setiap push ke branch yang terhubung akan memicu deployment baru.

Tidak ada environment variable yang diperlukan untuk versi ini. `vercel.json` juga mengarahkan permintaan halaman ke `index.html`, supaya aplikasi satu halaman tetap terbuka saat URL dimuat langsung.

## Catatan penyimpanan

Versi ini menyimpan transaksi di `localStorage` browser. Data hanya ada di browser/perangkat yang mencatatnya dan tidak dibagikan ke warga lain. Login demo (`rtmawar` / `ganti123`) berjalan di sisi browser dan bukan pengamanan untuk situs publik. Sebelum dipakai sungguhan di Vercel, sambungkan database dan autentikasi sisi server.
