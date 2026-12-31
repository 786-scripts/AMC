/**
 * =====================================================================
 * js/exam.js — Kontroler Utama Ujian Peserta (Offline-First CBT)
 * =====================================================================
 */
(function() {
  const cfg = window.CBT_CONFIG || {};
  const api = window.CBTApi;
  const sec = window.CBTSecurity;

  const LS_KEY_SESSION = 'cbt_math_session_v1';
  const LS_KEY_ANSWERS_PREFIX = 'cbt_math_answers_';
  const LS_KEY_VIOLATION_PREFIX = 'cbt_math_vio_';
  const LS_KEY_QUEUE_PREFIX = 'cbt_math_queue_';

  const app = {
    publicConfig: null,
    sessionToken: null,
    peserta: null,
    examConfig: null,
    idSesi: null,
    questions: [],
    answers: {},         // { [id_soal]: { jawaban: '', ragu: false, ts: number } }
    currentIndex: 0,
    fontScale: 'md',
    serverOffsetMs: 0,   // server_ms - Date.now()
    endTimeMs: 0,
    violationCount: 0,
    maxViolations: 3,
    wajibFullscreen: true,
    pendingSync: false,
    isSyncing: false,
    syncDebounceTimer: null,
    syncIntervalTimer: null,
    heartbeatTimer: null,
    countdownTimer: null,
    fsGraceTimer: null,
    examFinished: false
  };

  function $(id) { return document.getElementById(id); }

  function showView(viewId) {
    ['view-login', 'view-confirm', 'view-exam', 'view-finish'].forEach(function(id) {
      const el = $(id);
      if (el) el.classList.toggle('hidden', id !== viewId);
    });
  }

  function showLoading(msg) {
    $('loading-text').textContent = msg || 'Memproses...';
    $('modal-loading').classList.remove('hidden');
  }

  function hideLoading() {
    $('modal-loading').classList.add('hidden');
  }

  function setSyncIndicator(mode, label) {
    const dot = $('sync-dot');
    const txt = $('sync-label');
    if (dot) {
      dot.className = 'sync-dot ' + mode;
    }
    if (txt) {
      txt.textContent = label || (mode === 'synced' ? 'Tersinkronisasi' : mode === 'local' ? 'Menyimpan lokal' : 'Offline — antrean kirim');
    }
  }

  function storageKey(prefix) {
    return prefix + (app.peserta ? app.peserta.id_peserta : 'anon');
  }

  function saveLocalState() {
    if (!app.peserta) return;
    try {
      localStorage.setItem(storageKey(LS_KEY_ANSWERS_PREFIX), JSON.stringify(app.answers));
      localStorage.setItem(storageKey(LS_KEY_VIOLATION_PREFIX), String(app.violationCount));
    } catch (e) {}
  }

  function loadLocalAnswers() {
    if (!app.peserta) return {};
    try {
      const raw = localStorage.getItem(storageKey(LS_KEY_ANSWERS_PREFIX));
      return raw ? JSON.parse(raw) : {};
    } catch (e) { return {}; }
  }

  function loadLocalViolations() {
    if (!app.peserta) return 0;
    try {
      return Number(localStorage.getItem(storageKey(LS_KEY_VIOLATION_PREFIX))) || 0;
    } catch (e) { return 0; }
  }

  function saveSessionMeta() {
    try {
      localStorage.setItem(LS_KEY_SESSION, JSON.stringify({
        sessionToken: app.sessionToken,
        peserta: app.peserta,
        examConfig: app.examConfig,
        idSesi: app.idSesi
      }));
    } catch (e) {}
  }

  function clearSessionMeta() {
    try {
      localStorage.removeItem(LS_KEY_SESSION);
    } catch (e) {}
  }

  function loadSessionMeta() {
    try {
      const raw = localStorage.getItem(LS_KEY_SESSION);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  /* =================================================================
   * INISIALISASI HALAMAN & CEK KONEKSI
   * ================================================================= */
  async function init() {
    api.applyLogoWithFallback($('login-logo'));
    api.applyLogoWithFallback($('confirm-logo'));
    api.applyLogoWithFallback($('exam-logo'));

    bindEvents();
    checkBrowserReadiness();

    try {
      const res = await api.apiGet('getPublicConfig');
      if (res && res.ok) {
        app.publicConfig = res.config;
        app.serverOffsetMs = (Number(res.server_ms) || Date.now()) - Date.now();
        document.title = res.config.nama_ujian || cfg.DEFAULT_APP_NAME;
        $('login-app-name').textContent = res.config.nama_ujian || cfg.DEFAULT_APP_NAME;
        $('confirm-app-name').textContent = res.config.nama_ujian || cfg.DEFAULT_APP_NAME;
        $('exam-header-name').textContent = res.config.nama_ujian || cfg.DEFAULT_APP_NAME;

        const tokenWrap = $('token-field-wrap');
        if (res.config.token_aktif === 'TIDAK') {
          tokenWrap.classList.add('hidden');
          $('login-token').removeAttribute('required');
        } else {
          tokenWrap.classList.remove('hidden');
        }

        $('conn-dot').className = 'sync-dot synced';
        $('conn-text').textContent = res.config.status_ujian === 'BUKA'
          ? 'Server terhubung • Ujian DIBUKA'
          : 'Server terhubung • Ujian DITUTUP';
      }
    } catch (err) {
      $('conn-dot').className = 'sync-dot offline';
      $('conn-text').textContent = err.message || 'Gagal terhubung ke server';
    }

    // Jika ada sesi tersimpan (mis. halaman tidak sengaja ter-refresh), arahkan ke Konfirmasi / Lanjutkan
    const saved = loadSessionMeta();
    if (saved && saved.sessionToken && saved.peserta) {
      app.sessionToken = saved.sessionToken;
      app.peserta = saved.peserta;
      app.examConfig = saved.examConfig || app.publicConfig || {};
      app.idSesi = saved.idSesi || null;
      if (app.idSesi) {
        await startOrResumeExamFlow(true);
      } else {
        populateConfirmView();
        showView('view-confirm');
      }
    }
  }

  function checkBrowserReadiness() {
    const badge = $('browser-badge');
    const hasWakeLock = 'wakeLock' in navigator;
    const hasFS = !!document.documentElement.requestFullscreen;
    if (hasWakeLock && hasFS) {
      badge.textContent = 'Browser Siap';
      badge.className = 'px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold';
    } else {
      badge.textContent = 'Disarankan Chrome/Edge';
      badge.className = 'px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold';
    }
  }

  function bindEvents() {
    $('toggle-password').addEventListener('click', function() {
      const inp = $('login-password');
      const isPw = inp.type === 'password';
      inp.type = isPw ? 'text' : 'password';
      this.textContent = isPw ? 'Tutup' : 'Lihat';
    });

    $('login-form').addEventListener('submit', handleLoginSubmit);

    $('agree-rules').addEventListener('change', function() {
      $('btn-start-exam').disabled = !this.checked;
    });

    $('btn-logout-confirm').addEventListener('click', async function() {
      if (app.peserta && app.sessionToken) {
        try { await api.apiPost('logoutPeserta', { id_peserta: app.peserta.id_peserta, session_token: app.sessionToken }); } catch (e) {}
      }
      clearSessionMeta();
      app.sessionToken = null;
      app.peserta = null;
      showView('view-login');
    });

    $('btn-start-exam').addEventListener('click', function() {
      startOrResumeExamFlow(false);
    });

    // Kontrol font A- / A / A+
    document.querySelectorAll('.font-btn').forEach(function(btn) {
      btn.addEventListener('click', function() {
        app.fontScale = this.dataset.font;
        const body = $('question-body');
        body.classList.remove('font-scale-sm', 'font-scale-md', 'font-scale-lg');
        body.classList.add('font-scale-' + app.fontScale);
        document.querySelectorAll('.font-btn').forEach(function(b) {
          b.classList.remove('bg-blue-100', 'text-blue-800');
        });
        this.classList.add('bg-blue-100', 'text-blue-800');
      });
    });

    // Navigasi soal
    $('btn-prev').addEventListener('click', function() {
      if (app.currentIndex > 0) goToQuestion(app.currentIndex - 1);
    });
    $('btn-next').addEventListener('click', function() {
      if (app.currentIndex < app.questions.length - 1) goToQuestion(app.currentIndex + 1);
    });
    $('chk-ragu').addEventListener('change', function() {
      const q = app.questions[app.currentIndex];
      if (!q) return;
      ensureAnswerEntry(q.id_soal);
      app.answers[q.id_soal].ragu = this.checked;
      app.answers[q.id_soal].ts = Date.now();
      onAnswerChanged();
    });

    // Drawer mobile
    $('btn-open-drawer').addEventListener('click', function() { $('drawer-overlay').classList.remove('hidden'); });
    $('btn-close-drawer').addEventListener('click', function() { $('drawer-overlay').classList.add('hidden'); });
    $('drawer-overlay').addEventListener('click', function(e) {
      if (e.target === this) this.classList.add('hidden');
    });

    // Zoom gambar internal
    $('q-image').addEventListener('click', function() {
      if (!this.src) return;
      sec.setInternalModalOpen(true);
      $('zoom-img-target').src = this.src;
      $('modal-image-zoom').classList.remove('hidden');
    });
    $('btn-close-zoom').addEventListener('click', closeZoomModal);
    $('modal-image-zoom').addEventListener('click', function(e) {
      if (e.target === this) closeZoomModal();
    });

    // Tombol selesai
    [$('btn-finish-inline'), $('btn-finish-sidebar'), $('btn-finish-drawer')].forEach(function(btn) {
      btn.addEventListener('click', openSubmitConfirmModal);
    });
    $('btn-cancel-submit').addEventListener('click', function() {
      $('modal-submit-confirm').classList.add('hidden');
    });
    $('chk-confirm-submit').addEventListener('change', function() {
      $('btn-do-submit').disabled = !this.checked;
    });
    $('btn-do-submit').addEventListener('click', function() {
      $('modal-submit-confirm').classList.add('hidden');
      submitExamFinal();
    });

    // Modal pelanggaran & fullscreen
    $('btn-ack-violation').addEventListener('click', function() {
      $('modal-violation').classList.add('hidden');
      if (app.wajibFullscreen && !sec.isFullscreen()) {
        sec.enterFullscreen();
      }
      sec.requestWakeLock();
    });
    $('btn-reenter-fs').addEventListener('click', async function() {
      const ok = await sec.enterFullscreen();
      if (ok) {
        stopFullscreenGraceTimer();
        $('modal-fullscreen').classList.add('hidden');
      }
    });

    $('btn-back-login').addEventListener('click', function() {
      clearSessionMeta();
      window.location.reload();
    });

    window.addEventListener('online', function() {
      if (!app.examFinished && app.idSesi) {
        flushSyncQueue();
      }
    });
    window.addEventListener('offline', function() {
      if (!app.examFinished && app.idSesi) {
        setSyncIndicator('offline', 'Offline — antrean kirim');
      }
    });
  }

  function closeZoomModal() {
    $('modal-image-zoom').classList.add('hidden');
    setTimeout(function() { sec.setInternalModalOpen(false); }, 150);
  }

  /* =================================================================
   * LOGIN & KONFIRMASI
   * ================================================================= */
  async function handleLoginSubmit(e) {
    e.preventDefault();
    const alertEl = $('login-alert');
    alertEl.classList.add('hidden');

    const username = $('login-username').value.trim();
    const password = $('login-password').value;
    const token = $('login-token').value.trim().toUpperCase();
    const saved = loadSessionMeta();

    $('btn-login').disabled = true;
    showLoading('Memverifikasi akun peserta...');

    try {
      const res = await api.apiPost('loginPeserta', {
        username: username,
        password: password,
        token_ujian: token,
        device_info: navigator.userAgent.slice(0, 140),
        existing_session_token: saved ? saved.sessionToken : ''
      });

      if (!res.ok) {
        alertEl.textContent = res.error || 'Gagal login.';
        alertEl.classList.remove('hidden');
        return;
      }

      if (res.already_finished) {
        renderFinishView(res.finish_data);
        showView('view-finish');
        return;
      }

      app.sessionToken = res.session_token;
      app.peserta = res.peserta;
      app.examConfig = res.exam_config;
      app.serverOffsetMs = (Number(res.server_ms) || Date.now()) - Date.now();
      saveSessionMeta();

      populateConfirmView();
      showView('view-confirm');
    } catch (err) {
      alertEl.textContent = err.message || 'Tidak dapat terhubung ke server.';
      alertEl.classList.remove('hidden');
    } finally {
      hideLoading();
      $('btn-login').disabled = false;
    }
  }

  function populateConfirmView() {
    const p = app.peserta;
    const ec = app.examConfig || {};
    $('confirm-app-name').textContent = ec.nama_ujian || cfg.DEFAULT_APP_NAME;
    $('cf-nama').textContent = p.nama_lengkap;
    $('cf-sekolah').textContent = p.asal_sekolah || '-';
    $('cf-jenjang-level').textContent = p.jenjang + ' — Level ' + p.level;
    $('cf-paket-info').textContent = (ec.jumlah_soal || 30) + ' Soal • ' + (ec.durasi_menit || 60) + ' Menit';
    $('cf-batas').textContent = ec.batas_pelanggaran || 3;
    $('agree-rules').checked = false;
    $('btn-start-exam').disabled = true;
    $('confirm-error').classList.add('hidden');
  }

  /* =================================================================
   * MULAI / RESUME UJIAN
   * ================================================================= */
  async function startOrResumeExamFlow(isAutoResume) {
    if (!isAutoResume) {
      showLoading('Menyiapkan paket soal Anda...');
    }
    try {
      const res = await api.apiPost('startOrResumeExam', {
        id_peserta: app.peserta.id_peserta,
        session_token: app.sessionToken
      });

      if (!res.ok) {
        if (res.code === 'SESSION_INVALID') {
          clearSessionMeta();
          showView('view-login');
          $('login-alert').textContent = res.error;
          $('login-alert').classList.remove('hidden');
          return;
        }
        $('confirm-error').textContent = res.error || 'Gagal memuat soal.';
        $('confirm-error').classList.remove('hidden');
        showView('view-confirm');
        return;
      }

      if (res.finished) {
        clearSessionMeta();
        renderFinishView(res.finish_data);
        showView('view-finish');
        return;
      }

      app.idSesi = res.id_sesi;
      app.questions = res.questions || [];
      app.serverOffsetMs = (Number(res.server_ms) || Date.now()) - Date.now();
      app.endTimeMs = Number(res.waktu_selesai_ms) || 0;
      app.maxViolations = Number(res.batas_pelanggaran) || 3;
      app.wajibFullscreen = res.wajib_fullscreen !== 'TIDAK';

      // Sinkronisasi ganda pelanggaran (ambil nilai terbesar antara server & local)
      const localVio = loadLocalViolations();
      app.violationCount = Math.max(Number(res.jumlah_pelanggaran) || 0, localVio);

      // Gabungkan jawaban draft server & localStorage berdasarkan timestamp terbaru
      const localAns = loadLocalAnswers();
      const serverAns = res.draft_answers || {};
      const merged = {};
      const allKeys = new Set(Object.keys(serverAns).concat(Object.keys(localAns)));
      allKeys.forEach(function(qid) {
        const s = serverAns[qid];
        const l = localAns[qid];
        if (s && l) {
          merged[qid] = (Number(l.ts) || 0) >= (Number(s.ts) || 0) ? l : s;
        } else {
          merged[qid] = l || s;
        }
      });
      app.answers = merged;
      saveSessionMeta();
      saveLocalState();

      // Update header ujian
      $('exam-header-name').textContent = (app.examConfig && app.examConfig.nama_ujian) || cfg.DEFAULT_APP_NAME;
      $('exam-header-badge').textContent = app.peserta.nama_lengkap + ' • ' + app.peserta.jenjang + ' Lv.' + app.peserta.level;
      $('sidebar-total-label').textContent = app.questions.length + ' soal';
      updateViolationBadge();

      showView('view-exam');
      renderQuestionGrids();
      goToQuestion(0);
      startTimers();

      if (app.wajibFullscreen) {
        sec.enterFullscreen();
      }
      sec.start({
        requireFullscreen: app.wajibFullscreen,
        onViolation: handleViolationDetected,
        onFullscreenExit: handleFullscreenStatusChange
      });

      setSyncIndicator(navigator.onLine ? 'synced' : 'offline',
        navigator.onLine ? 'Tersinkronisasi' : 'Offline — antrean kirim');
    } catch (err) {
      $('confirm-error').textContent = err.message || 'Gagal memulai ujian.';
      $('confirm-error').classList.remove('hidden');
      showView('view-confirm');
    } finally {
      hideLoading();
    }
  }

  /* =================================================================
   * RENDER SOAL & NAVIGASI
   * ================================================================= */
  function ensureAnswerEntry(qid) {
    if (!app.answers[qid]) {
      app.answers[qid] = { jawaban: '', ragu: false, ts: Date.now() };
    }
  }

  function goToQuestion(idx) {
    if (idx < 0 || idx >= app.questions.length) return;
    app.currentIndex = idx;
    const q = app.questions[idx];
    const entry = app.answers[q.id_soal] || { jawaban: '', ragu: false };

    $('q-current-num').textContent = idx + 1;
    $('q-type-badge').textContent = q.tipe_soal === 'ISIAN' ? 'Isian Singkat' : 'Pilihan Ganda';

    const qTextEl = $('q-text');
    qTextEl.innerHTML = api.escapeHtml(q.pertanyaan).replace(/\n/g, '<br>');

    // Gambar
    const imgWrap = $('q-image-wrap');
    const imgEl = $('q-image');
    if (q.url_gambar) {
      imgEl.src = api.formatDriveImageUrl(q.url_gambar);
      imgWrap.classList.remove('hidden');
    } else {
      imgEl.src = '';
      imgWrap.classList.add('hidden');
    }

    // Opsi PG / Isian
    const optContainer = $('q-options');
    optContainer.innerHTML = '';

    if (q.tipe_soal === 'ISIAN') {
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.value = entry.jawaban || '';
      inp.placeholder = 'Ketik jawaban Anda di sini...';
      inp.className = 'w-full sm:w-80 px-4 py-3 rounded-xl border-2 border-slate-300 focus:border-blue-600 focus:ring-2 focus:ring-blue-100 outline-none text-base font-semibold';
      inp.addEventListener('input', function() {
        ensureAnswerEntry(q.id_soal);
        app.answers[q.id_soal].jawaban = this.value;
        app.answers[q.id_soal].ts = Date.now();
        onAnswerChanged();
      });
      optContainer.appendChild(inp);
    } else {
      (q.opsi || []).forEach(function(opt) {
        const isSelected = String(entry.jawaban || '').toUpperCase() === String(opt.orig_key).toUpperCase();
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'option-card w-full text-left flex items-start gap-3.5 p-3.5 sm:p-4 rounded-xl border-2 border-slate-200 bg-white ' + (isSelected ? 'selected' : '');
        card.innerHTML =
          '<span class="option-badge w-8 h-8 rounded-full border-2 border-slate-300 flex items-center justify-center font-bold text-sm shrink-0 mt-0.5">' +
          api.escapeHtml(opt.label) +
          '</span>' +
          '<span class="flex-1 break-words pt-0.5">' +
          api.escapeHtml(opt.text).replace(/\n/g, '<br>') +
          '</span>';
        card.addEventListener('click', function() {
          ensureAnswerEntry(q.id_soal);
          app.answers[q.id_soal].jawaban = opt.orig_key;
          app.answers[q.id_soal].ts = Date.now();
          optContainer.querySelectorAll('.option-card').forEach(function(c) { c.classList.remove('selected'); });
          card.classList.add('selected');
          onAnswerChanged();
        });
        optContainer.appendChild(card);
      });
    }

    $('chk-ragu').checked = !!entry.ragu;
    $('btn-prev').disabled = idx === 0;
    const isLast = idx === app.questions.length - 1;
    $('btn-next').classList.toggle('hidden', isLast);
    $('btn-finish-inline').classList.toggle('hidden', !isLast);

    api.renderMathInElementSafe($('question-body'));
    renderQuestionGrids();
    $('drawer-overlay').classList.add('hidden');
  }

  function renderQuestionGrids() {
    let answered = 0;
    let ragu = 0;
    let empty = 0;

    const buildGrid = function(container) {
      if (!container) return;
      container.innerHTML = '';
      app.questions.forEach(function(q, idx) {
        const entry = app.answers[q.id_soal] || {};
        const hasAns = entry.jawaban && String(entry.jawaban).trim() !== '';
        const isRagu = !!entry.ragu;

        let cls = 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200';
        if (isRagu) {
          cls = 'bg-amber-400 text-amber-950 border-amber-500';
        } else if (hasAns) {
          cls = 'bg-emerald-600 text-white border-emerald-700';
        }
        if (idx === app.currentIndex) {
          cls += ' active-q';
        }

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'q-num-btn h-10 rounded-lg border font-bold text-sm ' + cls;
        btn.textContent = idx + 1;
        btn.addEventListener('click', function() { goToQuestion(idx); });
        container.appendChild(btn);
      });
    };

    app.questions.forEach(function(q) {
      const entry = app.answers[q.id_soal] || {};
      const hasAns = entry.jawaban && String(entry.jawaban).trim() !== '';
      if (entry.ragu) ragu++;
      if (hasAns) answered++;
      else empty++;
    });

    buildGrid($('question-grid-desktop'));
    buildGrid($('question-grid-mobile'));

    ['', 'm-'].forEach(function(prefix) {
      if ($(prefix + 'stat-answered')) $(prefix + 'stat-answered').textContent = answered;
      if ($(prefix + 'stat-ragu')) $(prefix + 'stat-ragu').textContent = ragu;
      if ($(prefix + 'stat-empty')) $(prefix + 'stat-empty').textContent = empty;
    });
  }

  /* =================================================================
   * OFFLINE-FIRST SYNC & RETRY QUEUE
   * ================================================================= */
  function onAnswerChanged() {
    saveLocalState();
    renderQuestionGrids();
    app.pendingSync = true;
    setSyncIndicator(navigator.onLine ? 'local' : 'offline',
      navigator.onLine ? 'Menyimpan lokal...' : 'Offline — antrean kirim');

    if (app.syncDebounceTimer) clearTimeout(app.syncDebounceTimer);
    app.syncDebounceTimer = setTimeout(function() {
      flushSyncQueue();
    }, cfg.SYNC_DEBOUNCE_MS || 2500);
  }

  async function flushSyncQueue() {
    if (app.examFinished || app.isSyncing || !app.idSesi) return;
    if (!navigator.onLine) {
      setSyncIndicator('offline', 'Offline — antrean kirim');
      return;
    }

    app.isSyncing = true;
    try {
      const res = await api.apiPost('syncAnswers', {
        id_peserta: app.peserta.id_peserta,
        session_token: app.sessionToken,
        answers: app.answers
      });

      if (res && res.ok) {
        if (res.force_finished && res.finish_response) {
          finishExamUI(res.finish_response.finish_data);
          return;
        }
        if (res.waktu_selesai_ms) app.endTimeMs = Number(res.waktu_selesai_ms);
        if (res.server_ms) app.serverOffsetMs = Number(res.server_ms) - Date.now();
        app.pendingSync = false;
        setSyncIndicator('synced', 'Tersinkronisasi');
      } else if (res && res.code === 'SESSION_INVALID') {
        handleSessionInvalid(res.error);
      }
    } catch (err) {
      setSyncIndicator('offline', 'Offline — antrean kirim');
    } finally {
      app.isSyncing = false;
    }
  }

  /* =================================================================
   * TIMER, HEARTBEAT & ANTI-CHEAT
   * ================================================================= */
  function startTimers() {
    stopTimers();

    app.countdownTimer = setInterval(function() {
      if (app.examFinished) return;
      const nowServerMs = Date.now() + app.serverOffsetMs;
      const remainingSec = Math.max(0, Math.floor((app.endTimeMs - nowServerMs) / 1000));
      const tb = $('timer-box');
      tb.textContent = api.formatDuration(remainingSec);

      tb.classList.remove('timer-warning', 'timer-danger');
      if (remainingSec <= 300) {
        tb.classList.add('timer-danger');
      } else if (remainingSec <= 600) {
        tb.classList.add('timer-warning');
      }

      if (remainingSec <= 0) {
        submitExamFinal();
      }
    }, 1000);

    app.syncIntervalTimer = setInterval(function() {
      if (app.pendingSync && navigator.onLine && !app.examFinished) {
        flushSyncQueue();
      }
    }, cfg.SYNC_INTERVAL_MS || 20000);

    app.heartbeatTimer = setInterval(sendHeartbeat, cfg.HEARTBEAT_INTERVAL_MS || 30000);
  }

  function stopTimers() {
    if (app.countdownTimer) clearInterval(app.countdownTimer);
    if (app.syncIntervalTimer) clearInterval(app.syncIntervalTimer);
    if (app.heartbeatTimer) clearInterval(app.heartbeatTimer);
    stopFullscreenGraceTimer();
  }

  async function sendHeartbeat() {
    if (app.examFinished || !navigator.onLine || !app.idSesi) return;
    try {
      const res = await api.apiPost('heartbeat', {
        id_peserta: app.peserta.id_peserta,
        session_token: app.sessionToken
      });
      if (res && res.ok) {
        if (res.force_finished && res.finish_response) {
          finishExamUI(res.finish_response.finish_data);
          return;
        }
        if (res.waktu_selesai_ms) app.endTimeMs = Number(res.waktu_selesai_ms);
        if (res.server_ms) app.serverOffsetMs = Number(res.server_ms) - Date.now();
        if (typeof res.jumlah_pelanggaran === 'number') {
          app.violationCount = res.jumlah_pelanggaran;
          saveLocalState();
          updateViolationBadge();
        }
      } else if (res && res.code === 'SESSION_INVALID') {
        handleSessionInvalid(res.error);
      }
    } catch (e) {}
  }

  function updateViolationBadge() {
    const el = $('violation-count');
    const badge = $('violation-badge');
    if (!el || !badge) return;
    el.textContent = app.violationCount + '/' + app.maxViolations;
    if (app.violationCount >= app.maxViolations) {
      badge.className = 'px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-bold flex items-center gap-1';
    } else if (app.violationCount > 0) {
      badge.className = 'px-2.5 py-1.5 rounded-lg bg-amber-100 border border-amber-400 text-amber-900 text-xs font-bold flex items-center gap-1';
    } else {
      badge.className = 'px-2.5 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1';
    }
  }

  async function handleViolationDetected(jenis, detail, isScreenOffCandidate) {
    if (app.examFinished) return;

    if (!isScreenOffCandidate) {
      app.violationCount = Math.min(app.maxViolations, app.violationCount + 1);
      saveLocalState();
      updateViolationBadge();

      if (app.violationCount < app.maxViolations) {
        const remaining = app.maxViolations - app.violationCount;
        $('vio-modal-count').textContent = 'Pelanggaran ' + app.violationCount + ' dari ' + app.maxViolations;
        $('vio-modal-desc').textContent = 'Terdeteksi aktivitas: ' + jenis.replace(/_/g, ' ') + '. Tetap fokus di halaman ujian.';
        $('vio-remaining').textContent = remaining;
        $('modal-violation').classList.remove('hidden');
      }
    }

    try {
      const res = await api.apiPost('logViolation', {
        id_peserta: app.peserta.id_peserta,
        session_token: app.sessionToken,
        jenis_pelanggaran: jenis,
        detail_event: detail,
        is_screen_off_candidate: isScreenOffCandidate,
        answers: app.answers
      });

      if (res && res.ok) {
        if (typeof res.jumlah_pelanggaran === 'number' && !isScreenOffCandidate) {
          app.violationCount = res.jumlah_pelanggaran;
          saveLocalState();
          updateViolationBadge();
        }
        if (res.auto_submitted && res.finish_response) {
          finishExamUI(res.finish_response.finish_data);
          return;
        }
      }
    } catch (e) {
      // Jika offline saat pelanggaran ke-3, tetap kunci lokal
      if (!isScreenOffCandidate && app.violationCount >= app.maxViolations) {
        submitExamFinal();
      }
    }
  }

  function handleFullscreenStatusChange(isFs) {
    if (app.examFinished || !app.wajibFullscreen) return;
    if (isFs) {
      stopFullscreenGraceTimer();
      $('modal-fullscreen').classList.add('hidden');
      return;
    }

    // Tampilkan hitung mundur kembali ke fullscreen
    let secLeft = cfg.FULLSCREEN_GRACE_SECONDS || 8;
    $('fs-countdown').textContent = secLeft;
    $('modal-fullscreen').classList.remove('hidden');

    stopFullscreenGraceTimer();
    app.fsGraceTimer = setInterval(function() {
      secLeft--;
      $('fs-countdown').textContent = Math.max(0, secLeft);
      if (secLeft <= 0) {
        stopFullscreenGraceTimer();
        $('modal-fullscreen').classList.add('hidden');
        sec.triggerViolation('KELUAR_FULLSCREEN', 'Tidak kembali ke mode layar penuh setelah grace period', false);
      }
    }, 1000);
  }

  function stopFullscreenGraceTimer() {
    if (app.fsGraceTimer) {
      clearInterval(app.fsGraceTimer);
      app.fsGraceTimer = null;
    }
  }

  function handleSessionInvalid(msg) {
    sec.stop();
    stopTimers();
    clearSessionMeta();
    alert(msg || 'Sesi berakhir. Silakan login kembali.');
    window.location.reload();
  }

  /* =================================================================
   * PENGUMPULAN AKHIR
   * ================================================================= */
  function openSubmitConfirmModal() {
    let answered = 0, ragu = 0, empty = 0;
    app.questions.forEach(function(q) {
      const e = app.answers[q.id_soal] || {};
      const hasAns = e.jawaban && String(e.jawaban).trim() !== '';
      if (e.ragu) ragu++;
      if (hasAns) answered++;
      else empty++;
    });
    $('sc-answered').textContent = answered;
    $('sc-ragu').textContent = ragu;
    $('sc-empty').textContent = empty;
    $('chk-confirm-submit').checked = false;
    $('btn-do-submit').disabled = true;
    $('modal-submit-confirm').classList.remove('hidden');
  }

  async function submitExamFinal() {
    if (app.examFinished) return;
    showLoading('Mengumpulkan jawaban dan menghitung nilai...');
    try {
      const res = await api.apiPost('submitExam', {
        id_peserta: app.peserta.id_peserta,
        session_token: app.sessionToken,
        answers: app.answers
      });
      if (res && res.ok && res.finish_data) {
        finishExamUI(res.finish_data);
      } else {
        alert((res && res.error) || 'Gagal mengumpulkan jawaban. Silakan coba lagi.');
      }
    } catch (err) {
      alert('Koneksi terputus saat submit. Jawaban tersimpan aman di perangkat. Silakan tekan tombol Selesai lagi setelah internet aktif.');
    } finally {
      hideLoading();
    }
  }

  function finishExamUI(data) {
    app.examFinished = true;
    stopTimers();
    sec.stop();
    $('modal-violation').classList.add('hidden');
    $('modal-fullscreen').classList.add('hidden');
    $('modal-submit-confirm').classList.add('hidden');
    clearSessionMeta();
    renderFinishView(data);
    showView('view-finish');
  }

  function renderFinishView(data) {
    data = data || {};
    const banner = $('finish-banner');
    const icon = $('finish-icon');
    const title = $('finish-title');
    const sub = $('finish-subtitle');

    const status = String(data.status_sesi || 'SELESAI').toUpperCase();
    let labelStatus = 'Selesai';
    if (status === 'AUTO_SUBMIT_PELANGGARAN') {
      banner.className = 'px-6 py-7 bg-red-600 text-white';
      icon.innerHTML = '&#9888;';
      title.textContent = 'Ujian Dihentikan';
      sub.textContent = 'Batas maksimal pelanggaran tercapai. Jawaban terakhir Anda telah dikirim otomatis.';
      labelStatus = 'Auto-Submit (Pelanggaran)';
    } else if (status === 'AUTO_SUBMIT_WAKTU') {
      banner.className = 'px-6 py-7 bg-amber-600 text-white';
      icon.innerHTML = '&#9201;';
      title.textContent = 'Waktu Habis';
      sub.textContent = 'Ujian dikumpulkan otomatis karena waktu pengerjaan telah berakhir.';
      labelStatus = 'Auto-Submit (Waktu Habis)';
    } else if (status === 'FORCE_SUBMIT') {
      banner.className = 'px-6 py-7 bg-slate-700 text-white';
      icon.innerHTML = '&#10003;';
      title.textContent = 'Ujian Diselesaikan Pengawas';
      sub.textContent = 'Sesi ujian Anda telah ditutup oleh pengawas.';
      labelStatus = 'Force Submit';
    } else {
      banner.className = 'px-6 py-7 bg-emerald-600 text-white';
      icon.innerHTML = '&#10003;';
      title.textContent = 'Ujian Selesai';
      sub.textContent = 'Terima kasih telah mengerjakan ujian dengan jujur.';
      labelStatus = 'Selesai';
    }

    $('fn-nama').textContent = data.nama_lengkap || (app.peserta && app.peserta.nama_lengkap) || '-';
    $('fn-jenjang').textContent = (data.jenjang || '-') + ' Level ' + (data.level || '-');
    $('fn-terjawab').textContent = (data.terjawab !== undefined ? data.terjawab : '-') + ' soal';
    $('fn-status').textContent = labelStatus;
    $('fn-waktu').textContent = api.formatWibDateTime(data.waktu_submit);

    const scoreBox = $('finish-score-box');
    if (data.tampilkan_nilai && data.nilai_akhir !== null && data.nilai_akhir !== undefined) {
      $('finish-score-value').textContent = Number(data.nilai_akhir).toFixed(2);
      scoreBox.classList.remove('hidden');
    } else {
      scoreBox.classList.add('hidden');
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
