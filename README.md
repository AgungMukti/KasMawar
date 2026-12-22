# KasMawar

Aplikasi kas warga berbasis React dan Vite. Semua halaman warga dan admin berada di satu halaman.

## Jalankan di komputer

```bash
npm install
npm run dev
```

Buka alamat lokal yang ditampilkan Vite, biasanya `http://localhost:5173`.

Login admin dijalankan oleh endpoint server. Untuk lokal, gunakan `vercel dev` setelah memasang Vercel CLI dan mengisi variabel lingkungan yang dijelaskan di bawah.

## Deploy ke Vercel

1. Simpan proyek ini di repository Git (GitHub, GitLab, atau Bitbucket).
2. Di Vercel, pilih **Add New → Project**, lalu impor repository tersebut.
3. Biarkan framework terdeteksi sebagai Vite. Konfigurasi build sudah disediakan di `vercel.json`: perintah `npm run build` dan folder hasil `dist`.
4. Pilih **Deploy**. Setiap push ke branch yang terhubung akan memicu deployment baru.

Atur variabel berikut di **Project Settings → Environment Variables** pada Vercel untuk Production (dan Preview jika diperlukan):

- `ADMIN_USERNAME`: nama pengguna admin.
- `ADMIN_PASSWORD`: password admin yang baru dan kuat. Jangan gunakan lagi password yang pernah ditulis di kode atau dikirim ke Git.
- `SESSION_SECRET`: rahasia acak minimal 32 karakter untuk menandatangani sesi.

Simpan variabel, lalu lakukan redeploy agar tersedia di Function. `vercel.json` mengarahkan permintaan halaman ke `index.html`, sementara `/api/auth` dilayani oleh Vercel Function.

## Catatan penyimpanan

Login admin diverifikasi di Vercel Function dan memakai cookie sesi `HttpOnly` yang berumur delapan jam. Catatan kas dan saldo awal masih disimpan di `localStorage` browser, sehingga belum tersinkron antarwarga/perangkat. Pindahkan data kas ke database dan lindungi operasi baca/tulis dengan sesi server sebelum menggunakan data bersama.
