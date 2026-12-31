/**
 * =====================================================================
 * js/security.js — Sistem Anti-Cheat, Fullscreen & Screen Wake Lock
 * =====================================================================
 * Fitur utama:
 * - Screen Wake Lock API agar layar tidak mati sendiri selama 60 menit
 * - Heuristik pembeda LAYAR MATI vs PINDAH TAB/APLIKASI:
 *   * Jika Wake Lock release terjadi berdekatan dengan visibility hidden,
 *     diklasifikasikan sebagai kandidat layar mati (audit log, tidak
 *     menambah hitungan pelanggaran).
 *   * Jika kehilangan fokus saat halaman masih visible (split-screen /
 *     overlay / app switcher) atau perpindahan tab biasa, langsung
 *     dihitung pelanggaran nyata.
 * - Debounce event untuk menghindari hitungan ganda akibat notifikasi OS
 * - Beep peringatan via Web Audio API
 * - Proteksi klik kanan, copy/cut/paste, seleksi teks, DevTools shortcut,
 *   PrintScreen, navigasi mundur browser, dan kewajiban Fullscreen.
 */
(function() {
  const cfg = window.CBT_CONFIG || {};

  const state = {
    active: false,
    requireFullscreen: true,
    onViolation: null,         // callback(jenis, detail, isScreenOffCandidate)
    onFullscreenExit: null,    // callback(isFullscreen)
    wakeLock: null,
    wakeLockReleasedAt: 0,
    lastViolationAt: 0,
    isModalOpenInternal: false, // true saat modal zoom gambar dibuka
    focusCheckTimer: null,
    wasBlurred: false
  };

  function playWarningBeep() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      gain.gain.setValueAtTime(0.18, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.45);
    } catch (e) {
      // Abaikan jika browser memblokir autoplay audio
    }
  }

  async function requestWakeLock() {
    if (!('wakeLock' in navigator)) return false;
    try {
      if (state.wakeLock && !state.wakeLock.released) return true;
      state.wakeLock = await navigator.wakeLock.request('screen');
      state.wakeLock.addEventListener('release', function() {
        state.wakeLockReleasedAt = Date.now();
      });
      return true;
    } catch (e) {
      return false;
    }
  }

  async function releaseWakeLock() {
    try {
      if (state.wakeLock) {
        await state.wakeLock.release();
        state.wakeLock = null;
      }
    } catch (e) {}
  }

  function isFullscreen() {
    return !!(
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.mozFullScreenElement ||
      document.msFullscreenElement
    );
  }

  async function enterFullscreen() {
    const el = document.documentElement;
    try {
      if (el.requestFullscreen) {
        await el.requestFullscreen();
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
      } else if (el.msRequestFullscreen) {
        await el.msRequestFullscreen();
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  function triggerViolation(jenis, detail, isScreenOffCandidate) {
    if (!state.active) return;
    if (state.isModalOpenInternal) return;

    const now = Date.now();
    const debounceMs = cfg.VIOLATION_DEBOUNCE_MS || 1000;
    if (now - state.lastViolationAt < debounceMs) {
      return;
    }
    state.lastViolationAt = now;

    if (!isScreenOffCandidate) {
      playWarningBeep();
    }
    if (typeof state.onViolation === 'function') {
      state.onViolation(jenis, detail, !!isScreenOffCandidate);
    }
  }

  function handleVisibilityChange() {
    if (!state.active) return;
    if (document.visibilityState === 'hidden') {
      const now = Date.now();
      // Heuristik layar mati: wakeLock dilepas tepat bersamaan (< 1500ms) dengan hidden
      const wakeLockJustReleased = state.wakeLockReleasedAt > 0 &&
        Math.abs(now - state.wakeLockReleasedAt) < 1500;

      // Juga periksa jika perangkat mobile mengunci layar saat orientasi tidak berubah
      const isCandidate = wakeLockJustReleased;
      const jenis = isCandidate ? 'LAYAR_MATI_KANDIDAT' : 'PINDAH_TAB';
      const detail = isCandidate
        ? 'visibilityState=hidden bertepatan dengan WakeLock release (' + navigator.userAgent.slice(0, 60) + ')'
        : 'visibilityState=hidden tanpa WakeLock release bersamaan';
      triggerViolation(jenis, detail, isCandidate);
    } else if (document.visibilityState === 'visible') {
      // Minta ulang Wake Lock saat layar menyala kembali
      requestWakeLock();
      state.wasBlurred = false;
    }
  }

  function handleWindowBlur() {
    if (!state.active || state.isModalOpenInternal) return;
    state.wasBlurred = true;
    // Tunggu sebentar untuk melihat apakah visibilitychange ikut terpicu (membedakan layar mati vs overlay/split-screen)
    setTimeout(function() {
      if (!state.active || state.isModalOpenInternal) return;
      if (document.visibilityState === 'visible' && !document.hasFocus()) {
        triggerViolation(
          'KEHILANGAN_FOKUS',
          'window.blur saat dokumen masih visible (indikasi split-screen / floating app / klik di luar jendela)',
          false
        );
      }
    }, 350);
  }

  function handleWindowFocus() {
    state.wasBlurred = false;
  }

  function handlePageHide() {
    if (!state.active) return;
    const now = Date.now();
    const wakeLockJustReleased = state.wakeLockReleasedAt > 0 &&
      Math.abs(now - state.wakeLockReleasedAt) < 1500;
    if (!wakeLockJustReleased) {
      triggerViolation('PAGE_HIDE', 'Event pagehide terpicu selama sesi ujian', false);
    }
  }

  function handleFullscreenChange() {
    if (!state.active) return;
    if (typeof state.onFullscreenExit === 'function') {
      state.onFullscreenExit(isFullscreen());
    }
  }

  function handleContextMenu(e) {
    if (!state.active) return;
    e.preventDefault();
  }

  function handleCopyCutPaste(e) {
    if (!state.active) return;
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : '';
    // Tetap blokir copy/cut/paste pada area soal; izinkan mengetik biasa di input isian
    if (e.type === 'paste' || tag !== 'INPUT') {
      e.preventDefault();
    }
  }

  function handleDragStart(e) {
    if (!state.active) return;
    e.preventDefault();
  }

  function handleKeyDown(e) {
    if (!state.active) return;
    const key = String(e.key || '').toUpperCase();
    const ctrl = e.ctrlKey || e.metaKey;
    const shift = e.shiftKey;

    if (
      key === 'F12' ||
      key === 'PRINTSCREEN' ||
      (ctrl && shift && (key === 'I' || key === 'J' || key === 'C')) ||
      (ctrl && (key === 'U' || key === 'S' || key === 'P' || key === 'C' || key === 'V' || key === 'X'))
    ) {
      e.preventDefault();
      e.stopPropagation();
      if (key === 'PRINTSCREEN') {
        triggerViolation('SCREENSHOT_ATTEMPT', 'Tombol PrintScreen ditekan', false);
      }
      return false;
    }
  }

  function handleBeforeUnload(e) {
    if (!state.active) return;
    e.preventDefault();
    e.returnValue = 'Ujian sedang berlangsung. Yakin ingin keluar?';
    return e.returnValue;
  }

  function handlePopState() {
    if (!state.active) return;
    history.pushState({ cbtLock: true }, '', window.location.href);
  }

  function start(options) {
    options = options || {};
    state.active = true;
    state.requireFullscreen = options.requireFullscreen !== false;
    state.onViolation = options.onViolation || null;
    state.onFullscreenExit = options.onFullscreenExit || null;

    document.body.classList.add('exam-protected', 'exam-print-blocked');

    // Kunci history agar tombol back browser tidak keluar dari ujian
    history.pushState({ cbtLock: true }, '', window.location.href);

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);
    window.addEventListener('pagehide', handlePageHide);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('copy', handleCopyCutPaste);
    document.addEventListener('cut', handleCopyCutPaste);
    document.addEventListener('paste', handleCopyCutPaste);
    document.addEventListener('dragstart', handleDragStart);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('popstate', handlePopState);

    // Pengecekan berkala hasFocus() untuk menangkap split-screen / overlay tertentu
    if (state.focusCheckTimer) clearInterval(state.focusCheckTimer);
    state.focusCheckTimer = setInterval(function() {
      if (!state.active || state.isModalOpenInternal) return;
      if (document.visibilityState === 'visible' && !document.hasFocus()) {
        if (!state.wasBlurred) {
          state.wasBlurred = true;
          triggerViolation('KEHILANGAN_FOKUS', 'document.hasFocus() = false saat ujian visible', false);
        }
      }
    }, 3000);

    requestWakeLock();
  }

  function stop() {
    state.active = false;
    document.body.classList.remove('exam-protected', 'exam-print-blocked');

    document.removeEventListener('visibilitychange', handleVisibilityChange);
    window.removeEventListener('blur', handleWindowBlur);
    window.removeEventListener('focus', handleWindowFocus);
    window.removeEventListener('pagehide', handlePageHide);
    document.removeEventListener('fullscreenchange', handleFullscreenChange);
    document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
    document.removeEventListener('contextmenu', handleContextMenu);
    document.removeEventListener('copy', handleCopyCutPaste);
    document.removeEventListener('cut', handleCopyCutPaste);
    document.removeEventListener('paste', handleCopyCutPaste);
    document.removeEventListener('dragstart', handleDragStart);
    document.removeEventListener('keydown', handleKeyDown, true);
    window.removeEventListener('beforeunload', handleBeforeUnload);
    window.removeEventListener('popstate', handlePopState);

    if (state.focusCheckTimer) {
      clearInterval(state.focusCheckTimer);
      state.focusCheckTimer = null;
    }
    releaseWakeLock();
  }

  function setInternalModalOpen(isOpen) {
    state.isModalOpenInternal = !!isOpen;
  }

  window.CBTSecurity = {
    start: start,
    stop: stop,
    enterFullscreen: enterFullscreen,
    isFullscreen: isFullscreen,
    requestWakeLock: requestWakeLock,
    setInternalModalOpen: setInternalModalOpen,
    playWarningBeep: playWarningBeep,
    triggerViolation: triggerViolation
  };
})();
