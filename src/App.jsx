import React, { useEffect, useMemo, useRef, useState } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

const TYPES = { masuk: 'Pemasukan', keluar: 'Pengeluaran', barang: 'Pembelian barang' };
const STORAGE_KEY = 'kasmawar.transactions.v1';
const OPENING_BALANCE_KEY = 'kasmawar.openingBalance.v1';
const money = value => new Intl.NumberFormat('id-ID', {
  style: 'currency', currency: 'IDR', minimumFractionDigits: 0, maximumFractionDigits: 0,
}).format(value);
const dateToday = () => new Date().toLocaleDateString('sv-SE');
const onlyDigits = text => text.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 15);
const formatRibuan = digits => digits ? Number(digits).toLocaleString('id-ID') : '';

function readTransactions() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(saved) ? saved : [];
  }
  catch { return []; }
}

export default function App() {
  const [transactions, setTransactions] = useState([]);
  const [openingBalance, setOpeningBalance] = useState(0);
  const [openingBalanceInput, setOpeningBalanceInput] = useState('0');
  const [filter, setFilter] = useState('semua');
  const [searchTerm, setSearchTerm] = useState('');
  const [historyPage, setHistoryPage] = useState(1);
  const [admin, setAdmin] = useState(false);
  const [loggedIn, setLoggedIn] = useState(false);
  const [loginPending, setLoginPending] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [dataLoading, setDataLoading] = useState(true);
  const [legacyData, setLegacyData] = useState(null);
  const ledgerVersion = useRef(0);
  const transactionsRef = useRef(transactions);
  const openingBalanceRef = useRef(openingBalance);
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState({ type: 'masuk', date: dateToday(), description: '', qty: 1, amount: '', proof: '' });
  const [editingTransaction, setEditingTransaction] = useState(null);
  const [proofPreview, setProofPreview] = useState(null);
  const [proofProcessing, setProofProcessing] = useState(false);
  const [activities, setActivities] = useState([]);
  const [selectedActivity, setSelectedActivity] = useState(null);
  const [activityDetail, setActivityDetail] = useState(null);
  const [activityDetailLoading, setActivityDetailLoading] = useState(false);
  const [activityForm, setActivityForm] = useState({ title: '', date: dateToday(), description: '', attachments: [] });
  const [activityProcessing, setActivityProcessing] = useState(false);
  const [activitySaving, setActivitySaving] = useState(false);
  const [reportMonth, setReportMonth] = useState(() => dateToday().slice(0, 7));
  const [localTime, setLocalTime] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setLocalTime(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    fetch('/api/auth', { credentials: 'same-origin' })
      .then(response => response.ok ? response.json() : null)
      .then(result => setLoggedIn(Boolean(result?.authenticated)))
      .catch(() => setLoggedIn(false));
  }, []);

  useEffect(() => {
    let active = true;
    const refreshActivities = async () => {
      try {
        const response = await fetch('/api/activities', { credentials: 'same-origin', cache: 'no-store' });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Laporan kegiatan belum dapat dimuat.');
        if (active) setActivities(result.activities || []);
      } catch (error) {
        if (active && !activities.length) setNotice(error.message || 'Laporan kegiatan belum dapat dimuat.');
      }
    };
    refreshActivities();
    const interval = window.setInterval(refreshActivities, 30_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    if (dataLoading) return undefined;
    let active = true;
    let inFlight = false;
    const refresh = async () => {
      if (!active || inFlight || document.visibilityState !== 'visible') return;
      inFlight = true;
      const versionAtStart = ledgerVersion.current;
      try {
        const response = await fetch('/api/ledger', { credentials: 'same-origin', cache: 'no-store' });
        if (!response.ok) return;
        const state = await response.json();
        if (!active || versionAtStart !== ledgerVersion.current) return;
        if (state.transactions.length || state.openingBalance > 0) setLegacyData(null);

        if (JSON.stringify(transactionsRef.current) !== JSON.stringify(state.transactions)) {
          transactionsRef.current = state.transactions;
          setTransactions(state.transactions);
          localStorage.setItem(STORAGE_KEY, JSON.stringify(state.transactions));
        }
        if (openingBalanceRef.current !== state.openingBalance) {
          openingBalanceRef.current = state.openingBalance;
          setOpeningBalance(state.openingBalance);
          setOpeningBalanceInput(String(Math.round(state.openingBalance)));
          localStorage.setItem(OPENING_BALANCE_KEY, String(state.openingBalance));
        }
      } catch {
        // Keep the last loaded ledger visible if a background refresh briefly fails.
      } finally {
        inFlight = false;
      }
    };
    const interval = window.setInterval(refresh, 10_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [dataLoading]);

  useEffect(() => {
    fetch('/api/ledger', { credentials: 'same-origin' })
      .then(async response => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Data kas belum dapat dimuat.');
        return result;
      })
      .then(state => {
        if (state.transactions.length || state.openingBalance > 0) {
          setTransactions(state.transactions);
          setOpeningBalance(state.openingBalance);
          setOpeningBalanceInput(String(Math.round(state.openingBalance)));
          setLegacyData(null);
          localStorage.setItem(STORAGE_KEY, JSON.stringify(state.transactions));
          localStorage.setItem(OPENING_BALANCE_KEY, String(state.openingBalance));
          return;
        }

        const oldTransactions = readTransactions();
        const oldBalance = Number(localStorage.getItem(OPENING_BALANCE_KEY) || 0);
        setTransactions([]);
        setOpeningBalance(0);
        setOpeningBalanceInput('0');
        if (oldTransactions.length || oldBalance > 0) {
          setLegacyData({ transactions: oldTransactions, openingBalance: oldBalance });
        }
      })
      .catch(error => {
        setTransactions([]);
        setOpeningBalance(0);
        setOpeningBalanceInput('0');
        setNotice(error.message || 'Data kas belum dapat dimuat.');
      })
      .finally(() => setDataLoading(false));
  }, []);

  const totals = useMemo(() => {
    const result = { masuk: 0, keluar: 0, barang: 0 };
    transactions.forEach(item => { result[item.type] += Number(item.total); });
    return { ...result, saldo: openingBalance + result.masuk - result.keluar - result.barang };
  }, [transactions, openingBalance]);

  const monthlyReport = useMemo(() => {
    const monthTransactions = transactions
      .filter(item => item.date.slice(0, 7) === reportMonth)
      .sort((a, b) => a.date.localeCompare(b.date));
    const previousTransactions = transactions.filter(item => item.date.slice(0, 7) < reportMonth);
    const before = previousTransactions.reduce((balance, item) => {
      const value = Number(item.total);
      return balance + (item.type === 'masuk' ? value : -value);
    }, openingBalance);
    const sum = { masuk: 0, keluar: 0, barang: 0 };
    monthTransactions.forEach(item => { sum[item.type] += Number(item.total); });
    return {
      transactions: monthTransactions,
      opening: before,
      ...sum,
      closing: before + sum.masuk - sum.keluar - sum.barang,
    };
  }, [transactions, openingBalance, reportMonth]);

  const reportMonthLabel = reportMonth
    ? new Date(`${reportMonth}-01T12:00:00`).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })
    : '';

  async function exportMonthlyReport() {
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const formatAmount = value => `Rp. ${Number(value).toLocaleString('id-ID')}`;
    const logoResponse = await fetch('/logo-jakarta.png');
    const logoBlob = await logoResponse.blob();
    const logoData = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(logoBlob);
    });

    pdf.addImage(logoData, 'PNG', 18, 10, 21, 21);
    pdf.setTextColor(20, 20, 20);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(13);
    pdf.text('RUKUN TETANGGA 005 / 013', 108, 15, { align: 'center' });
    pdf.setFontSize(10);
    pdf.text('KELURAHAN BINTARO KECAMATAN PESANGGRAHAN', 108, 20, { align: 'center' });
    pdf.text('KOTA ADMINISTRASI JAKARTA SELATAN', 108, 25, { align: 'center' });
    pdf.setFont('helvetica', 'italic');
    pdf.setFontSize(8);
    pdf.text('Sekretariat: Jl. Mawar Dalam II No. 1  |  Telp. 081322210881  |  Kode Pos: 12330', 108, 30, { align: 'center' });
    pdf.setLineWidth(0.8);
    pdf.line(14, 35, 196, 35);

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.text('BUKU REGISTER PENGELUARAN UANG PENYELENGGARAAN TUGAS', 105, 44, { align: 'center' });
    pdf.text('DAN FUNGSI RUKUN TETANGGA DAN RUKUN WARGA', 105, 49, { align: 'center' });
    pdf.setFontSize(9);
    pdf.text(`BULAN                 : ${reportMonthLabel.toLocaleUpperCase('id-ID')}`, 33, 59);
    pdf.text('RT / RW                : 005 / 013', 33, 65);
    pdf.text('KELURAHAN          : BINTARO', 33, 71);

    const expenseTransactions = monthlyReport.transactions.filter(item => item.type !== 'masuk');
    const body = [
      ['I.', 'SALDO BULAN LALU', formatAmount(monthlyReport.opening), ''],
      ['II.', 'PENERIMAAN UANG PENYELENGGARAAN\nBULAN INI', formatAmount(monthlyReport.masuk), ''],
      ['', 'JUMLAH PENERIMAAN (Saldo + Penerimaan)', formatAmount(monthlyReport.opening + monthlyReport.masuk), ''],
      ['III.', 'PENGELUARAN', '', ''],
      ...expenseTransactions.map((item, index) => [
        String(index + 1),
        item.description,
        formatAmount(item.total),
        '',
      ]),
    ];
    for (let index = expenseTransactions.length; index < 10; index += 1) {
      body.push([String(index + 1), '', 'Rp. ...............', '']);
    }
    body.push(
      ['', 'JUMLAH PENGELUARAN', formatAmount(monthlyReport.keluar + monthlyReport.barang), ''],
      ['IV.', 'SISA UANG PENYELENGGARAAN', formatAmount(monthlyReport.closing), ''],
    );
    autoTable(pdf, {
      startY: 77,
      head: [['NO', 'KEGIATAN', 'JUMLAH', 'KETERANGAN']],
      body,
      theme: 'grid',
      margin: { left: 14, right: 14 },
      styles: { font: 'helvetica', fontSize: 8.5, textColor: [20, 20, 20], lineColor: [30, 30, 30], lineWidth: 0.25, cellPadding: 1.8, overflow: 'linebreak', minCellHeight: 6 },
      headStyles: { fontStyle: 'bold', halign: 'center', valign: 'middle', fillColor: [255, 255, 255], textColor: [20, 20, 20], lineWidth: 0.35 },
      columnStyles: { 0: { cellWidth: 10, halign: 'center' }, 1: { cellWidth: 101 }, 2: { cellWidth: 39 }, 3: { cellWidth: 32 } },
      didParseCell: data => {
        const firstCell = data.row.raw?.[0];
        if (data.section === 'body' && (['I.', 'II.', 'III.', 'IV.'].includes(firstCell) || data.row.raw?.[1]?.startsWith('JUMLAH'))) {
          data.cell.styles.fontStyle = 'bold';
        }
      },
      didDrawPage: () => {
        const pageCount = pdf.getNumberOfPages();
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(8);
        pdf.setTextColor(80, 80, 80);
        if (pageCount > 1) pdf.text(`Wali13 · RT 005/013  |  Halaman ${pageCount}`, 105, pdf.internal.pageSize.height - 7, { align: 'center' });
      },
    });

    let signatureY = pdf.lastAutoTable.finalY + 12;
    if (signatureY > 245) {
      pdf.addPage();
      signatureY = 25;
    }
    const todayLabel = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.text('Ketua RT 005', 57, signatureY, { align: 'center' });
    pdf.text(`Jakarta, ${todayLabel}`, 146, signatureY);
    pdf.text('Bendahara RT 005', 146, signatureY + 6);
    pdf.setFont('helvetica', 'bold');
    pdf.text('Amrullah, S.Pd', 57, signatureY + 29, { align: 'center' });
    pdf.text('Septian Dicky', 146, signatureY + 29);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.text('Tembusan:', 33, signatureY + 40);
    pdf.text('Ketua RW 013', 33, signatureY + 45);
    pdf.text('Lurah Bintaro', 33, signatureY + 50);
    pdf.save(`wali13-laporan-${reportMonth}.pdf`);
  }

  function exportMonthlyCsv() {
    const escapeCsv = value => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const rows = [
      ['Laporan Kas Warga', 'Wali13 - RT 005/013'],
      ['Periode', reportMonthLabel],
      ['Saldo awal periode', monthlyReport.opening],
      ['Pemasukan', monthlyReport.masuk],
      ['Pengeluaran', monthlyReport.keluar],
      ['Pembelian barang', monthlyReport.barang],
      ['Saldo akhir periode', monthlyReport.closing],
      [],
      ['Tanggal', 'Jenis', 'Keterangan', 'Jumlah', 'Harga satuan', 'Total'],
      ...monthlyReport.transactions.map(item => [
        item.date,
        TYPES[item.type],
        item.description,
        item.type === 'barang' ? item.qty : '',
        item.type === 'barang' ? item.amount : '',
        item.total,
      ]),
    ];
    const csv = `\uFEFF${rows.map(row => row.map(escapeCsv).join(';')).join('\r\n')}`;
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `wali13-rekap-${reportMonth}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function applyLedgerState(state) {
    transactionsRef.current = state.transactions;
    openingBalanceRef.current = state.openingBalance;
    setTransactions(state.transactions);
    setOpeningBalance(state.openingBalance);
    setOpeningBalanceInput(String(Math.round(state.openingBalance)));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.transactions));
    localStorage.setItem(OPENING_BALANCE_KEY, String(state.openingBalance));
  }

  async function updateLedger(payload) {
    ledgerVersion.current += 1;
    const response = await fetch('/api/ledger', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Data kas belum dapat disimpan.');
    return result;
  }

  async function migrateLocalData() {
    if (!legacyData) return;
    setNotice('Mengirim data lama ke database…');
    try {
      const state = await updateLedger({ action: 'import-local-data', ...legacyData });
      applyLedgerState(state);
      setLegacyData(null);
      setNotice('Data lama sudah dibagikan ke semua perangkat.');
    } catch (error) {
      setNotice(error.message || 'Data lama belum dapat dikirim.');
    }
  }

  async function submitLogin(event) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const values = new FormData(formElement);
    setLoginPending(true);
    try {
      const response = await fetch('/api/auth', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: values.get('user'), password: values.get('password') }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Login gagal.');
      setLoggedIn(true);
      setNotice('');
      formElement.reset();
    } catch (error) {
      setNotice(error.message || 'Tidak dapat menghubungi layanan login.');
    } finally {
      setLoginPending(false);
    }
  }

  async function logout() {
    try {
      await fetch('/api/auth', { method: 'DELETE', credentials: 'same-origin' });
    } finally {
      setLoggedIn(false);
      setAdmin(false);
      setNotice('');
    }
  }

  async function submitTransaction(event) {
    event.preventDefault();
    const amount = Number(form.amount);
    const qty = form.type === 'barang' ? Number(form.qty) : 1;
    const total = amount * qty;
    if (!form.description.trim() || !Number.isFinite(amount) || amount <= 0 || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(total)) {
      setNotice('Nominal dan jumlah harus berupa angka yang valid.');
      return;
    }
    try {
      const state = await updateLedger({ action: editingTransaction ? 'update-transaction' : 'add-transaction', transaction: {
        id: editingTransaction || crypto.randomUUID(), type: form.type, date: form.date,
        description: form.description.trim(), qty, amount, total, proof: form.proof,
      } });
      applyLedgerState(state);
      setEditingTransaction(null);
      setForm({ ...form, description: '', amount: '', qty: 1, proof: '' });
      setNotice(editingTransaction ? 'Perubahan transaksi tersimpan dan dibagikan ke semua perangkat.' : 'Catatan tersimpan dan dibagikan ke semua perangkat.');
    } catch (error) {
      setNotice(error.message || 'Catatan belum dapat disimpan.');
    }
  }

  function editTransaction(item) {
    setEditingTransaction(item.id);
    setForm({ type: item.type, date: item.date, description: item.description, qty: item.qty, amount: String(Math.round(item.amount)), proof: item.proof || '' });
    setAdmin(true);
    setNotice('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function cancelEdit() {
    setEditingTransaction(null);
    setForm({ type: 'masuk', date: dateToday(), description: '', qty: 1, amount: '', proof: '' });
  }

  async function selectProof(file) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setNotice('Pilih file gambar sebagai bukti pembayaran.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setNotice('Ukuran foto maksimal 8 MB.');
      return;
    }
    setProofProcessing(true);
    try {
      const source = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Foto bukti belum dapat dibaca.'));
        reader.readAsDataURL(file);
      });
      const image = await new Promise((resolve, reject) => {
        const preview = new Image();
        preview.onload = () => resolve(preview);
        preview.onerror = () => reject(new Error('Foto bukti tidak valid.'));
        preview.src = source;
      });
      const scale = Math.min(1, 1000 / Math.max(image.width, image.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const context = canvas.getContext('2d');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const proof = canvas.toDataURL('image/jpeg', 0.62);
      if (proof.length > 1000000) throw new Error('Foto masih terlalu besar setelah diproses. Coba foto dengan resolusi lebih rendah.');
      setForm(current => ({ ...current, proof }));
      setNotice('Foto bukti siap disimpan bersama transaksi.');
    } catch (error) {
      setNotice(error.message || 'Foto bukti belum dapat diproses.');
    } finally {
      setProofProcessing(false);
    }
  }

  async function selectActivityAttachments(event) {
    const files = Array.from(event.currentTarget.files || []);
    event.currentTarget.value = '';
    if (!files.length) return;
    if (activityForm.attachments.length + files.length > 6) {
      setNotice('Maksimal 6 foto untuk satu laporan kegiatan.');
      return;
    }
    if (files.some(file => !file.type.startsWith('image/'))) {
      setNotice('Pilih foto JPG, PNG, atau WebP sebagai lampiran kegiatan.');
      return;
    }
    if (files.some(file => file.size > 12 * 1024 * 1024)) {
      setNotice('Ukuran setiap foto maksimal 12 MB sebelum diproses.');
      return;
    }
    setActivityProcessing(true);
    try {
      const images = await Promise.all(files.map(async file => {
        const source = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error(`Foto ${file.name} belum dapat dibaca.`));
          reader.readAsDataURL(file);
        });
        const image = await new Promise((resolve, reject) => {
          const preview = new Image();
          preview.onload = () => resolve(preview);
          preview.onerror = () => reject(new Error(`Foto ${file.name} tidak valid.`));
          preview.src = source;
        });
        const scale = Math.min(1, 1400 / Math.max(image.width, image.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const context = canvas.getContext('2d');
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const compressed = canvas.toDataURL('image/jpeg', 0.7);
        if (compressed.length > 780000) throw new Error(`Foto ${file.name} masih terlalu besar setelah diproses.`);
        return compressed;
      }));
      setActivityForm(current => ({ ...current, attachments: [...current.attachments, ...images] }));
      setNotice(`${images.length} foto siap dilampirkan ke laporan kegiatan.`);
    } catch (error) {
      setNotice(error.message || 'Lampiran kegiatan belum dapat diproses.');
    } finally {
      setActivityProcessing(false);
    }
  }

  async function saveActivity(event) {
    event.preventDefault();
    if (!activityForm.title.trim() || !activityForm.attachments.length) {
      setNotice('Isi nama kegiatan dan lampirkan minimal satu foto.');
      return;
    }
    setActivitySaving(true);
    try {
      const response = await fetch('/api/activities', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activity: { ...activityForm, id: crypto.randomUUID(), title: activityForm.title.trim(), description: activityForm.description.trim() } }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Laporan kegiatan belum dapat disimpan.');
      const listResponse = await fetch('/api/activities', { credentials: 'same-origin', cache: 'no-store' });
      const list = await listResponse.json();
      if (listResponse.ok) setActivities(list.activities || []);
      setActivityForm({ title: '', date: dateToday(), description: '', attachments: [] });
      setNotice('Laporan kegiatan tersimpan dan tampil di halaman warga.');
    } catch (error) {
      setNotice(error.message || 'Laporan kegiatan belum dapat disimpan.');
    } finally {
      setActivitySaving(false);
    }
  }

  async function removeActivity(activity) {
    if (!window.confirm(`Hapus laporan kegiatan “${activity.title}” dari halaman warga?`)) return;
    try {
      const response = await fetch(`/api/activities?id=${encodeURIComponent(activity.id)}`, { method: 'DELETE', credentials: 'same-origin' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Laporan kegiatan belum dapat dihapus.');
      setActivities(current => current.filter(item => item.id !== activity.id));
      setNotice('Laporan kegiatan dihapus dari halaman warga.');
    } catch (error) {
      setNotice(error.message || 'Laporan kegiatan belum dapat dihapus.');
    }
  }

  async function downloadActivityReport(activity) {
    try {
      const response = await fetch(`/api/activities?id=${encodeURIComponent(activity.id)}`, { credentials: 'same-origin' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Lampiran kegiatan belum dapat dimuat.');
      const item = result.activity;
      const attachments = Array.isArray(item.attachments) ? item.attachments : [];
      if (!attachments.length) throw new Error('Laporan ini belum memiliki foto lampiran.');

      const logoResponse = await fetch('/logo-jakarta.png');
      const logoBlob = await logoResponse.blob();
      const logo = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(logoBlob);
      });
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const drawHeader = () => {
        pdf.addImage(logo, 'PNG', 18, 10, 21, 21);
        pdf.setTextColor(20, 20, 20);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(13);
        pdf.text('RUKUN TETANGGA 005 / 013', 108, 15, { align: 'center' });
        pdf.setFontSize(10);
        pdf.text('KELURAHAN BINTARO KECAMATAN PESANGGRAHAN', 108, 20, { align: 'center' });
        pdf.text('KOTA ADMINISTRASI JAKARTA SELATAN', 108, 25, { align: 'center' });
        pdf.setFont('helvetica', 'italic');
        pdf.setFontSize(8);
        pdf.text('Sekretariat: Jl. Mawar Dalam II No. 1  |  Telp. 081322210881  |  Kode Pos: 12330', 108, 30, { align: 'center' });
        pdf.setLineWidth(0.8);
        pdf.line(14, 35, 196, 35);
      };
      drawHeader();
      pdf.setTextColor(20, 20, 20);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(12);
      pdf.text('LAMPIRAN KEGIATAN', 105, 45, { align: 'center' });
      pdf.setFontSize(11);
      pdf.text(item.title, 18, 56, { maxWidth: 174 });
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9);
      pdf.text(`Tanggal: ${new Date(`${item.date}T12:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}`, 18, 64);
      const descriptionLines = item.description ? pdf.splitTextToSize(item.description, 174) : [];
      if (descriptionLines.length) pdf.text(descriptionLines, 18, 71);
      let top = descriptionLines.length ? 75 + descriptionLines.length * 4 : 73;

      for (let index = 0; index < attachments.length; index += 1) {
        const imageData = attachments[index];
        const dimensions = await new Promise((resolve, reject) => {
          const image = new Image();
          image.onload = () => resolve({ width: image.width, height: image.height });
          image.onerror = () => reject(new Error('Salah satu lampiran tidak dapat dibaca.'));
          image.src = imageData;
        });
        const slot = index === 0 ? { x: 30, y: top, width: 150, height: 115 } : {
          x: 20 + ((index - 1) % 2) * 88,
          y: top + 124 + Math.floor((index - 1) / 2) * 82,
          width: 82,
          height: 70,
        };
        if (slot.y + slot.height > 282) {
          pdf.addPage();
          drawHeader();
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(11);
          pdf.text(`LAMPIRAN KEGIATAN · ${item.title}`, 105, 44, { align: 'center', maxWidth: 180 });
          top = 54;
          slot.y = index === 0 ? top : top + 12 + Math.floor((index - 1) / 2) * 82;
        }
        const scale = Math.min(slot.width / dimensions.width, slot.height / dimensions.height);
        const width = dimensions.width * scale;
        const height = dimensions.height * scale;
        pdf.addImage(imageData, 'JPEG', slot.x + (slot.width - width) / 2, slot.y + (slot.height - height) / 2, width, height);
      }
      const filename = item.title.toLocaleLowerCase('id-ID').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'kegiatan';
      pdf.save(`wali13-lampiran-${filename}-${item.date}.pdf`);
    } catch (error) {
      setNotice(error.message || 'PDF laporan kegiatan belum dapat dibuat.');
    }
  }

  async function openActivity(activity) {
    setSelectedActivity(activity);
    setActivityDetail(null);
    setActivityDetailLoading(true);
    try {
      const response = await fetch(`/api/activities?id=${encodeURIComponent(activity.id)}`, { credentials: 'same-origin' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Foto laporan kegiatan belum dapat dimuat.');
      setActivityDetail(result.activity);
    } catch (error) {
      setNotice(error.message || 'Foto laporan kegiatan belum dapat dimuat.');
    } finally {
      setActivityDetailLoading(false);
    }
  }

  async function removeTransaction(item) {
    const confirmed = window.confirm(`Hapus catatan “${item.description}” sebesar ${money(item.total)}? Penghapusan ini berlaku untuk semua perangkat.`);
    if (!confirmed) return;

    try {
      const state = await updateLedger({ action: 'delete-transaction', id: item.id });
      applyLedgerState(state);
      setNotice('Catatan dihapus dari semua perangkat.');
    } catch (error) {
      setNotice(error.message || 'Catatan belum dapat dihapus.');
    }
  }

  async function saveOpeningBalance(event) {
    event.preventDefault();
    const value = Number(openingBalanceInput);
    if (!Number.isFinite(value) || value < 0) {
      setNotice('Saldo awal harus berupa angka Rp0 atau lebih.');
      return;
    }
    try {
      const state = await updateLedger({ action: 'opening-balance', value });
      applyLedgerState(state);
      setNotice('Saldo awal tersimpan dan dibagikan ke semua perangkat.');
    } catch (error) {
      setNotice(error.message || 'Saldo awal belum dapat disimpan.');
    }
  }

  const visible = filter === 'semua' ? transactions : transactions.filter(item => item.type === filter);
  const normalizedSearch = searchTerm.trim().toLocaleLowerCase('id-ID');
  const ordered = [...visible]
    .filter(item => !normalizedSearch || [item.description, TYPES[item.type], item.date, money(item.total)]
      .some(value => String(value).toLocaleLowerCase('id-ID').includes(normalizedSearch)))
    .sort((a, b) => b.date.localeCompare(a.date));
  const historyPageSize = 10;
  const pageCount = Math.max(1, Math.ceil(ordered.length / historyPageSize));
  const currentHistoryPage = Math.min(historyPage, pageCount);
  const pagedTransactions = ordered.slice((currentHistoryPage - 1) * historyPageSize, currentHistoryPage * historyPageSize);
  const transactionList = (showAdminActions = false) => ordered.length
    ? <><div className="transactions">{pagedTransactions.map(item => <article className="transaction" key={item.id}><div className={`transaction-icon ${item.type}`}>{item.type === 'masuk' ? '+' : item.type === 'barang' ? '▣' : '−'}</div><div className="transaction-copy"><b>{item.description}</b><small>{new Date(`${item.date}T12:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })} · {TYPES[item.type]}{item.type === 'barang' ? ` · ${item.qty} × ${money(item.amount)}` : ''}{item.hasProof && <> · {loggedIn && item.proof ? <button className="proof-link" type="button" onClick={() => setProofPreview(item.proof)}>Lihat bukti</button> : <span>Bukti tersedia untuk admin</span>}</>}</small></div><strong className={item.type === 'masuk' ? 'positive' : ''}>{item.type === 'masuk' ? '+' : '−'}{money(item.total)}</strong>{showAdminActions && loggedIn && <><button className="edit-button" aria-label={`Edit ${item.description}`} onClick={() => editTransaction(item)}>Edit</button><button className="delete" aria-label={`Hapus ${item.description}`} onClick={() => removeTransaction(item)}>Hapus</button></>}</article>)}</div>{pageCount > 1 && <nav className="pagination" aria-label="Halaman riwayat transaksi"><button className="outline" type="button" disabled={currentHistoryPage === 1} onClick={() => setHistoryPage(page => Math.max(1, page - 1))}>Sebelumnya</button><span>Halaman {currentHistoryPage} dari {pageCount}</span><button className="outline" type="button" disabled={currentHistoryPage === pageCount} onClick={() => setHistoryPage(page => Math.min(pageCount, page + 1))}>Berikutnya</button></nav>}</>
    : <div className="empty"><span>▤</span><b>{normalizedSearch ? 'Transaksi tidak ditemukan' : 'Belum ada catatan kas'}</b><p>{normalizedSearch ? 'Coba kata kunci lain atau hapus pencarian.' : 'Transaksi yang dicatat admin akan tampil di sini.'}</p></div>;
  const historyControls = <><div className="filters">{[['semua', 'Semua'], ...Object.entries(TYPES)].map(([key, label]) => <button key={key} className={filter === key ? 'filter active' : 'filter'} onClick={() => setFilter(key)}>{label}</button>)}</div><label className="transaction-search"><span className="sr-only">Cari transaksi</span><input type="search" placeholder="Cari transaksi..." value={searchTerm} onChange={event => setSearchTerm(event.target.value)} /></label></>;

  useEffect(() => {
    setHistoryPage(1);
  }, [filter, searchTerm]);

  return <>
    <header className="topbar"><div className="brand"><img className="brand-logo" src="/logo-wali13-hd.png" alt="" /><div className="brand-copy"><span className="brand-name">Wali 13</span></div></div>
      {admin ? <button className="text-button back-button" type="button" onClick={() => { setAdmin(false); setNotice(''); }}>
        <svg className="back-arrow" aria-hidden="true" viewBox="0 0 20 20"><path d="M11.5 5.5 6.5 10l5 4.5M7 10h8" /></svg><span>Halaman kas</span>
      </button> : <div className="header-local-time" aria-label="Waktu lokal WIB"><time>{localTime.toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}</time><span>WIB</span></div>}
    </header>
    <main>
      {dataLoading && !notice && <div className="notice" role="status">Memuat data kas…</div>}
      {notice && <div className="notice" role="status">{notice}</div>}
      {admin ? <section className="admin-panel">
        {!loggedIn ? <div className="login-card"><div className="eyebrow">AKSES PENGELOLA</div><h1>Masuk admin</h1><p>Gunakan akun pengelola untuk mencatat dan mengelola kas warga.</p>
          <form className="form" onSubmit={submitLogin}><label>Nama pengguna<input name="user" autoComplete="username" required /></label><label>Kata sandi<span className="password-field"><input name="password" type={passwordVisible ? 'text' : 'password'} autoComplete="current-password" required /><button className="password-toggle" type="button" aria-label={passwordVisible ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'} aria-pressed={passwordVisible} onClick={() => setPasswordVisible(!passwordVisible)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" />{passwordVisible && <path d="m3 3 18 18" />}</svg></button></span></label><button className="primary" disabled={loginPending}>{loginPending ? 'Memeriksa…' : 'Masuk'}</button></form>
        </div> : <>
          <div className="admin-heading"><div><div className="eyebrow">PENGELOLAAN</div><h1>Catat transaksi</h1></div><button className="outline" onClick={logout}>Keluar admin</button></div>
          {legacyData && <div className="notice" role="status"><span>Data lama tersimpan di perangkat ini. </span><button className="outline" type="button" onClick={migrateLocalData}>Kirim ke database bersama</button></div>}
          <form className="form entry-form opening-balance-form" onSubmit={saveOpeningBalance}>
            <label className="wide">Saldo kas (Rp)<input type="text" inputMode="numeric" value={formatRibuan(openingBalanceInput)} onChange={e => setOpeningBalanceInput(onlyDigits(e.target.value))} required /></label>
            <div className="wide"><button className="outline">Simpan saldo awal</button></div>
          </form>
          <form className="form entry-form" onSubmit={submitTransaction}>
            {editingTransaction && <div className="wide edit-banner">Sedang mengedit transaksi <button className="outline" type="button" onClick={cancelEdit}>Batalkan edit</button></div>}
            <label>Jenis transaksi<select value={form.type} onChange={e => setForm({ ...form, type: e.target.value })}>{Object.entries(TYPES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            <label>Tanggal<input type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} required /></label>
            <label className="wide">Keterangan / nama barang<input maxLength="100" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} required /></label>
            {form.type === 'barang' && <label>Jumlah barang<input type="number" min="1" step="any" value={form.qty} onChange={e => setForm({ ...form, qty: e.target.value })} required /></label>}
            <label>{form.type === 'barang' ? 'Harga satuan (Rp)' : 'Nominal (Rp)'}<input type="text" inputMode="numeric" value={formatRibuan(form.amount)} onChange={e => setForm({ ...form, amount: onlyDigits(e.target.value) })} required /></label>
            <label className="wide proof-field">{form.type === 'barang' ? 'Bukti pembelian' : 'Bukti pembayaran'} (foto, opsional)<input type="file" accept="image/*" onChange={event => selectProof(event.target.files?.[0])} />{proofProcessing && <span className="proof-ready">Memproses foto…</span>}{form.proof && <span className="proof-ready">Bukti terlampir · <button className="proof-link" type="button" onClick={() => setProofPreview(form.proof)}>Lihat foto</button><button className="delete" type="button" onClick={() => setForm(current => ({ ...current, proof: '' }))}>Hapus foto</button></span>}</label>
            <div className="wide form-actions"><button className="primary" disabled={proofProcessing}>{proofProcessing ? 'Memproses foto…' : editingTransaction ? 'Simpan perubahan' : 'Simpan catatan'}</button>{editingTransaction && <button className="outline" type="button" onClick={cancelEdit}>Batal</button>}</div>
          </form>
          <section className="admin-history"><div className="section-heading"><div><div className="eyebrow">CATATAN KAS</div><h2>Riwayat transaksi</h2></div></div><div className="history-controls">{historyControls}</div>{transactionList(true)}</section>
          <section className="activity-admin">
            <div className="section-heading"><div><div className="eyebrow">DOKUMENTASI WARGA</div><h2>Buat laporan kegiatan</h2></div></div>
            <p className="activity-admin-help">Unggah foto kegiatan agar warga dapat melihat pratinjau dan mengunduh laporan PDF.</p>
            <form className="form entry-form" onSubmit={saveActivity}>
              <label>Nama kegiatan<input maxLength="120" value={activityForm.title} onChange={event => setActivityForm(current => ({ ...current, title: event.target.value }))} placeholder="Contoh: Berbagi Bersama Janda dan Yatim" required /></label>
              <label>Tanggal kegiatan<input type="date" value={activityForm.date} onChange={event => setActivityForm(current => ({ ...current, date: event.target.value }))} required /></label>
              <label className="wide">Keterangan kegiatan<textarea maxLength="2000" rows="3" value={activityForm.description} onChange={event => setActivityForm(current => ({ ...current, description: event.target.value }))} placeholder="Ceritakan singkat kegiatan dan penerima manfaat." /></label>
              <label className="wide proof-field">Foto lampiran (maksimal 6 foto)<input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={selectActivityAttachments} />{activityProcessing && <span className="proof-ready">Memproses foto…</span>}{activityForm.attachments.length > 0 && <span className="proof-ready">{activityForm.attachments.length} foto siap diunggah</span>}</label>
              {activityForm.attachments.length > 0 && <div className="wide activity-upload-previews">{activityForm.attachments.map((image, index) => <div className="activity-upload-preview" key={`${index}-${image.slice(-20)}`}><img src={image} alt={`Pratinjau lampiran ${index + 1}`} /><button className="delete" type="button" onClick={() => setActivityForm(current => ({ ...current, attachments: current.attachments.filter((_, imageIndex) => imageIndex !== index) }))}>Hapus</button></div>)}</div>}
              <div className="wide form-actions"><button className="primary" disabled={activityProcessing || activitySaving}>{activitySaving ? 'Menyimpan laporan…' : 'Simpan laporan kegiatan'}</button></div>
            </form>
          </section>
          <section className="monthly-report">
            <div className="report-heading"><div><div className="eyebrow">LAPORAN</div><h2>Rekap bulanan</h2><p>Ringkasan kas dan rincian transaksi untuk satu periode.</p></div><div className="report-actions"><button className="outline report-export" type="button" onClick={exportMonthlyCsv}>Ekspor CSV</button><button className="primary report-export" type="button" onClick={exportMonthlyReport}>Ekspor PDF</button></div></div>
            <label className="report-period">Pilih bulan<input type="month" value={reportMonth} onChange={event => setReportMonth(event.target.value)} /></label>
            <div className="report-summary">
              <article><small>Saldo awal periode</small><b>{money(monthlyReport.opening)}</b></article>
              <article><small>Pemasukan</small><b className="positive">{money(monthlyReport.masuk)}</b></article>
              <article><small>Pengeluaran</small><b>{money(monthlyReport.keluar)}</b></article>
              <article><small>Pembelian barang</small><b>{money(monthlyReport.barang)}</b></article>
              <article className="report-closing"><small>Saldo akhir periode</small><b>{money(monthlyReport.closing)}</b></article>
            </div>
            <div className="report-table-wrap">
              <table className="report-table">
                <thead><tr><th>Tanggal</th><th>Jenis</th><th>Keterangan</th><th>Jumlah / harga</th><th>Total</th></tr></thead>
                <tbody>{monthlyReport.transactions.length ? monthlyReport.transactions.map(item => <tr key={item.id}><td>{new Date(`${item.date}T12:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}</td><td>{TYPES[item.type]}</td><td>{item.description}</td><td>{item.type === 'barang' ? `${item.qty} x ${money(item.amount)}` : '-'}</td><td>{money(item.total)}</td></tr>) : <tr><td className="report-empty" colSpan="5">Belum ada transaksi pada bulan ini.</td></tr>}</tbody>
              </table>
            </div>
          </section>
        </>}
      </section> : <>
        <section className="hero"><div><p className="hero-label">Saldo kas saat ini</p><h1>{money(totals.saldo)}</h1></div></section>
        <section className="summary" aria-label="Ringkasan kas">{Object.entries(TYPES).map(([key, label]) => <article className="summary-card" key={key}><span className={`dot ${key}`} /><small>{label}</small><b>{money(totals[key])}</b></article>)}</section>
        <section className="activity"><div className="section-heading"><div><h2>Riwayat transaksi</h2></div>{loggedIn && <button className="primary new-entry-button" onClick={() => { setAdmin(true); setNotice(''); }}>+ Buat catatan baru</button>}</div>
          <div className="history-controls">{historyControls}</div>
          {transactionList()}
        </section>
      </>}
      {!admin && <section className="community-activities">
        {selectedActivity ? <>
          <button className="activity-back outline" type="button" onClick={() => { setSelectedActivity(null); setActivityDetail(null); }}><svg className="back-arrow" aria-hidden="true" viewBox="0 0 20 20"><path d="M11.5 5.5 6.5 10l5 4.5M7 10h8" /></svg><span>Kembali ke laporan kegiatan</span></button>
          <div className="activity-detail">
            <div className="activity-detail-copy"><div className="activity-detail-heading"><div className="eyebrow">DOKUMENTASI WARGA</div><h2>{selectedActivity.title}</h2><p className="activity-detail-date">{new Date(`${selectedActivity.date}T12:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</p></div>
              <p className="activity-detail-description">{selectedActivity.description || 'Dokumentasi kegiatan warga RT 005/013.'}</p>
              <div className="activity-card-actions"><button className="primary" type="button" onClick={() => downloadActivityReport(selectedActivity)}>Unduh laporan PDF</button>{loggedIn && <button className="delete" type="button" onClick={() => removeActivity(selectedActivity)}>Hapus</button>}</div>
            </div>
            <div className="activity-detail-gallery"><div className="activity-detail-file">📎 {selectedActivity.title} · {activityDetail?.attachments?.length || selectedActivity.attachmentCount || 0} foto</div>
              <div className="activity-detail-scroll" aria-label="Foto laporan kegiatan" tabIndex="0">{activityDetailLoading ? <div className="activity-detail-state">Memuat foto…</div> : activityDetail?.attachments?.length ? activityDetail.attachments.map((photo, index) => <img key={`${selectedActivity.id}-${index}`} src={photo} alt={`${selectedActivity.title}, foto ${index + 1}`} loading="lazy" />) : <div className="activity-detail-state">{notice || 'Belum ada foto pada laporan ini.'}</div>}</div>
            </div>
          </div>
        </> : <>
        <div className="section-heading"><div><div className="eyebrow">DOKUMENTASI WARGA</div><h2>Laporan kegiatan</h2></div></div>
        {activities.length ? <div className="activity-cards">{activities.map(item => <article className="activity-card" key={item.id} tabIndex="0" role="button" onClick={() => openActivity(item)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openActivity(item); } }} aria-label={`Buka laporan ${item.title}`}>
          <div className="activity-card-image">{item.thumbnail && <img src={item.thumbnail} alt={`Pratinjau ${item.title}`} loading="lazy" />}</div>
          <div className="activity-card-copy"><small>{new Date(`${item.date}T12:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })} · {item.attachmentCount} foto</small><h3>{item.title}</h3>{item.description && <p>{item.description}</p>}
            <div className="activity-card-actions"><button className="primary" type="button" onClick={event => { event.stopPropagation(); downloadActivityReport(item); }}>Unduh laporan PDF</button>{loggedIn && <button className="delete" type="button" onClick={event => { event.stopPropagation(); removeActivity(item); }}>Hapus</button>}</div>
          </div>
        </article>)}</div> : <div className="activity-empty"><b>Belum ada laporan kegiatan</b><p>Laporan kegiatan dan foto dokumentasinya akan tampil di sini.</p></div>}
        </>}
      </section>}
      <footer><div className="footer-brand"><span>Wali13 · RT 005/013</span>{!admin && <button className="text-button footer-admin" type="button" onClick={() => { setAdmin(true); setNotice(''); }}>{loggedIn ? 'Admin RT' : 'Masuk admin'}</button>}</div><span>Transparan, tertib, bersama</span></footer>
    </main>
    {proofPreview && <div className="proof-modal" role="dialog" aria-modal="true" aria-label="Pratinjau bukti pembayaran" onClick={() => setProofPreview(null)}><div className="proof-modal-card" onClick={event => event.stopPropagation()}><button className="outline proof-close" type="button" onClick={() => setProofPreview(null)}>Tutup</button><img src={proofPreview} alt="Bukti pembayaran" /></div></div>}
  </>;
}
