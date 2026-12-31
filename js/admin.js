/**
 * =====================================================================
 * js/admin.js — Kontroler Panel Admin & Pengawas CBT Matematika
 * =====================================================================
 */
(function() {
  const api = window.CBTApi;
  const cfg = window.CBT_CONFIG || {};
  const LS_ADMIN = 'cbt_math_admin_token_v1';

  const state = {
    token: null,
    admin: null,
    settings: {},
    questions: [],
    participants: [],
    monitoring: [],
    logs: [],
    results: [],
    details: [],
    analysis: [],
    importMode: null,   // 'soal' | 'peserta'
    importPayload: [],
    autoRefreshTimer: null
  };

  function $(id) { return document.getElementById(id); }

  function showLoading(msg) {
    $('adm-loading-text').textContent = msg || 'Memproses...';
    $('adm-loading').classList.remove('hidden');
  }
  function hideLoading() {
    $('adm-loading').classList.add('hidden');
  }

  async function adminPost(action, extra) {
    const res = await api.apiPost(action, Object.assign({ admin_token: state.token }, extra || {}));
    if (res && !res.ok && res.code === 'ADMIN_AUTH') {
      logoutAdmin();
      alert('Sesi admin berakhir. Silakan login kembali.');
      throw new Error('ADMIN_AUTH');
    }
    return res;
  }

  function init() {
    api.applyLogoWithFallback($('adm-login-logo'));
    api.applyLogoWithFallback($('adm-header-logo'));

    bindEvents();

    const saved = localStorage.getItem(LS_ADMIN);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.token) {
          state.token = parsed.token;
          state.admin = parsed.admin;
          enterAdminShell();
        }
      } catch (e) {}
    }
  }

  function bindEvents() {
    $('adm-login-form').addEventListener('submit', handleLogin);
    $('btn-adm-logout').addEventListener('click', logoutAdmin);

    // Tab navigation
    document.querySelectorAll('.tab-btn').forEach(function(btn) {
      btn.addEventListener('click', function() {
        switchTab(this.dataset.tab);
      });
    });

    // Dashboard
    $('btn-refresh-dash').addEventListener('click', loadDashboard);

    // Bank Soal
    $('btn-filter-soal').addEventListener('click', loadQuestions);
    $('btn-add-soal').addEventListener('click', function() { openSoalModal(null); });
    $('btn-close-modal-soal').addEventListener('click', closeSoalModal);
    $('btn-cancel-soal').addEventListener('click', closeSoalModal);
    $('form-soal').addEventListener('submit', saveSoal);
    $('sq-tipe').addEventListener('change', updateSoalPreview);
    ['sq-pertanyaan', 'sq-gambar', 'sq-opsi-a', 'sq-opsi-b', 'sq-opsi-c', 'sq-opsi-d', 'sq-opsi-e'].forEach(function(id) {
      $(id).addEventListener('input', updateSoalPreview);
    });
    $('btn-dl-template-soal').addEventListener('click', downloadTemplateSoalCsv);
    $('btn-dl-template-soal-xlsx').addEventListener('click', downloadTemplateSoalXlsx);
    $('input-import-soal').addEventListener('change', function(e) { handleFileImport(e, 'soal'); });

    // Peserta
    $('btn-add-peserta').addEventListener('click', function() { openPesertaModal(null); });
    $('btn-close-modal-peserta').addEventListener('click', closePesertaModal);
    $('btn-cancel-peserta').addEventListener('click', closePesertaModal);
    $('form-peserta').addEventListener('submit', savePeserta);
    $('btn-dl-template-peserta').addEventListener('click', downloadTemplatePesertaCsv);
    $('input-import-peserta').addEventListener('change', function(e) { handleFileImport(e, 'peserta'); });
    $('btn-gen-peserta').addEventListener('click', handleGeneratePeserta);
    $('btn-print-cards').addEventListener('click', printParticipantCards);

    // Import modal
    $('btn-close-import').addEventListener('click', closeImportModal);
    $('btn-cancel-import').addEventListener('click', closeImportModal);
    $('btn-confirm-import').addEventListener('click', confirmImportBatch);

    // Pengaturan
    $('form-settings').addEventListener('submit', saveSettings);
    $('btn-gen-token').addEventListener('click', function() {
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let t = '';
      for (let i = 0; i < 6; i++) t += chars[Math.floor(Math.random() * chars.length)];
      $('set-token_ujian').value = t;
    });
    $('btn-copy-token').addEventListener('click', function() {
      const val = $('set-token_ujian').value;
      if (navigator.clipboard) navigator.clipboard.writeText(val);
      alert('Token disalin: ' + val);
    });

    // Monitoring
    $('btn-refresh-mon').addEventListener('click', loadMonitoring);
    $('chk-auto-refresh').addEventListener('change', function() {
      if (state.autoRefreshTimer) clearInterval(state.autoRefreshTimer);
      if (this.checked) {
        state.autoRefreshTimer = setInterval(loadMonitoring, 15000);
      }
    });

    // Hasil & Analisis
    $('filter-hasil-jenjang').addEventListener('change', renderResultsTable);
    $('filter-hasil-level').addEventListener('change', renderResultsTable);
    $('btn-export-hasil-xlsx').addEventListener('click', exportHasilXlsx);
    $('btn-export-detail-xlsx').addEventListener('click', exportDetailXlsx);
    $('btn-export-log-csv').addEventListener('click', exportLogCsv);
    $('btn-print-report').addEventListener('click', printReport);
  }

  /* =================================================================
   * LOGIN & SHELL
   * ================================================================= */
  async function handleLogin(e) {
    e.preventDefault();
    const alertEl = $('adm-login-alert');
    alertEl.classList.add('hidden');
    showLoading('Memverifikasi admin...');
    try {
      const res = await api.apiPost('adminLogin', {
        username: $('adm-username').value.trim(),
        password: $('adm-password').value
      });
      if (!res.ok) {
        alertEl.textContent = res.error || 'Login gagal.';
        alertEl.classList.remove('hidden');
        return;
      }
      state.token = res.admin_token;
      state.admin = res.admin;
      localStorage.setItem(LS_ADMIN, JSON.stringify({ token: state.token, admin: state.admin }));
      enterAdminShell();
    } catch (err) {
      alertEl.textContent = err.message || 'Gagal terhubung ke server.';
      alertEl.classList.remove('hidden');
    } finally {
      hideLoading();
    }
  }

  function logoutAdmin() {
    state.token = null;
    state.admin = null;
    if (state.autoRefreshTimer) clearInterval(state.autoRefreshTimer);
    localStorage.removeItem(LS_ADMIN);
    $('admin-app-view').classList.add('hidden');
    $('admin-login-view').classList.remove('hidden');
  }

  function enterAdminShell() {
    $('admin-login-view').classList.add('hidden');
    $('admin-app-view').classList.remove('hidden');
    $('adm-user-label').textContent = (state.admin && state.admin.nama_lengkap) || 'Admin';
    switchTab('dashboard');
  }

  function switchTab(tab) {
    document.querySelectorAll('.tab-panel').forEach(function(p) {
      p.classList.toggle('hidden', p.id !== 'tab-' + tab);
    });
    document.querySelectorAll('.tab-btn').forEach(function(b) {
      const active = b.dataset.tab === tab;
      b.classList.toggle('border-blue-400', active);
      b.classList.toggle('text-white', active);
      b.classList.toggle('border-transparent', !active);
      b.classList.toggle('text-slate-300', !active);
    });

    if (tab === 'dashboard') loadDashboard();
    else if (tab === 'soal') loadQuestions();
    else if (tab === 'peserta') loadParticipants();
    else if (tab === 'pengaturan') loadSettings();
    else if (tab === 'monitoring') loadMonitoring();
    else if (tab === 'hasil') loadResults();
  }

  /* =================================================================
   * DASHBOARD
   * ================================================================= */
  async function loadDashboard() {
    showLoading('Memuat dashboard...');
    try {
      const res = await adminPost('adminGetDashboard');
      if (!res.ok) return;
      const s = res.stats;
      $('dash-total').textContent = s.total_peserta;
      $('dash-active').textContent = s.sedang_ujian;
      $('dash-done').textContent = s.selesai;
      $('dash-vio').textContent = s.pelanggaran;
      $('dash-target-soal').textContent = s.target_soal || 30;

      const distEl = $('dash-distribusi');
      distEl.innerHTML = '';
      Object.keys(s.distribusi_peserta).forEach(function(k) {
        distEl.innerHTML +=
          '<div class="p-3 rounded-xl bg-slate-50 border border-slate-200">' +
          '<div class="text-[11px] text-slate-500 font-semibold">' + api.escapeHtml(k) + '</div>' +
          '<div class="text-xl font-extrabold text-slate-900">' + s.distribusi_peserta[k] + '</div></div>';
      });

      const kesEl = $('dash-kesiapan');
      kesEl.innerHTML = '';
      const target = s.target_soal || 30;
      Object.keys(s.kesiapan_bank_soal).forEach(function(k) {
        const count = s.kesiapan_bank_soal[k];
        const ready = count >= target;
        kesEl.innerHTML +=
          '<div class="p-3 rounded-xl border ' + (ready ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-300 text-amber-900') + '">' +
          '<div class="text-[11px] font-semibold">' + api.escapeHtml(k) + '</div>' +
          '<div class="text-xl font-extrabold">' + count + ' <span class="text-xs font-medium">/ ' + target + '</span></div>' +
          '<div class="text-[10px] font-bold mt-0.5">' + (ready ? 'SIAP' : 'KURANG SOAL') + '</div></div>';
      });
    } finally {
      hideLoading();
    }
  }

  /* =================================================================
   * BANK SOAL
   * ================================================================= */
  async function loadQuestions() {
    showLoading('Memuat bank soal...');
    try {
      const res = await adminPost('adminGetQuestions', {
        jenjang: $('filter-soal-jenjang').value,
        level: $('filter-soal-level').value,
        status: $('filter-soal-status').value
      });
      if (!res.ok) return;
      state.questions = res.questions || [];
      renderPackageBadges(res.package_counts || {}, res.target_soal || 30);

      const tb = $('tbody-soal');
      tb.innerHTML = '';
      if (state.questions.length === 0) {
        tb.innerHTML = '<tr><td colspan="7" class="px-4 py-8 text-center text-slate-400">Belum ada soal yang cocok dengan filter.</td></tr>';
        return;
      }

      state.questions.forEach(function(q) {
        const tr = document.createElement('tr');
        tr.className = 'hover:bg-slate-50';
        tr.innerHTML =
          '<td class="px-4 py-3 font-mono text-xs font-bold">' + api.escapeHtml(q.id_soal) + '</td>' +
          '<td class="px-4 py-3 whitespace-nowrap">' + api.escapeHtml(q.jenjang) + ' <span class="font-bold">Lv.' + api.escapeHtml(q.level) + '</span></td>' +
          '<td class="px-4 py-3">' + api.escapeHtml(q.tipe_soal) + '</td>' +
          '<td class="px-4 py-3 max-w-xs truncate">' + api.escapeHtml(String(q.pertanyaan).slice(0, 120)) + '</td>' +
          '<td class="px-4 py-3 font-bold text-blue-700">' + api.escapeHtml(q.kunci_jawaban) + '</td>' +
          '<td class="px-4 py-3"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ' +
            (String(q.status).toUpperCase() === 'AKTIF' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700') + '">' +
            api.escapeHtml(q.status) + '</span></td>' +
          '<td class="px-4 py-3 text-right whitespace-nowrap space-x-1">' +
            '<button type="button" class="btn-edit-soal px-2.5 py-1 rounded bg-blue-100 text-blue-800 font-semibold text-xs">Edit</button>' +
            '<button type="button" class="btn-del-soal px-2.5 py-1 rounded bg-red-100 text-red-700 font-semibold text-xs">Hapus</button>' +
          '</td>';
        tr.querySelector('.btn-edit-soal').addEventListener('click', function() { openSoalModal(q); });
        tr.querySelector('.btn-del-soal').addEventListener('click', function() { deleteSoal(q.id_soal); });
        tb.appendChild(tr);
      });
    } finally {
      hideLoading();
    }
  }

  function renderPackageBadges(counts, target) {
    const wrap = $('soal-package-badges');
    wrap.innerHTML = '';
    Object.keys(counts).forEach(function(k) {
      const c = counts[k];
      const ok = c >= target;
      wrap.innerHTML +=
        '<div class="p-2.5 rounded-xl border text-center ' +
        (ok ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-300 text-amber-900') + '">' +
        '<div class="text-[10px] font-bold truncate">' + api.escapeHtml(k) + '</div>' +
        '<div class="text-sm font-extrabold">' + c + '/' + target + ' ' + (ok ? '&#10003;' : '&#9888;') + '</div></div>';
    });
  }

  function openSoalModal(q) {
    $('modal-soal-title').textContent = q ? 'Edit Soal: ' + q.id_soal : 'Tambah Soal Baru';
    $('sq-id').value = q ? q.id_soal : '';
    $('sq-tipe').value = q ? (q.tipe_soal || 'PG') : 'PG';
    $('sq-jenjang').value = q ? (q.jenjang || 'SD/MI') : 'SD/MI';
    $('sq-level').value = q ? String(q.level || '1') : '1';
    $('sq-pertanyaan').value = q ? (q.pertanyaan || '') : '';
    $('sq-gambar').value = q ? (q.url_gambar || '') : '';
    $('sq-opsi-a').value = q ? (q.opsi_a || '') : '';
    $('sq-opsi-b').value = q ? (q.opsi_b || '') : '';
    $('sq-opsi-c').value = q ? (q.opsi_c || '') : '';
    $('sq-opsi-d').value = q ? (q.opsi_d || '') : '';
    $('sq-opsi-e').value = q ? (q.opsi_e || '') : '';
    $('sq-kunci').value = q ? (q.kunci_jawaban || '') : '';
    $('sq-bobot').value = q ? (q.bobot || 1) : 1;
    $('sq-status').value = q ? (q.status || 'AKTIF') : 'AKTIF';
    $('sq-pembahasan').value = q ? (q.pembahasan || '') : '';
    $('modal-soal').classList.remove('hidden');
    updateSoalPreview();
  }

  function closeSoalModal() { $('modal-soal').classList.add('hidden'); }

  function updateSoalPreview() {
    const tipe = $('sq-tipe').value;
    $('sq-opsi-wrap').classList.toggle('hidden', tipe === 'ISIAN');
    $('sq-prev-text').innerHTML = api.escapeHtml($('sq-pertanyaan').value || 'Pratinjau pertanyaan...').replace(/\n/g, '<br>');

    const imgUrl = api.formatDriveImageUrl($('sq-gambar').value.trim());
    const imgEl = $('sq-prev-img');
    if (imgUrl) {
      imgEl.src = imgUrl;
      imgEl.classList.remove('hidden');
    } else {
      imgEl.classList.add('hidden');
    }

    const optsEl = $('sq-prev-opts');
    optsEl.innerHTML = '';
    if (tipe === 'PG') {
      [['A','sq-opsi-a'],['B','sq-opsi-b'],['C','sq-opsi-c'],['D','sq-opsi-d'],['E','sq-opsi-e']].forEach(function(pair) {
        const val = $(pair[1]).value;
        if (!val && pair[0] === 'E') return;
        optsEl.innerHTML += '<div class="p-2 rounded bg-white border border-slate-200"><strong>' + pair[0] + '.</strong> ' + api.escapeHtml(val) + '</div>';
      });
    }
    api.renderMathInElementSafe($('sq-preview'));
  }

  async function saveSoal(e) {
    e.preventDefault();
    showLoading('Menyimpan soal...');
    try {
      const res = await adminPost('adminSaveQuestion', {
        question: {
          id_soal: $('sq-id').value.trim(),
          tipe_soal: $('sq-tipe').value,
          jenjang: $('sq-jenjang').value,
          level: $('sq-level').value,
          pertanyaan: $('sq-pertanyaan').value,
          url_gambar: $('sq-gambar').value.trim(),
          opsi_a: $('sq-opsi-a').value,
          opsi_b: $('sq-opsi-b').value,
          opsi_c: $('sq-opsi-c').value,
          opsi_d: $('sq-opsi-d').value,
          opsi_e: $('sq-opsi-e').value,
          kunci_jawaban: $('sq-kunci').value.trim(),
          bobot: Number($('sq-bobot').value) || 1,
          status: $('sq-status').value,
          pembahasan: $('sq-pembahasan').value
        }
      });
      if (res.ok) {
        closeSoalModal();
        loadQuestions();
      } else alert(res.error || 'Gagal menyimpan soal.');
    } finally {
      hideLoading();
    }
  }

  async function deleteSoal(idSoal) {
    if (!confirm('Hapus soal ' + idSoal + ' secara permanen?')) return;
    showLoading('Menghapus soal...');
    try {
      const res = await adminPost('adminDeleteQuestion', { id_soal: idSoal });
      if (res.ok) loadQuestions();
      else alert(res.error || 'Gagal menghapus.');
    } finally { hideLoading(); }
  }

  function downloadTemplateSoalCsv() {
    window.open('templates/template_soal.csv', '_blank');
  }

  function downloadTemplateSoalXlsx() {
    const sample = [
      { id_soal: 'SD1-001', jenjang: 'SD/MI', level: 1, tipe_soal: 'PG', pertanyaan: 'Hasil dari $245 + 155 - 120$ adalah $\\dots$', url_gambar: '', opsi_a: '260', opsi_b: '270', opsi_c: '280', opsi_d: '290', opsi_e: '', kunci_jawaban: 'C', bobot: 1, status: 'AKTIF', pembahasan: '$245+155=400$, lalu $400-120=280$' },
      { id_soal: 'SMP1-001', jenjang: 'SMP/MTs', level: 1, tipe_soal: 'PG', pertanyaan: 'Nilai $x$ pada $4x - 5 = 19$ adalah $\\dots$', url_gambar: '', opsi_a: '$4$', opsi_b: '$5$', opsi_c: '$6$', opsi_d: '$7$', opsi_e: '', kunci_jawaban: 'C', bobot: 1, status: 'AKTIF', pembahasan: '$4x=24 \\implies x=6$' },
      { id_soal: 'SMP3-001', jenjang: 'SMP/MTs', level: 3, tipe_soal: 'ISIAN', pertanyaan: 'Hitung $\\sqrt{144} + 3^2 = \\dots$', url_gambar: '', opsi_a: '', opsi_b: '', opsi_c: '', opsi_d: '', opsi_e: '', kunci_jawaban: '21', bobot: 1, status: 'AKTIF', pembahasan: '$12+9=21$' }
    ];
    const ws = XLSX.utils.json_to_sheet(sample);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'BANK_SOAL');
    XLSX.writeFile(wb, 'template_soal_cbt_matematika.xlsx');
  }

  /* =================================================================
   * PESERTA
   * ================================================================= */
  async function loadParticipants() {
    showLoading('Memuat daftar peserta...');
    try {
      const res = await adminPost('adminGetParticipants');
      if (!res.ok) return;
      state.participants = res.participants || [];
      const tb = $('tbody-peserta');
      tb.innerHTML = '';
      if (state.participants.length === 0) {
        tb.innerHTML = '<tr><td colspan="7" class="px-4 py-8 text-center text-slate-400">Belum ada data peserta.</td></tr>';
        return;
      }
      state.participants.forEach(function(p) {
        const tr = document.createElement('tr');
        tr.className = 'hover:bg-slate-50';
        tr.innerHTML =
          '<td class="px-4 py-3 font-mono text-xs font-bold">' + api.escapeHtml(p.id_peserta) + '</td>' +
          '<td class="px-4 py-3 font-mono text-xs">' + api.escapeHtml(p.username) + ' / <span class="text-slate-500">' + api.escapeHtml(p.password) + '</span></td>' +
          '<td class="px-4 py-3 font-semibold">' + api.escapeHtml(p.nama_lengkap) + '</td>' +
          '<td class="px-4 py-3">' + api.escapeHtml(p.asal_sekolah) + '</td>' +
          '<td class="px-4 py-3 whitespace-nowrap">' + api.escapeHtml(p.jenjang) + ' Lv.' + api.escapeHtml(p.level) + '</td>' +
          '<td class="px-4 py-3"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ' +
            (String(p.status_aktif).toUpperCase() === 'YA' ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-700') + '">' +
            api.escapeHtml(p.status_aktif) + '</span></td>' +
          '<td class="px-4 py-3 text-right whitespace-nowrap space-x-1">' +
            '<button type="button" class="btn-edit-p px-2.5 py-1 rounded bg-blue-100 text-blue-800 font-semibold text-xs">Edit</button>' +
            '<button type="button" class="btn-del-p px-2.5 py-1 rounded bg-red-100 text-red-700 font-semibold text-xs">Hapus</button>' +
          '</td>';
        tr.querySelector('.btn-edit-p').addEventListener('click', function() { openPesertaModal(p); });
        tr.querySelector('.btn-del-p').addEventListener('click', function() { deletePeserta(p.id_peserta); });
        tb.appendChild(tr);
      });
    } finally { hideLoading(); }
  }

  function openPesertaModal(p) {
    $('modal-peserta-title').textContent = p ? 'Edit Peserta: ' + p.id_peserta : 'Tambah Peserta';
    $('sp-id').value = p ? p.id_peserta : '';
    $('sp-username').value = p ? p.username : '';
    $('sp-password').value = p ? p.password : '';
    $('sp-nama').value = p ? p.nama_lengkap : '';
    $('sp-sekolah').value = p ? p.asal_sekolah : '';
    $('sp-jenjang').value = p ? p.jenjang : 'SD/MI';
    $('sp-level').value = p ? String(p.level) : '1';
    $('sp-status').value = p ? p.status_aktif : 'YA';
    $('modal-peserta').classList.remove('hidden');
  }
  function closePesertaModal() { $('modal-peserta').classList.add('hidden'); }

  async function savePeserta(e) {
    e.preventDefault();
    showLoading('Menyimpan peserta...');
    try {
      const res = await adminPost('adminSaveParticipant', {
        participant: {
          id_peserta: $('sp-id').value.trim(),
          username: $('sp-username').value.trim(),
          password: $('sp-password').value.trim(),
          nama_lengkap: $('sp-nama').value.trim(),
          asal_sekolah: $('sp-sekolah').value.trim(),
          jenjang: $('sp-jenjang').value,
          level: $('sp-level').value,
          status_aktif: $('sp-status').value
        }
      });
      if (res.ok) { closePesertaModal(); loadParticipants(); }
      else alert(res.error || 'Gagal menyimpan peserta.');
    } finally { hideLoading(); }
  }

  async function deletePeserta(id) {
    if (!confirm('Hapus peserta ' + id + '?')) return;
    showLoading('Menghapus...');
    try {
      const res = await adminPost('adminDeleteParticipant', { id_peserta: id });
      if (res.ok) loadParticipants();
      else alert(res.error || 'Gagal menghapus.');
    } finally { hideLoading(); }
  }

  function downloadTemplatePesertaCsv() {
    window.open('templates/template_peserta.csv', '_blank');
  }

  async function handleGeneratePeserta() {
    const count = prompt('Jumlah akun peserta yang ingin dibuat massal:', '10');
    if (!count) return;
    const jenjang = prompt('Jenjang (SD/MI atau SMP/MTs):', 'SD/MI');
    if (!jenjang) return;
    const level = prompt('Level (1, 2, atau 3):', '1');
    if (!level) return;
    const prefix = prompt('Prefix ID/Username (misal SD1):', 'MTH');
    if (!prefix) return;

    showLoading('Membuat akun peserta massal...');
    try {
      const res = await adminPost('adminGenerateParticipants', {
        count: Number(count) || 10,
        jenjang: jenjang,
        level: level,
        prefix: prefix
      });
      if (res.ok) {
        alert('Berhasil membuat ' + res.generated + ' akun peserta.');
        loadParticipants();
      } else alert(res.error || 'Gagal.');
    } finally { hideLoading(); }
  }

  function printParticipantCards() {
    const area = $('print-area');
    const logoUrl = (cfg.LOGO_URLS && cfg.LOGO_URLS[1]) || 'assets/logo.jpg';
    const appName = (state.settings && state.settings.nama_ujian) || cfg.DEFAULT_APP_NAME;

    let html = '<div class="print-card-grid">';
    state.participants.forEach(function(p) {
      html +=
        '<div class="print-card">' +
          '<div style="display:flex;align-items:center;gap:8px;border-bottom:1px solid #cbd5e1;padding-bottom:6px;margin-bottom:6px;">' +
            '<img src="' + logoUrl + '" style="width:32px;height:32px;object-fit:contain;">' +
            '<div>' +
              '<div style="font-weight:800;font-size:10pt;">' + api.escapeHtml(appName) + '</div>' +
              '<div style="font-size:7.5pt;color:#475569;">KARTU PESERTA UJIAN</div>' +
            '</div>' +
          '</div>' +
          '<table style="width:100%;font-size:8.5pt;">' +
            '<tr><td style="width:34%;color:#475569;">Nama</td><td>: <strong>' + api.escapeHtml(p.nama_lengkap) + '</strong></td></tr>' +
            '<tr><td style="color:#475569;">Sekolah</td><td>: ' + api.escapeHtml(p.asal_sekolah) + '</td></tr>' +
            '<tr><td style="color:#475569;">Jenjang</td><td>: ' + api.escapeHtml(p.jenjang) + ' — Level ' + api.escapeHtml(p.level) + '</td></tr>' +
            '<tr><td style="color:#475569;">Username</td><td>: <strong style="font-family:monospace;">' + api.escapeHtml(p.username) + '</strong></td></tr>' +
            '<tr><td style="color:#475569;">Password</td><td>: <strong style="font-family:monospace;">' + api.escapeHtml(p.password) + '</strong></td></tr>' +
          '</table>' +
        '</div>';
    });
    html += '</div>';
    area.innerHTML = html;
    window.print();
  }

  /* =================================================================
   * IMPORT MASSAL CSV / XLSX (SheetJS)
   * ================================================================= */
  function handleFileImport(e, mode) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function(evt) {
      try {
        const data = new Uint8Array(evt.target.result);
        const wb = XLSX.read(data, { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(ws, { defval: '' });
        if (!rows || rows.length === 0) {
          alert('File kosong atau header tidak terbaca.');
          return;
        }
        state.importMode = mode;
        state.importPayload = rows;
        showImportPreview(mode, rows);
      } catch (err) {
        alert('Gagal membaca file: ' + err.message);
      }
    };
    reader.readAsArrayBuffer(file);
  }

  function showImportPreview(mode, rows) {
    $('modal-import-title').textContent = mode === 'soal' ? 'Pratinjau Import Bank Soal' : 'Pratinjau Import Peserta';
    $('import-summary').textContent = 'Ditemukan ' + rows.length + ' baris data siap diimpor. Menampilkan maksimal 10 baris pertama:';
    const keys = Object.keys(rows[0]).slice(0, 7);
    $('import-thead').innerHTML = '<tr>' + keys.map(function(k) { return '<th class="px-3 py-2 font-bold">' + api.escapeHtml(k) + '</th>'; }).join('') + '</tr>';
    $('import-tbody').innerHTML = rows.slice(0, 10).map(function(r) {
      return '<tr>' + keys.map(function(k) { return '<td class="px-3 py-2 max-w-[180px] truncate">' + api.escapeHtml(String(r[k])) + '</td>'; }).join('') + '</tr>';
    }).join('');
    $('modal-import').classList.remove('hidden');
  }

  function closeImportModal() { $('modal-import').classList.add('hidden'); }

  async function confirmImportBatch() {
    closeImportModal();
    showLoading('Mengimpor ' + state.importPayload.length + ' baris ke Google Spreadsheet...');
    try {
      const action = state.importMode === 'soal' ? 'adminImportQuestions' : 'adminImportParticipants';
      const key = state.importMode === 'soal' ? 'questions' : 'participants';
      const body = {};
      body[key] = state.importPayload;
      const res = await adminPost(action, body);
      if (res.ok) {
        alert('Import berhasil! Ditambahkan: ' + res.added + ', Diperbarui: ' + res.updated);
        if (state.importMode === 'soal') loadQuestions();
        else loadParticipants();
      } else alert(res.error || 'Import gagal.');
    } finally { hideLoading(); }
  }

  /* =================================================================
   * PENGATURAN
   * ================================================================= */
  async function loadSettings() {
    showLoading('Memuat pengaturan...');
    try {
      const res = await adminPost('adminGetSettings');
      if (!res.ok) return;
      state.settings = res.settings || {};
      const s = state.settings;
      $('adm-app-title').textContent = s.nama_ujian || cfg.DEFAULT_APP_NAME;
      $('set-nama_ujian').value = s.nama_ujian || '';
      $('set-durasi_menit').value = s.durasi_menit || 60;
      $('set-jumlah_soal').value = s.jumlah_soal || 30;
      $('set-batas_pelanggaran').value = s.batas_pelanggaran || 3;
      $('set-status_ujian').value = (s.status_ujian || 'BUKA').toUpperCase();
      $('set-waktu_buka').value = s.waktu_buka || '';
      $('set-waktu_tutup').value = s.waktu_tutup || '';
      $('set-token_ujian').value = s.token_ujian || '';
      $('set-token_aktif').checked = String(s.token_aktif).toUpperCase() !== 'TIDAK';
      $('set-acak_soal').checked = String(s.acak_soal).toUpperCase() !== 'TIDAK';
      $('set-acak_opsi').checked = String(s.acak_opsi).toUpperCase() !== 'TIDAK';
      $('set-wajib_fullscreen').checked = String(s.wajib_fullscreen).toUpperCase() !== 'TIDAK';
      $('set-tampilkan_nilai').checked = String(s.tampilkan_nilai).toUpperCase() !== 'TIDAK';
    } finally { hideLoading(); }
  }

  async function saveSettings(e) {
    e.preventDefault();
    showLoading('Menyimpan pengaturan...');
    try {
      const payload = {
        nama_ujian: $('set-nama_ujian').value.trim(),
        durasi_menit: $('set-durasi_menit').value,
        jumlah_soal: $('set-jumlah_soal').value,
        batas_pelanggaran: $('set-batas_pelanggaran').value,
        status_ujian: $('set-status_ujian').value,
        waktu_buka: $('set-waktu_buka').value.trim(),
        waktu_tutup: $('set-waktu_tutup').value.trim(),
        token_ujian: $('set-token_ujian').value.trim().toUpperCase(),
        token_aktif: $('set-token_aktif').checked ? 'YA' : 'TIDAK',
        acak_soal: $('set-acak_soal').checked ? 'YA' : 'TIDAK',
        acak_opsi: $('set-acak_opsi').checked ? 'YA' : 'TIDAK',
        wajib_fullscreen: $('set-wajib_fullscreen').checked ? 'YA' : 'TIDAK',
        tampilkan_nilai: $('set-tampilkan_nilai').checked ? 'YA' : 'TIDAK'
      };
      const res = await adminPost('adminSaveSettings', { settings: payload });
      if (res.ok) {
        state.settings = res.settings;
        $('adm-app-title').textContent = res.settings.nama_ujian || cfg.DEFAULT_APP_NAME;
        alert('Pengaturan berhasil disimpan.');
      } else alert(res.error || 'Gagal menyimpan pengaturan.');
    } finally { hideLoading(); }
  }

  /* =================================================================
   * LIVE MONITORING (PROCTORING)
   * ================================================================= */
  async function loadMonitoring() {
    try {
      const res = await adminPost('adminGetMonitoring');
      if (!res.ok) return;
      state.monitoring = res.monitoring || [];
      state.logs = res.violation_logs || [];

      const tb = $('tbody-monitoring');
      tb.innerHTML = '';
      state.monitoring.forEach(function(m) {
        const isOnline = m.hb_ago_sec !== null && m.hb_ago_sec <= 90;
        const connHtml = m.hb_ago_sec === null
          ? '<span class="text-slate-400">Belum</span>'
          : '<span class="inline-flex items-center gap-1 ' + (isOnline ? 'text-emerald-700' : 'text-amber-700') + ' font-semibold">' +
            '<span class="sync-dot ' + (isOnline ? 'synced' : 'local') + '"></span>' + m.hb_ago_sec + 's</span>';

        const tr = document.createElement('tr');
        tr.className = 'hover:bg-slate-50';
        tr.innerHTML =
          '<td class="px-3 py-2.5"><div class="font-bold text-slate-900">' + api.escapeHtml(m.nama_lengkap) + '</div><div class="text-[10px] text-slate-500">' + api.escapeHtml(m.asal_sekolah) + '</div></td>' +
          '<td class="px-3 py-2.5 whitespace-nowrap">' + api.escapeHtml(m.jenjang) + ' Lv.' + api.escapeHtml(m.level) + '</td>' +
          '<td class="px-3 py-2.5 font-bold">' + api.escapeHtml(m.status_sesi) + '</td>' +
          '<td class="px-3 py-2.5 font-mono">' + m.terjawab + '/' + m.total_soal + '</td>' +
          '<td class="px-3 py-2.5 font-mono">' + (m.sisa_detik !== null ? api.formatDuration(m.sisa_detik) : '-') + '</td>' +
          '<td class="px-3 py-2.5">' + connHtml + '</td>' +
          '<td class="px-3 py-2.5 font-bold ' + (m.jumlah_pelanggaran >= m.batas_pelanggaran ? 'text-red-600' : m.jumlah_pelanggaran > 0 ? 'text-amber-700' : 'text-slate-600') + '">' +
            m.jumlah_pelanggaran + '/' + m.batas_pelanggaran + '</td>' +
          '<td class="px-3 py-2.5 text-right whitespace-nowrap space-x-1">' +
            '<button type="button" class="act-reset px-2 py-1 rounded bg-slate-200 hover:bg-slate-300 font-semibold">Reset Login</button>' +
            '<button type="button" class="act-addtime px-2 py-1 rounded bg-blue-100 text-blue-800 hover:bg-blue-200 font-semibold">+Waktu</button>' +
            '<button type="button" class="act-unlock px-2 py-1 rounded bg-amber-100 text-amber-800 hover:bg-amber-200 font-semibold">Buka Kunci</button>' +
            '<button type="button" class="act-force px-2 py-1 rounded bg-red-600 text-white hover:bg-red-700 font-semibold">Force Submit</button>' +
          '</td>';
        tr.querySelector('.act-reset').addEventListener('click', function() { doResetLogin(m.id_peserta); });
        tr.querySelector('.act-addtime').addEventListener('click', function() { doAddTime(m.id_peserta); });
        tr.querySelector('.act-unlock').addEventListener('click', function() { doUnlock(m.id_peserta); });
        tr.querySelector('.act-force').addEventListener('click', function() { doForceSubmit(m.id_peserta, m.nama_lengkap); });
        tb.appendChild(tr);
      });

      const tbLogs = $('tbody-logs');
      tbLogs.innerHTML = '';
      if (state.logs.length === 0) {
        tbLogs.innerHTML = '<tr><td colspan="6" class="px-4 py-6 text-center text-slate-400">Belum ada log pelanggaran tercatat.</td></tr>';
        return;
      }
      state.logs.slice(0, 100).forEach(function(l) {
        const st = String(l.status_valid || '');
        const badgeCls = st === 'AKTIF' ? 'bg-red-100 text-red-800'
          : st === 'LAYAR_MATI_AUDIT' ? 'bg-blue-100 text-blue-800'
          : 'bg-slate-200 text-slate-700';

        const tr = document.createElement('tr');
        tr.className = 'hover:bg-slate-50';
        tr.innerHTML =
          '<td class="px-3 py-2 whitespace-nowrap font-mono">' + api.escapeHtml(l.timestamp) + '</td>' +
          '<td class="px-3 py-2 font-semibold">' + api.escapeHtml(l.nama_lengkap) + '</td>' +
          '<td class="px-3 py-2 font-bold">' + api.escapeHtml(l.jenis_pelanggaran) + '</td>' +
          '<td class="px-3 py-2 max-w-xs truncate">' + api.escapeHtml(l.detail_event) + '</td>' +
          '<td class="px-3 py-2"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ' + badgeCls + '">' + api.escapeHtml(st) + '</span></td>' +
          '<td class="px-3 py-2 text-right">' +
            (st === 'AKTIF' ? '<button type="button" class="btn-anulir px-2 py-1 rounded bg-emerald-100 text-emerald-800 font-bold">Anulir</button>' : '-') +
          '</td>';
        const btn = tr.querySelector('.btn-anulir');
        if (btn) btn.addEventListener('click', function() { doAnulir(l.id_log); });
        tbLogs.appendChild(tr);
      });
    } catch (e) {}
  }

  async function doResetLogin(id) {
    if (!confirm('Reset kunci perangkat untuk peserta ' + id + '?')) return;
    await adminPost('adminResetLogin', { id_peserta: id });
    loadMonitoring();
  }
  async function doAddTime(id) {
    const mins = prompt('Tambahkan berapa menit?', '10');
    if (!mins) return;
    await adminPost('adminAddTime', { id_peserta: id, minutes: Number(mins) });
    loadMonitoring();
  }
  async function doUnlock(id) {
    const extra = prompt('Buka kunci & lanjutkan ujian. Tambah menit opsional (0 jika tidak):', '0');
    if (extra === null) return;
    await adminPost('adminUnlockSession', { id_peserta: id, extra_minutes: Number(extra) || 0, reset_violations: false });
    loadMonitoring();
  }
  async function doForceSubmit(id, nama) {
    if (!confirm('Paksa selesai (Force Submit) ujian milik ' + nama + '?')) return;
    await adminPost('adminForceSubmit', { id_peserta: id });
    loadMonitoring();
  }
  async function doAnulir(idLog) {
    const note = prompt('Catatan anulir (misal: false positive layar mati):', 'Dianulir pengawas');
    if (note === null) return;
    await adminPost('adminAnulirViolation', { id_log: idLog, catatan_admin: note });
    loadMonitoring();
  }

  /* =================================================================
   * HASIL, ANALISIS & LAPORAN
   * ================================================================= */
  async function loadResults() {
    showLoading('Memuat rekap hasil & analisis...');
    try {
      const res = await adminPost('adminGetResultsAndAnalysis');
      if (!res.ok) return;
      state.results = res.results || [];
      state.details = res.details || [];
      state.logs = res.logs || [];
      state.analysis = res.item_analysis || [];
      renderResultsTable();
      renderAnalysisTable();
    } finally { hideLoading(); }
  }

  function renderResultsTable() {
    const jF = $('filter-hasil-jenjang').value;
    const lF = $('filter-hasil-level').value;
    const filtered = state.results.filter(function(r) {
      if (jF && r.jenjang !== jF) return false;
      if (lF && String(r.level) !== lF) return false;
      return true;
    });

    const tb = $('tbody-hasil');
    tb.innerHTML = '';
    if (filtered.length === 0) {
      tb.innerHTML = '<tr><td colspan="8" class="px-4 py-8 text-center text-slate-400">Belum ada hasil ujian.</td></tr>';
      return;
    }
    filtered.forEach(function(r, idx) {
      tb.innerHTML +=
        '<tr class="hover:bg-slate-50">' +
          '<td class="px-3 py-2.5 font-extrabold text-slate-700">' + (idx + 1) + '</td>' +
          '<td class="px-3 py-2.5"><div class="font-bold">' + api.escapeHtml(r.nama_lengkap) + '</div><div class="text-[11px] text-slate-500">' + api.escapeHtml(r.asal_sekolah) + '</div></td>' +
          '<td class="px-3 py-2.5 whitespace-nowrap">' + api.escapeHtml(r.jenjang) + ' Lv.' + api.escapeHtml(r.level) + '</td>' +
          '<td class="px-3 py-2.5 font-mono">' + r.benar + ' / ' + r.salah + ' / ' + r.kosong + '</td>' +
          '<td class="px-3 py-2.5 font-extrabold text-blue-700 text-base">' + Number(r.nilai_akhir).toFixed(2) + '</td>' +
          '<td class="px-3 py-2.5 font-mono">' + api.formatDuration(r.durasi_detik) + '</td>' +
          '<td class="px-3 py-2.5">' + r.jumlah_pelanggaran + '</td>' +
          '<td class="px-3 py-2.5 text-xs font-semibold">' + api.escapeHtml(r.status_sesi) + '</td>' +
        '</tr>';
    });
  }

  function renderAnalysisTable() {
    const tb = $('tbody-analysis');
    tb.innerHTML = '';
    if (state.analysis.length === 0) {
      tb.innerHTML = '<tr><td colspan="7" class="px-4 py-6 text-center text-slate-400">Belum ada data analisis soal.</td></tr>';
      return;
    }
    state.analysis.forEach(function(a) {
      const cls = a.kategori === 'Mudah' ? 'bg-emerald-100 text-emerald-800'
        : a.kategori === 'Sukar' ? 'bg-red-100 text-red-800'
        : 'bg-amber-100 text-amber-800';
      tb.innerHTML +=
        '<tr>' +
          '<td class="px-3 py-2 font-mono font-bold">' + api.escapeHtml(a.id_soal) + '</td>' +
          '<td class="px-3 py-2 whitespace-nowrap">' + api.escapeHtml(a.jenjang) + ' Lv.' + api.escapeHtml(a.level) + '</td>' +
          '<td class="px-3 py-2 max-w-xs truncate">' + api.escapeHtml(a.pertanyaan) + '</td>' +
          '<td class="px-3 py-2">' + a.total_dijawab + '</td>' +
          '<td class="px-3 py-2 font-semibold">' + a.benar + '</td>' +
          '<td class="px-3 py-2 font-bold">' + a.persen_benar + '%</td>' +
          '<td class="px-3 py-2"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ' + cls + '">' + a.kategori + '</span></td>' +
        '</tr>';
    });
  }

  function exportHasilXlsx() {
    const ws = XLSX.utils.json_to_sheet(state.results);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'HASIL_AKHIR');
    XLSX.writeFile(wb, 'hasil_ujian_cbt_matematika.xlsx');
  }

  function exportDetailXlsx() {
    const ws = XLSX.utils.json_to_sheet(state.details);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'JAWABAN_DETAIL');
    XLSX.writeFile(wb, 'detail_jawaban_cbt_matematika.xlsx');
  }

  function exportLogCsv() {
    const ws = XLSX.utils.json_to_sheet(state.logs);
    const csv = XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'log_pelanggaran_cbt.csv';
    a.click();
  }

  function printReport() {
    const appName = (state.settings && state.settings.nama_ujian) || cfg.DEFAULT_APP_NAME;
    const area = $('print-area');
    let rowsHtml = state.results.map(function(r, i) {
      return '<tr><td>' + (i + 1) + '</td><td>' + api.escapeHtml(r.nama_lengkap) + '</td><td>' + api.escapeHtml(r.asal_sekolah) +
        '</td><td>' + api.escapeHtml(r.jenjang) + ' Lv.' + api.escapeHtml(r.level) +
        '</td><td style="text-align:center;">' + r.benar + '/' + r.salah + '/' + r.kosong +
        '</td><td style="text-align:right;font-weight:bold;">' + Number(r.nilai_akhir).toFixed(2) +
        '</td><td style="text-align:center;">' + api.formatDuration(r.durasi_detik) +
        '</td><td style="text-align:center;">' + r.jumlah_pelanggaran + '</td></tr>';
    }).join('');
    area.innerHTML =
      '<div class="print-report">' +
        '<h2 style="font-size:16pt;font-weight:800;margin-bottom:4px;">LAPORAN HASIL ' + api.escapeHtml(appName.toUpperCase()) + '</h2>' +
        '<p style="font-size:9pt;color:#475569;margin-bottom:12px;">Dicetak pada: ' + api.formatWibDateTime(new Date().toISOString()) + '</p>' +
        '<table><thead><tr><th>Rank</th><th>Nama Peserta</th><th>Asal Sekolah</th><th>Jenjang/Level</th><th>B/S/K</th><th>Nilai</th><th>Durasi</th><th>Pelanggaran</th></tr></thead>' +
        '<tbody>' + rowsHtml + '</tbody></table>' +
      '</div>';
    window.print();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
