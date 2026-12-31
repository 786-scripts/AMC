/**
 * =====================================================================
 * js/api.js — Klien API CORS-Safe & Helper Utilitas Bersama
 * =====================================================================
 */
(function() {
  const cfg = window.CBT_CONFIG || {};

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * Memasang src logo dengan fallback berlapis:
   * assets/logo.jpg -> Drive thumbnail -> lh3.googleusercontent.com
   */
  function applyLogoWithFallback(imgEl) {
    if (!imgEl) return;
    const urls = Array.isArray(cfg.LOGO_URLS) && cfg.LOGO_URLS.length > 0
      ? cfg.LOGO_URLS.slice()
      : [
          'https://drive.google.com/thumbnail?id=1MmAQ6xT-TP1AMZ8K3TndrRa0Va_yN3d0&sz=w500',
          'https://lh3.googleusercontent.com/d/1MmAQ6xT-TP1AMZ8K3TndrRa0Va_yN3d0'
        ];
    let idx = 0;
    imgEl.onerror = function() {
      idx++;
      if (idx < urls.length) {
        imgEl.src = urls[idx];
      } else {
        imgEl.onerror = null;
        imgEl.style.display = 'none';
      }
    };
    imgEl.src = urls[0];
  }

  /**
   * Render teks matematika menggunakan KaTeX ($...$ dan $$...$$)
   */
  function renderMathInElementSafe(el) {
    if (!el) return;
    if (typeof window.renderMathInElement === 'function') {
      try {
        window.renderMathInElement(el, {
          delimiters: [
            { left: '$$', right: '$$', display: true },
            { left: '$', right: '$', display: false },
            { left: '\\(', right: '\\)', display: false },
            { left: '\\[', right: '\\]', display: true }
          ],
          throwOnError: false,
          strict: false
        });
      } catch (e) {
        console.warn('KaTeX render warning:', e);
      }
    }
  }

  /**
   * Request POST CORS-safe ke Google Apps Script Web App.
   * Menggunakan Content-Type: text/plain;charset=utf-8 agar browser tidak
   * mengirim OPTIONS preflight yang ditolak Apps Script.
   */
  async function apiPost(action, payload) {
    const url = (cfg.API_URL || '').trim();
    if (!url || url.indexOf('GANTI_DENGAN_DEPLOYMENT_ID_ANDA') !== -1) {
      throw new Error('URL Backend belum dikonfigurasi di file config.js.');
    }

    const controller = new AbortController();
    const timeoutMs = cfg.REQUEST_TIMEOUT_MS || 25000;
    const timer = setTimeout(function() { controller.abort(); }, timeoutMs);

    try {
      const body = JSON.stringify(Object.assign({ action: action }, payload || {}));
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8'
        },
        body: body,
        redirect: 'follow',
        signal: controller.signal
      });
      if (!res.ok) {
        throw new Error('Server mengembalikan status HTTP ' + res.status);
      }
      const data = await res.json();
      return data;
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new Error('Koneksi ke server timeout. Periksa jaringan internet Anda.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async function apiGet(action) {
    const url = (cfg.API_URL || '').trim();
    if (!url || url.indexOf('GANTI_DENGAN_DEPLOYMENT_ID_ANDA') !== -1) {
      throw new Error('URL Backend belum dikonfigurasi di file config.js.');
    }
    const sep = url.indexOf('?') === -1 ? '?' : '&';
    const fullUrl = url + sep + 'action=' + encodeURIComponent(action || 'ping') + '&_t=' + Date.now();
    const res = await fetch(fullUrl, { method: 'GET', redirect: 'follow' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }

  function formatDuration(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    const mm = String(mins).padStart(2, '0');
    const ss = String(secs).padStart(2, '0');
    if (hrs > 0) {
      return String(hrs).padStart(2, '0') + ':' + mm + ':' + ss;
    }
    return mm + ':' + ss;
  }

  function formatWibDateTime(isoStr) {
    if (!isoStr) return '-';
    try {
      const d = new Date(isoStr);
      if (isNaN(d.getTime())) return String(isoStr);
      return d.toLocaleString('id-ID', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      }) + ' WIB';
    } catch (e) {
      return String(isoStr);
    }
  }

  function formatDriveImageUrl(url) {
    if (!url) return '';
    const s = String(url).trim();
    // Jika user menempel link Google Drive /file/d/ID/view ubah jadi direct thumbnail
    const m = s.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (m && m[1]) {
      return 'https://drive.google.com/thumbnail?id=' + m[1] + '&sz=w1000';
    }
    const m2 = s.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (m2 && s.indexOf('drive.google.com') !== -1) {
      return 'https://drive.google.com/thumbnail?id=' + m2[1] + '&sz=w1000';
    }
    return s;
  }

  window.CBTApi = {
    escapeHtml: escapeHtml,
    applyLogoWithFallback: applyLogoWithFallback,
    renderMathInElementSafe: renderMathInElementSafe,
    apiPost: apiPost,
    apiGet: apiGet,
    formatDuration: formatDuration,
    formatWibDateTime: formatWibDateTime,
    formatDriveImageUrl: formatDriveImageUrl
  };
})();
