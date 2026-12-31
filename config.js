/**
 * Konfigurasi terpusat Frontend CBT Matematika
 * Ganti API_URL dengan URL Web App Google Apps Script Anda setelah deployment.
 *
 * Cara mendapatkan URL:
 * 1. Buka Apps Script -> Deploy -> New deployment -> Web app
 * 2. Execute as: Me
 * 3. Who has access: Anyone
 * 4. Salin URL yang berakhiran /exec ke bawah ini.
 */
window.CBT_CONFIG = {
  // URL Web App Google Apps Script (/exec)
  API_URL: "https://script.google.com/macros/s/AKfycbx4mCqOxzVssa5pNKVD7k0fCYL8df7_8s6DkRtIzsawc3SDk_OZFtw1Q-Z9Q3in1-N5/exec",

  // Identitas cadangan (akan otomatis ditimpa oleh pengaturan dari sheet PENGATURAN)
  DEFAULT_APP_NAME: "Ujian Matematika CBT",

  // Aset Logo (Google Drive direct embed dengan fallback berlapis)
  LOGO_URLS: [
    "assets/logo.jpg",
    "https://drive.google.com/thumbnail?id=1MmAQ6xT-TP1AMZ8K3TndrRa0Va_yN3d0&sz=w500",
    "https://lh3.googleusercontent.com/d/1MmAQ6xT-TP1AMZ8K3TndrRa0Va_yN3d0"
  ],

  // Interval sinkronisasi jawaban otomatis (milidetik)
  SYNC_INTERVAL_MS: 20000,

  // Interval heartbeat koneksi peserta ke server (milidetik)
  HEARTBEAT_INTERVAL_MS: 30000,

  // Debounce penyimpanan batch setelah klik jawaban (milidetik)
  SYNC_DEBOUNCE_MS: 2500,

  // Debounce deteksi kehilangan fokus / anti-cheat (milidetik)
  VIOLATION_DEBOUNCE_MS: 1000,

  // Hitung mundur kembali ke fullscreen sebelum dianggap pelanggaran (detik)
  FULLSCREEN_GRACE_SECONDS: 8,

  // Batas waktu timeout request jaringan (milidetik)
  REQUEST_TIMEOUT_MS: 25000,

  // Zona waktu tampilan
  TIMEZONE: "Asia/Jakarta"
};
