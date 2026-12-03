window.ToolsCore = (() => {
  'use strict';

  const DB_NAME = 'labtoso_tools_db';
  const DB_VERSION = 1;
  const STORE_KV = 'kv';
  const STORE_VERSIONS = 'versions';
  const SESSION_COOKIE = 'labtoso_tools_session';
  const SESSION_MAX_AGE = 60 * 60 * 24 * 30;

  const DEFAULT_SITE_CONFIG = {
    heroLine1: 'Labtoso Tools.',
    heroLine2: 'Alle Dateien.',
    heroAccent: 'Direkt verfügbar.',
    heroLead: 'Tools und Skripte für Windows und Android an einem Ort.',
    vaultTitle: 'Downloads.',
    vaultAccent: 'Direkt bereit.',
    vaultSub: 'Eintrag anklicken für Details & Screenshots oder direkt herunterladen.',
    announcement: '',
  };

  const CAT_LABELS = {
    batch: 'Batch / VBS',
    cpp: 'C++ Remake',
    android: 'Android / Kotlin',
    other: 'Sonstige',
  };

  function bytesToB64(bytes) {
    let bin = '';
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const chunk = 0x8000;
    for (let i = 0; i < arr.length; i += chunk) {
      bin += String.fromCharCode.apply(null, arr.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function b64ToBytes(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function escHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatBytes(n) {
    if (!Number.isFinite(n) || n < 0) return '0 B';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatDate(iso, lang = 'de') {
    if (!iso) return '—';
    try {
      return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'de-DE', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  }

  function bumpPatchVersion(v = '1.0.0') {
    const parts = String(v).split('.').map((x) => parseInt(x, 10));
    if (parts.length !== 3 || parts.some(Number.isNaN)) return '1.0.1';
    parts[2] += 1;
    return parts.join('.');
  }

  function getScriptByteSize(script) {
    if (script.size) return script.size;
    if (script.isBinary && script.contentBase64) {
      return Math.floor((script.contentBase64.length * 3) / 4);
    }
    return new TextEncoder().encode(script.content || '').length;
  }

  function saveSessionCookie(session, rawVaultKey, remember = true) {
    const payload = {
      username: session.username,
      role: session.role,
      displayName: session.displayName || session.username,
      vk: bytesToB64(rawVaultKey),
    };
    const encoded = encodeURIComponent(bytesToB64(new TextEncoder().encode(JSON.stringify(payload))));
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    const age = remember ? `; max-age=${SESSION_MAX_AGE}` : '';
    document.cookie = `${SESSION_COOKIE}=${encoded}; path=/; SameSite=Strict${age}${secure}`;
  }

  function readSessionCookie() {
    const parts = document.cookie ? document.cookie.split('; ') : [];
    const prefix = `${SESSION_COOKIE}=`;
    const match = parts.find((p) => p.startsWith(prefix));
    if (!match) return null;
    try {
      const rawB64 = decodeURIComponent(match.slice(prefix.length));
      const obj = JSON.parse(new TextDecoder().decode(b64ToBytes(rawB64)));
      if (!obj || !obj.username || !obj.role || !obj.vk) return null;
      return {
        session: {
          username: obj.username,
          role: obj.role,
          displayName: obj.displayName || obj.username,
        },
        rawVaultKey: b64ToBytes(obj.vk),
      };
    } catch {
      clearSessionCookie();
      return null;
    }
  }

  function clearSessionCookie() {
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${SESSION_COOKIE}=; path=/; max-age=0; SameSite=Strict${secure}`;
  }

  async function deriveKek(password, saltBytes, iterations = 150000) {
    const baseKey = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(password),
      'PBKDF2',
      false,
      ['deriveKey']
    );
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function unwrapVaultKey(userEntry, password) {
    const salt = b64ToBytes(userEntry.salt);
    const iv = b64ToBytes(userEntry.iv);
    const wrapped = b64ToBytes(userEntry.wrappedKey);
    const kek = await deriveKek(password, salt, userEntry.iterations || 150000);
    const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, kek, wrapped);
    return new Uint8Array(raw);
  }

  async function wrapVaultKey(rawVaultKey, password, iterations = 150000) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const kek = await deriveKek(password, salt, iterations);
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, kek, rawVaultKey);
    return {
      salt: bytesToB64(salt),
      iv: bytesToB64(iv),
      iterations,
      wrappedKey: bytesToB64(ct),
    };
  }

  async function decryptVaultDoc(rawVaultKey, encDoc) {
    const iv = b64ToBytes(encDoc.iv);
    const ct = b64ToBytes(encDoc.ciphertext);
    const key = await crypto.subtle.importKey('raw', rawVaultKey, { name: 'AES-GCM' }, false, ['decrypt']);
    const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
    return JSON.parse(new TextDecoder().decode(plainBuf));
  }

  async function encryptVaultDoc(rawVaultKey, vaultObj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await crypto.subtle.importKey('raw', rawVaultKey, { name: 'AES-GCM' }, false, ['encrypt']);
    const plain = new TextEncoder().encode(JSON.stringify(vaultObj));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
    return {
      version: 1,
      alg: 'AES-256-GCM',
      iv: bytesToB64(iv),
      ciphertext: bytesToB64(ct),
      updatedAt: new Date().toISOString(),
    };
  }

  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_KV)) db.createObjectStore(STORE_KV);
        if (!db.objectStoreNames.contains(STORE_VERSIONS)) {
          db.createObjectStore(STORE_VERSIONS, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbGet(storeName, key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbPut(storeName, value, key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const req = key !== undefined ? store.put(value, key) : store.put(value);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbGetAll(storeName) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function loadAuthDocument(basePath = '') {
    const localAuth = await idbGet(STORE_KV, 'auth_override');
    const localDirty = await idbGet(STORE_KV, 'local_dirty');
    if (localAuth && localDirty && Array.isArray(localAuth.users)) {
      return localAuth;
    }
    const res = await fetch(`${basePath}data/auth.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error('Auth-Daten konnten nicht geladen werden.');
    return res.json();
  }

  async function loadEncryptedVaultDocument(basePath = '') {
    const localVaultEnc = await idbGet(STORE_KV, 'vault_override_enc');
    const localDirty = await idbGet(STORE_KV, 'local_dirty');
    if (localVaultEnc && localDirty) {
      return { encDoc: localVaultEnc, localDirty: true };
    }
    const res = await fetch(`${basePath}data/vault.enc.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error('Vault konnte nicht geladen werden.');
    return { encDoc: await res.json(), localDirty: false };
  }

  function downloadScript(script) {
    let blob;
    if (script.isBinary && script.contentBase64) {
      blob = new Blob([b64ToBytes(script.contentBase64)], {
        type: script.mimeType || 'application/octet-stream',
      });
    } else {
      blob = new Blob([script.content || ''], {
        type: script.mimeType || 'text/plain;charset=utf-8',
      });
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = script.filename || 'script.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function triggerJsonDownload(filename, obj) {
    const blob = new Blob([JSON.stringify(obj, null, 2) + '\n'], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function applyStoredAccent() {
    const allowed = new Set(['amber', 'crimson', 'sage', 'silver']);
    const saved = localStorage.getItem('tools_accent');
    const accent = allowed.has(saved) ? saved : 'amber';
    if (accent === 'amber') document.documentElement.removeAttribute('data-accent');
    else document.documentElement.setAttribute('data-accent', accent);
    return accent;
  }

  function startAmbientCanvas(canvasEl) {
    if (!canvasEl) return () => {};
    const ctx = canvasEl.getContext('2d');
    let raf = 0;
    let w = 0;
    let h = 0;
    let t = 0;
    let mx = 0;
    let my = 0;
    let tx = 0;
    let ty = 0;

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvasEl.clientWidth || window.innerWidth;
      h = canvasEl.clientHeight || window.innerHeight;
      canvasEl.width = Math.round(w * dpr);
      canvasEl.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function onMove(e) {
      tx = (e.clientX / (window.innerWidth || 1) - 0.5) * 28;
      ty = (e.clientY / (window.innerHeight || 1) - 0.5) * 18;
    }

    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onMove, { passive: true });

    function getAccentRgb() {
      return getComputedStyle(document.documentElement).getPropertyValue('--acc-rgb').trim() || '224, 145, 69';
    }

    function frame() {
      t += 0.0065;
      mx += (tx - mx) * 0.04;
      my += (ty - my) * 0.04;
      ctx.clearRect(0, 0, w, h);

      const rgb = getAccentRgb();
      const startX = w > 1000 ? w * 0.34 : -40;
      const spanX = w - startX + 80;
      const baseY = h * 0.54;
      const rows = 28;
      const cols = 64;

      const glow = ctx.createRadialGradient(
        w * 0.74 + mx * 0.8,
        h * 0.48 + my * 0.8,
        10,
        w * 0.74,
        h * 0.48,
        Math.min(w, h) * 0.55
      );
      glow.addColorStop(0, `rgba(${rgb}, 0.14)`);
      glow.addColorStop(0.45, `rgba(${rgb}, 0.04)`);
      glow.addColorStop(1, 'rgba(11, 11, 12, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);

      for (let r = 0; r < rows; r++) {
        const rn = r / (rows - 1);
        const depth = (rn - 0.5) * 2;
        const yOffset = depth * Math.min(h * 0.34, 240);
        const isHeroLine = r === 11 || r === 12 || r === 17;

        ctx.beginPath();
        for (let c = 0; c <= cols; c++) {
          const cn = c / cols;
          const x = startX + cn * spanX + depth * 42 + mx * (0.3 + rn * 0.7);
          const wave1 = Math.sin(cn * 5.2 + t + rn * 2.6) * 34;
          const wave2 = Math.cos(cn * 2.9 - t * 0.75 + rn * 4.1) * 22;
          const ridge = Math.exp(-Math.pow((cn - 0.58) * 3.1, 2)) * Math.sin(rn * Math.PI) * -58;
          const y = baseY + yOffset + (wave1 + wave2 + ridge) * (0.45 + Math.sin(rn * Math.PI) * 0.75) + my * (0.2 + rn * 0.6);

          if (c === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }

        const edgeFade = Math.sin(rn * Math.PI);
        if (isHeroLine) {
          ctx.strokeStyle = `rgba(${rgb}, ${(0.28 + edgeFade * 0.34).toFixed(3)})`;
          ctx.lineWidth = 1.35;
        } else {
          ctx.strokeStyle = `rgba(237, 237, 238, ${(0.035 + edgeFade * 0.095).toFixed(3)})`;
          ctx.lineWidth = 0.9;
        }
        ctx.stroke();
      }

      raf = requestAnimationFrame(frame);
    }

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
    };
  }

  return {
    STORE_KV,
    STORE_VERSIONS,
    DEFAULT_SITE_CONFIG,
    CAT_LABELS,
    bytesToB64,
    b64ToBytes,
    escHtml,
    formatBytes,
    formatDate,
    bumpPatchVersion,
    getScriptByteSize,
    saveSessionCookie,
    readSessionCookie,
    clearSessionCookie,
    unwrapVaultKey,
    wrapVaultKey,
    decryptVaultDoc,
    encryptVaultDoc,
    idbGet,
    idbPut,
    idbGetAll,
    loadAuthDocument,
    loadEncryptedVaultDocument,
    downloadScript,
    triggerJsonDownload,
    applyStoredAccent,
    startAmbientCanvas,
  };
})();
