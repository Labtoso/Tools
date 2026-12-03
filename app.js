(() => {
  'use strict';

  const DB_NAME = 'labtoso_tools_db';
  const DB_VERSION = 1;
  const STORE_KV = 'kv';
  const STORE_VERSIONS = 'versions';

  const DEFAULT_SITE_CONFIG = {
    heroLine1: 'Labtoso Tools.',
    heroLine2: 'Echte Remakes.',
    heroAccent: 'Zentral gesichert.',
    heroLead:
      'Alle Skripte an einem Ort: von klassischen Batch/VBS-Demos über native C++ Remakes bis zu Android/Kotlin-Builds. Downloads nur nach Login, Uploads exklusiv für Admins.',
    vaultTitle: 'Alle Skripte.',
    vaultAccent: 'Direkt bereit.',
    vaultSub:
      'Wähle das gewünschte Skript aus und lade es direkt herunter. Neue Versionen werden manuell vom Admin eingespielt.',
    announcement: '',
  };

  const state = {
    authDoc: null,
    session: null, // { username, role, displayName }
    rawVaultKey: null, // Uint8Array(32)
    vault: null, // { vaultVersion, updatedAt, siteConfig, scripts: [] }
    localDirty: false,
    filterCat: 'all',
    searchQuery: '',
    pendingFile: null,
    previewScriptId: null,
    auditLog: [],
    lang: localStorage.getItem('tools_lang') || 'de',
    accent: localStorage.getItem('tools_accent') || 'blue',
  };

  /* =========================
     i18n Strings (DE / EN)
     ========================= */
  const I18N = {
    de: {
      navHow: 'Architektur',
      navScripts: 'Skripte',
      navCompare: 'C++ vs C#',
      navRef: 'Referenz',
      navAdmin: 'Admin-Editor',
      navFaq: 'Hinweise',
      navUpload: 'Editor & Upload',
      navLogout: 'Abmelden',
      gateTitle1: 'Labtoso Tools.',
      gateTitle2: 'Nur mit Login.',
      gateLead: 'Geschützter Skript-Vault für <b>Batch/VBS</b>, <b>C++ Remakes</b> und <b>Android/Kotlin</b>. Ohne Anmeldung sind weder Inhalte noch Downloads zugänglich.',
      gateEyebrow: 'Zugangskontrolle',
      gateCardTitle: 'Anmelden',
      gateCardSub: 'Melde dich mit deinem Zugang an, um den Skript-Vault freizuschalten.',
      labelUser: 'Benutzername',
      labelPass: 'Passwort',
      btnLogin: 'Entsperren & anmelden',
      heroCtaScripts: 'Zum Skript-Vault',
      heroCtaAdmin: 'Admin-Editor öffnen',
      heroCtaRef: 'Referenz & Builds',
      npLabel: 'Aktive Session',
      statScriptsDesc: 'Skripte & Dateien im entschlüsselten Vault verfügbar.',
      statStacksDesc: 'Batch/VBS, C++ Native Remakes und Android/Kotlin.',
      howLab: 'Architektur & Kontext',
      howTitle1: 'Drei Generationen,',
      howTitle2: 'ein geschützter Vault.',
      howSub: 'Strukturierte Übersicht aus den beiden Gemini-Konversationen: von klassischen Windows-Batch-Konzepten über native C++ Remakes bis zum Kotlin-Android-Build.',
      scriptsLab: 'Skript-Vault',
      cmpLab: 'Sprachwahl',
      cmpTitle1: 'C++ oder C#?',
      cmpTitle2: 'Gewichte entscheiden.',
      cmpSub: 'Aus beiden Gemini-Chats abgeleitete Bewertung: Teste direkt im Ranking, welcher Stack für dein nächstes Tool am sinnvollsten ist.',
      refLab: 'Referenz & Builds',
      refTitle1: 'Kommandos,',
      refTitle2: 'ohne Suchen.',
      refSub: 'Kompakte Befehlsreferenz für lokale Tests, C++-Kompilierung, Android-APK-Builds, sauberes Beenden und den Admin-Sync.',
      setTitle: 'Einstellungen',
      setLang: 'Sprache',
      setAccent: 'Akzentfarbe',
    },
    en: {
      navHow: 'Architecture',
      navScripts: 'Scripts',
      navCompare: 'C++ vs C#',
      navRef: 'Reference',
      navAdmin: 'Admin Editor',
      navFaq: 'Notes',
      navUpload: 'Editor & Upload',
      navLogout: 'Sign out',
      gateTitle1: 'Labtoso Tools.',
      gateTitle2: 'Login required.',
      gateLead: 'Protected script vault for <b>Batch/VBS</b>, <b>C++ Remakes</b> and <b>Android/Kotlin</b>. Nothing can be viewed or downloaded without signing in.',
      gateEyebrow: 'Access control',
      gateCardTitle: 'Sign in',
      gateCardSub: 'Sign in with your account to unlock the script vault.',
      labelUser: 'Username',
      labelPass: 'Password',
      btnLogin: 'Unlock & sign in',
      heroCtaScripts: 'Open Script Vault',
      heroCtaAdmin: 'Open Admin Editor',
      heroCtaRef: 'Reference & Builds',
      npLabel: 'Active session',
      statScriptsDesc: 'Scripts & files available in the decrypted vault.',
      statStacksDesc: 'Batch/VBS, C++ Native Remakes, and Android/Kotlin.',
      howLab: 'Architecture & Context',
      howTitle1: 'Three generations,',
      howTitle2: 'one locked vault.',
      howSub: 'Structured overview from both Gemini chats: classic Windows Batch scripts, native C++ remakes, and Kotlin Android builds.',
      scriptsLab: 'Script Vault',
      cmpLab: 'Stack choice',
      cmpTitle1: 'C++ or C#?',
      cmpTitle2: 'Weights decide.',
      cmpSub: 'Trade-offs distilled from both chats: adjust scores live to see which stack fits your next build.',
      refLab: 'Reference & Builds',
      refTitle1: 'Commands,',
      refTitle2: 'without digging.',
      refSub: 'Quick command snippets for Batch/VBS testing, C++ builds, Android APKs, clean emergency stops, and GitHub sync.',
      setTitle: 'Settings',
      setLang: 'Language',
      setAccent: 'Accent colour',
    },
  };

  const CAT_LABELS = {
    batch: 'Batch / VBS',
    cpp: 'C++ Remake',
    android: 'Android / Kotlin',
    other: 'Sonstige',
  };

  /* =========================
     Helpers: DOM, Base64, Crypto
     ========================= */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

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

  function formatDate(iso) {
    if (!iso) return '—';
    try {
      return new Intl.DateTimeFormat(state.lang === 'en' ? 'en-GB' : 'de-DE', {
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

  async function deriveKek(password, saltBytes, iterations = 150000) {
    const enc = new TextEncoder();
    const baseKey = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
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

  /* =========================
     IndexedDB Storage
     ========================= */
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

  async function logAudit(action) {
    const entry = { action, time: new Date().toISOString() };
    state.auditLog.unshift(entry);
    state.auditLog = state.auditLog.slice(0, 25);
    await idbPut(STORE_KV, state.auditLog, 'audit_log');
    renderAuditLog();
  }

  function renderAuditLog() {
    const ul = $('#auditLogList');
    if (!ul) return;
    if (!state.auditLog.length) {
      ul.innerHTML = `<li><span>Noch keine Einträge.</span><span>—</span></li>`;
      return;
    }
    ul.innerHTML = state.auditLog
      .map((a) => `<li><span>${escHtml(a.action)}</span><span>${formatDate(a.time)}</span></li>`)
      .join('');
  }

  /* =========================
     Theme, Language & Overlays
     ========================= */
  function applyAccent(accent) {
    state.accent = accent;
    localStorage.setItem('tools_accent', accent);
    if (accent === 'blue') {
      document.documentElement.removeAttribute('data-accent');
    } else {
      document.documentElement.setAttribute('data-accent', accent);
    }
    $$('#accentChoice button').forEach((btn) => {
      btn.classList.toggle('on', btn.dataset.accent === accent);
    });
  }

  function applyLang(lang) {
    state.lang = I18N[lang] ? lang : 'de';
    localStorage.setItem('tools_lang', state.lang);
    document.documentElement.lang = state.lang;
    const dict = I18N[state.lang];
    $$('[data-i18n]').forEach((el) => {
      const k = el.dataset.i18n;
      if (dict[k]) el.innerHTML = dict[k];
    });
    $$('#langChoice button').forEach((btn) => {
      btn.classList.toggle('on', btn.dataset.lang === state.lang);
    });
    if (state.vault) renderScripts();
  }

  function setSettingsOpen(open) {
    document.body.classList.toggle('set-open', open);
  }

  function setPreviewOpen(open) {
    const modal = $('#previewModal');
    modal.classList.toggle('open', open);
    modal.setAttribute('aria-hidden', open ? 'false' : 'true');
    document.body.classList.toggle('modal-open', open);
  }

  /* =========================
     Ambient Hero Canvas
     ========================= */
  function startAmbientCanvas(canvasEl) {
    if (!canvasEl) return () => {};
    const ctx = canvasEl.getContext('2d');
    let raf = 0;
    let w = 0;
    let h = 0;
    let t = 0;

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvasEl.clientWidth || window.innerWidth;
      h = canvasEl.clientHeight || window.innerHeight;
      canvasEl.width = Math.round(w * dpr);
      canvasEl.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    resize();
    window.addEventListener('resize', resize);

    function getAccentRgb() {
      return getComputedStyle(document.documentElement).getPropertyValue('--acc-rgb').trim() || '91, 132, 255';
    }

    function frame() {
      t += 0.0045;
      ctx.clearRect(0, 0, w, h);

      const cx = w > 1000 ? w * 0.72 : w * 0.5;
      const cy = w > 1000 ? h * 0.52 : h * 0.36;
      const maxR = Math.min(w, h) * (w > 1000 ? 0.56 : 0.62);
      const rgb = getAccentRgb();

      const glow = ctx.createRadialGradient(cx, cy, maxR * 0.04, cx, cy, maxR * 0.65);
      glow.addColorStop(0, `rgba(${rgb}, 0.24)`);
      glow.addColorStop(0.35, `rgba(${rgb}, 0.08)`);
      glow.addColorStop(1, 'rgba(11, 11, 12, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, maxR * 0.65, 0, Math.PI * 2);
      ctx.fill();

      for (let i = 1; i <= 26; i++) {
        const r = (maxR / 26) * i;
        ctx.strokeStyle = i % 5 === 0 ? 'rgba(237, 237, 238, 0.075)' : 'rgba(237, 237, 238, 0.032)';
        ctx.lineWidth = i % 5 === 0 ? 1.1 : 0.8;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(t);
      ctx.strokeStyle = `rgba(${rgb}, 0.55)`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, maxR * 0.34, 0, Math.PI * 0.42);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(237, 237, 238, 0.25)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, maxR * 0.66, Math.PI * 0.85, Math.PI * 1.18);
      ctx.stroke();

      const dotX = Math.cos(t * 1.4) * maxR * 0.34;
      const dotY = Math.sin(t * 1.4) * maxR * 0.34;
      ctx.fillStyle = `rgb(${rgb})`;
      ctx.beginPath();
      ctx.arc(dotX, dotY, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = '#0b0b0c';
      ctx.strokeStyle = 'rgba(237, 237, 238, 0.22)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      raf = requestAnimationFrame(frame);
    }

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }

  /* =========================
     Auth & Vault Loading
     ========================= */
  async function loadAuthDocument() {
    const localAuth = await idbGet(STORE_KV, 'auth_override');
    const localDirty = await idbGet(STORE_KV, 'local_dirty');
    if (localAuth && localDirty && Array.isArray(localAuth.users)) {
      state.authDoc = localAuth;
      return localAuth;
    }
    const res = await fetch(`data/auth.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error('data/auth.json konnte nicht geladen werden.');
    const doc = await res.json();
    state.authDoc = doc;
    return doc;
  }

  async function loadEncryptedVaultDocument() {
    const localVaultEnc = await idbGet(STORE_KV, 'vault_override_enc');
    const localDirty = await idbGet(STORE_KV, 'local_dirty');
    if (localVaultEnc && localDirty) {
      state.localDirty = true;
      return localVaultEnc;
    }
    const res = await fetch(`data/vault.enc.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error('data/vault.enc.json konnte nicht geladen werden.');
    state.localDirty = false;
    return res.json();
  }

  async function handleLogin(username, password) {
    const authDoc = await loadAuthDocument();
    const userEntry = authDoc.users.find(
      (u) => u.username.toLowerCase() === username.trim().toLowerCase()
    );
    if (!userEntry) throw new Error('Ungültiger Benutzername oder Passwort.');

    let rawVaultKey;
    try {
      rawVaultKey = await unwrapVaultKey(userEntry, password);
    } catch {
      throw new Error('Ungültiger Benutzername oder Passwort.');
    }

    const encVaultDoc = await loadEncryptedVaultDocument();
    let vault;
    try {
      vault = await decryptVaultDoc(rawVaultKey, encVaultDoc);
    } catch {
      throw new Error('Vault konnte nicht entschlüsselt werden.');
    }

    if (!vault.siteConfig) vault.siteConfig = { ...DEFAULT_SITE_CONFIG };
    if (!Array.isArray(vault.scripts)) vault.scripts = [];

    state.rawVaultKey = rawVaultKey;
    state.vault = vault;
    state.session = {
      username: userEntry.username,
      role: userEntry.role,
      displayName: userEntry.displayName || userEntry.username,
    };
    state.auditLog = (await idbGet(STORE_KV, 'audit_log')) || [];

    enterAuthenticatedApp();
    if (userEntry.role === 'admin') {
      await logAudit(`Admin-Login (${userEntry.username})`);
    }
  }

  let stopHeroCanvas = null;

  function applySiteConfig() {
    const cfg = { ...DEFAULT_SITE_CONFIG, ...(state.vault?.siteConfig || {}) };
    $('#heroLine1').textContent = cfg.heroLine1;
    $('#heroLine2').textContent = cfg.heroLine2;
    $('#heroAccent').textContent = cfg.heroAccent;
    $('#heroLeadText').textContent = cfg.heroLead;
    $('#vaultTitle').textContent = cfg.vaultTitle;
    $('#vaultAccent').textContent = cfg.vaultAccent;
    $('#vaultSub').textContent = cfg.vaultSub;

    const ann = (cfg.announcement || '').trim();
    $('#announcementBar').hidden = !ann;
    $('#announcementText').textContent = ann;

    // Sync Admin Display form fields
    if (state.session?.role === 'admin') {
      $('#dHero1').value = cfg.heroLine1;
      $('#dHero2').value = cfg.heroLine2;
      $('#dHeroAccent').value = cfg.heroAccent;
      $('#dHeroLead').value = cfg.heroLead;
      $('#dVaultTitle').value = cfg.vaultTitle;
      $('#dVaultAccent').value = cfg.vaultAccent;
      $('#dVaultSub').value = cfg.vaultSub;
      $('#dAnnouncement').value = cfg.announcement || '';
    }
  }

  function enterAuthenticatedApp() {
    const isAdmin = state.session.role === 'admin';

    $('#loginGate').hidden = true;
    $('#appShell').hidden = false;
    $('#navLinks').hidden = false;
    $('#rolePill').hidden = false;
    $('#navLogoutBtn').hidden = false;
    $('#burger').hidden = false;
    $('#settingsSessionOpt').hidden = false;

    $('#rolePill').classList.toggle('is-admin', isAdmin);
    $('#rolePillText').textContent = isAdmin
      ? `${state.session.username} · ADMIN`
      : `${state.session.username} · DOWNLOAD`;

    // Strictly toggle all admin-only sections, links & buttons
    $$('[data-admin-only]').forEach((el) => {
      el.hidden = !isAdmin;
    });

    $('#metaSession').innerHTML = `Eingeloggt als <b>${escHtml(state.session.displayName)} (${isAdmin ? 'Admin' : 'Nur Download'})</b>`;
    $('#npUser').textContent = isAdmin ? 'Admin-Vollzugriff' : 'Download-Zugang';
    $('#statRole').textContent = isAdmin ? 'Admin' : 'User';
    $('#statRoleDesc').textContent = isAdmin
      ? 'Vollzugriff: Editor, Upload, Display, User & GitHub-Push.'
      : 'Reiner Download-Zugriff auf freigegebene Skripte.';

    if (stopHeroCanvas) stopHeroCanvas();
    stopHeroCanvas = startAmbientCanvas($('#heroCanvas'));

    applySiteConfig();
    renderScripts();
    updateStats();
    updateSyncBanner();

    if (isAdmin) {
      loadGhSettings();
      renderUsersTable();
      renderVersionHistory();
      renderAuditLog();
      updateLivePreview();
      updateEditorStats();
    }

    initRevealObserver();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function logout() {
    state.session = null;
    state.rawVaultKey = null;
    state.vault = null;
    state.pendingFile = null;
    state.previewScriptId = null;

    if (stopHeroCanvas) {
      stopHeroCanvas();
      stopHeroCanvas = null;
    }

    $('#scriptList').innerHTML = '';
    $('#pmCode').textContent = '';
    $('#versionList').innerHTML = '';
    $('#userTableBody').innerHTML = '';

    $('#appShell').hidden = true;
    $$('[data-admin-only]').forEach((el) => (el.hidden = true));
    $('#navLinks').hidden = true;
    $('#rolePill').hidden = true;
    $('#navLogoutBtn').hidden = true;
    $('#burger').hidden = true;
    $('#settingsSessionOpt').hidden = true;
    $('#sheet').classList.remove('open');
    setSettingsOpen(false);
    setPreviewOpen(false);

    $('#loginGate').hidden = false;
    $('#loginPass').value = '';
    $('#loginError').hidden = true;
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  /* =========================
     Script Vault Rendering & Downloads
     ========================= */
  function getScriptByteSize(script) {
    if (script.size) return script.size;
    if (script.isBinary && script.contentBase64) {
      return Math.floor((script.contentBase64.length * 3) / 4);
    }
    return new TextEncoder().encode(script.content || '').length;
  }

  function getSortedFilteredScripts() {
    if (!state.vault || !Array.isArray(state.vault.scripts)) return [];
    const isAdmin = state.session?.role === 'admin';
    const q = state.searchQuery.trim().toLowerCase();

    const filtered = state.vault.scripts.filter((s) => {
      if (!isAdmin && s.visibility === 'admin') return false;
      if (state.filterCat !== 'all' && s.category !== state.filterCat) return false;
      if (q) {
        const hay = `${s.title} ${s.badge || ''} ${s.filename} ${s.description} ${s.platform} ${s.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // Pinned items first, preserving relative manual order
    return [
      ...filtered.filter((s) => s.pinned),
      ...filtered.filter((s) => !s.pinned),
    ];
  }

  function updateStats() {
    if (!state.vault || !state.session) return;
    const isAdmin = state.session.role === 'admin';
    const accessible = state.vault.scripts.filter((s) => isAdmin || s.visibility !== 'admin');
    $('#statScripts').textContent = String(accessible.length);
    $('#npStatus').textContent = `${accessible.length} Skript${accessible.length === 1 ? '' : 'e'} im Vault`;
    $('#metaVersion').textContent = state.vault.vaultVersion || '1.1.0';
  }

  function buildScriptRowHtml(s, isAdmin, isPreview = false) {
    const catLabel = CAT_LABELS[s.category] || s.category;
    const sizeStr = formatBytes(getScriptByteSize(s));
    const customBadge = s.badge ? `<span class="yours">${escHtml(s.badge)}</span>` : '';
    const pinnedBadge = s.pinned ? `<span class="yours acc">★ Angepinnt</span>` : '';
    const hiddenBadge =
      s.visibility === 'admin' ? `<span class="yours hidden-badge">Nur Admin</span>` : '';

    // Normal User: STRICTLY ONLY Download button! No code preview, no edit, no admin controls.
    let actionsHtml = `
      <button type="button" class="go primary-dl" ${isPreview ? 'disabled' : `data-act="download" data-id="${escHtml(s.id)}"`}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
          <polyline points="7 10 12 15 17 10"/>
          <line x1="12" y1="15" x2="12" y2="3"/>
        </svg>
        Download
      </button>
    `;

    if (isAdmin && !isPreview) {
      const codeBtn = !s.isBinary
        ? `<button type="button" class="go sec-btn" data-act="preview" data-id="${escHtml(s.id)}">Code</button>`
        : '';
      const visLabel = s.visibility === 'admin' ? 'Freigeben' : 'Verstecken';

      actionsHtml = `
        <button type="button" class="go sec-btn icon-only" data-act="up" data-id="${escHtml(s.id)}" title="Nach oben">↑</button>
        <button type="button" class="go sec-btn icon-only" data-act="down" data-id="${escHtml(s.id)}" title="Nach unten">↓</button>
        <button type="button" class="go sec-btn icon-only ${s.pinned ? 'pinned-on' : ''}" data-act="pin" data-id="${escHtml(s.id)}" title="Anpinnen">★</button>
        <button type="button" class="go sec-btn" data-act="toggle-vis" data-id="${escHtml(s.id)}">${visLabel}</button>
        ${codeBtn}
        <button type="button" class="go sec-btn" data-act="edit" data-id="${escHtml(s.id)}">Bearbeiten</button>
        ${actionsHtml}
        <button type="button" class="go del-btn" data-act="delete" data-id="${escHtml(s.id)}">Löschen</button>
      `;
    }

    return `
      <div class="dl">
        <div class="n">
          <div class="n-top">
            <span>${escHtml(s.title || 'Unbenanntes Skript')}</span>
          </div>
          <div class="n-top">
            <span class="yours acc">${escHtml(catLabel)}</span>
            <span class="yours">v${escHtml(s.version || '1.0.0')}</span>
            ${customBadge}
            ${pinnedBadge}
            ${hiddenBadge}
          </div>
        </div>
        <div class="d">
          <p>${escHtml(s.description || 'Keine Beschreibung hinterlegt.')}</p>
          <small>
            ${escHtml(s.filename || 'datei.txt')} · ${sizeStr} · ${escHtml(s.platform || 'Windows')} · ${isPreview ? 'Live-Vorschau' : formatDate(s.updatedAt)}
            ${s.stopCommand ? `<br><span class="stop-note">Hinweis: ${escHtml(s.stopCommand)}</span>` : ''}
          </small>
        </div>
        <div class="dl-actions">
          ${actionsHtml}
        </div>
      </div>
    `;
  }

  function renderScripts() {
    const container = $('#scriptList');
    if (!state.session || !state.vault) {
      container.innerHTML = '';
      return;
    }

    const isAdmin = state.session.role === 'admin';
    const list = getSortedFilteredScripts();

    if (!list.length) {
      container.innerHTML = `<div class="empty-state">Keine passenden Skripte in dieser Ansicht gefunden.</div>`;
      return;
    }

    container.innerHTML = list.map((s) => buildScriptRowHtml(s, isAdmin, false)).join('');
  }

  function downloadScript(script) {
    if (!state.session || !state.rawVaultKey) return;
    if (state.session.role !== 'admin' && script.visibility === 'admin') return;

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

  function openScriptPreview(script) {
    // Strictly Admin-Only!
    if (state.session?.role !== 'admin' || script.isBinary) return;
    state.previewScriptId = script.id;
    $('#pmTitle').textContent = script.title;
    $('#pmMeta').textContent = `${script.filename} · v${script.version || '1.0.0'} · ${script.platform || 'Windows'}`;
    $('#pmFilename').textContent = script.filename;
    $('#pmCode').textContent = script.content || '';
    $('#pmStop').textContent = script.stopCommand ? `Hinweis: ${script.stopCommand}` : '';
    setPreviewOpen(true);
  }

  /* =========================
     Admin: Live Preview & Editor Helpers
     ========================= */
  function updateLivePreview() {
    const el = $('#livePreview');
    if (!el) return;
    const isBinary = Boolean(state.pendingFile?.isBinary);
    const content = $('#fContent')?.value || '';
    const mock = {
      id: 'preview',
      title: $('#fTitle')?.value.trim() || 'Beispiel-Titel',
      badge: $('#fBadge')?.value.trim() || '',
      filename: $('#fFilename')?.value.trim() || 'skript.bat',
      category: $('#fCategory')?.value || 'batch',
      version: $('#fVersion')?.value.trim() || '1.0.0',
      platform: $('#fPlatform')?.value.trim() || 'Windows',
      visibility: $('#fVisibility')?.value || 'public',
      pinned: Boolean($('#fPinned')?.checked),
      description: $('#fDesc')?.value.trim() || 'Hier erscheint deine ausführliche Beschreibung im Vault.',
      stopCommand: $('#fStop')?.value.trim() || '',
      isBinary,
      size: isBinary ? state.pendingFile.size : new TextEncoder().encode(content).length,
      content,
    };
    el.innerHTML = buildScriptRowHtml(mock, false, true);
  }

  function updateEditorStats() {
    const ta = $('#fContent');
    const st = $('#ceStats');
    if (!ta || !st) return;
    const text = ta.value || '';
    const lines = text ? text.split('\n').length : 0;
    const bytes = new TextEncoder().encode(text).length;
    st.textContent = `${lines} Zeilen · ${formatBytes(bytes)}`;
  }

  function switchAdminTab(tabName) {
    $$('#adminTabs button').forEach((b) => b.classList.toggle('on', b.dataset.atab === tabName));
    $$('.admin-pane[data-apane]').forEach((p) => p.classList.toggle('on', p.dataset.apane === tabName));
  }

  async function persistVaultLocally(reason) {
    if (!state.rawVaultKey || !state.vault) return;
    state.vault.updatedAt = new Date().toISOString();
    state.vault.vaultVersion = bumpPatchVersion(state.vault.vaultVersion || '1.1.0');

    const encDoc = await encryptVaultDoc(state.rawVaultKey, state.vault);
    await idbPut(STORE_KV, encDoc, 'vault_override_enc');
    await idbPut(STORE_KV, true, 'local_dirty');
    state.localDirty = true;

    await idbPut(STORE_VERSIONS, {
      id: `v-${Date.now()}`,
      version: state.vault.vaultVersion,
      reason,
      createdAt: state.vault.updatedAt,
      scriptCount: state.vault.scripts.length,
      encDoc,
    });

    await logAudit(reason);
    applySiteConfig();
    updateStats();
    updateSyncBanner();
    renderScripts();
    await renderVersionHistory();
  }

  function updateSyncBanner() {
    const banner = $('#syncBanner');
    const txt = $('#syncStatusText');
    if (!banner || !txt) return;
    if (state.localDirty) {
      banner.classList.add('unsynced');
      txt.textContent = `Vault v${state.vault?.vaultVersion || '1.1.0'} · Lokale Änderungen bereit zum GitHub-Push oder Export`;
    } else {
      banner.classList.remove('unsynced');
      txt.textContent = `Vault v${state.vault?.vaultVersion || '1.1.0'} · Synchronisiert mit Repository`;
    }
  }

  async function renderVersionHistory() {
    const ul = $('#versionList');
    if (!ul) return;
    const all = await idbGetAll(STORE_VERSIONS);
    all.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    const top = all.slice(0, 10);

    if (!top.length) {
      ul.innerHTML = `<li><span style="color:var(--dim);">Noch keine lokalen Snapshots erstellt.</span></li>`;
      return;
    }

    ul.innerHTML = top
      .map(
        (v) => `
        <li>
          <div>
            <b>v${escHtml(v.version)}</b> · ${escHtml(v.reason)}
            <small>${formatDate(v.createdAt)} · ${v.scriptCount} Skripte</small>
          </div>
          <button type="button" class="btn sm" data-restore="${escHtml(v.id)}">Restore</button>
        </li>
      `
      )
      .join('');
  }

  function renderUsersTable() {
    const tbody = $('#userTableBody');
    const select = $('#pwTargetUser');
    if (!tbody || !select || !state.authDoc) return;

    tbody.innerHTML = state.authDoc.users
      .map((u) => {
        const isSelf = u.username.toLowerCase() === state.session?.username?.toLowerCase();
        const badge = u.role === 'admin' ? '<span class="yours acc">Admin</span>' : '<span class="yours">Nur Download</span>';
        const delBtn = isSelf
          ? '<span style="color:var(--dim);font:12px var(--mono);">Aktive Session</span>'
          : `<button type="button" class="btn sm danger" data-del-user="${escHtml(u.username)}">Entfernen</button>`;
        return `
          <tr>
            <td><b>${escHtml(u.username)}</b></td>
            <td>${badge}</td>
            <td>${delBtn}</td>
          </tr>
        `;
      })
      .join('');

    select.innerHTML = state.authDoc.users
      .map((u) => `<option value="${escHtml(u.username)}">${escHtml(u.username)} (${u.role})</option>`)
      .join('');
  }

  function resetUploadForm() {
    $('#editScriptId').value = '';
    $('#uploadFormHeading').textContent = 'Neues Skript erstellen / hochladen';
    $('#saveScriptBtn').textContent = 'Im Vault speichern';
    $('#cancelEditBtn').hidden = true;
    $('#uploadForm').reset();
    $('#fVersion').value = '1.0.0';
    $('#fPlatform').value = 'Windows';
    $('#codeFieldWrap').hidden = false;
    $('#dropTitle').textContent = 'Datei hier ablegen oder klicken';
    $('#dropMeta').textContent = 'Beliebige Skripte (.bat, .vbs, .cpp, .cs, .kt, .ps1, .py, .md) oder Binaries (.exe, .apk, .zip)';
    state.pendingFile = null;
    updateEditorStats();
    updateLivePreview();
  }

  function populateEditForm(script) {
    switchAdminTab('editor');
    $('#editScriptId').value = script.id;
    $('#uploadFormHeading').textContent = `Skript bearbeiten: ${script.title}`;
    $('#saveScriptBtn').textContent = 'Änderungen speichern';
    $('#cancelEditBtn').hidden = false;
    $('#fTitle').value = script.title || '';
    $('#fBadge').value = script.badge || '';
    $('#fFilename').value = script.filename || '';
    $('#fCategory').value = script.category || 'other';
    $('#fVersion').value = script.version || '1.0.0';
    $('#fPlatform').value = script.platform || 'Windows';
    $('#fVisibility').value = script.visibility || 'public';
    $('#fPinned').checked = Boolean(script.pinned);
    $('#fDesc').value = script.description || '';
    $('#fStop').value = script.stopCommand || '';

    if (script.isBinary) {
      $('#codeFieldWrap').hidden = true;
      $('#fContent').value = '';
      state.pendingFile = {
        isBinary: true,
        mimeType: script.mimeType,
        base64: script.contentBase64,
        size: getScriptByteSize(script),
      };
      $('#dropTitle').textContent = `Binärdatei geladen: ${script.filename}`;
      $('#dropMeta').textContent = `${formatBytes(getScriptByteSize(script))} · Neue Datei ablegen zum Ersetzen`;
    } else {
      $('#codeFieldWrap').hidden = false;
      $('#fContent').value = script.content || '';
      state.pendingFile = null;
      $('#dropTitle').textContent = 'Optional: Datei ablegen zum Ersetzen';
      $('#dropMeta').textContent = `${script.filename} (${formatBytes(getScriptByteSize(script))})`;
    }

    updateEditorStats();
    updateLivePreview();
    $('#admin').scrollIntoView({ behavior: 'smooth' });
  }

  async function handlePickedFile(file) {
    if (!file) return;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const textExts = new Set([
      'bat', 'cmd', 'vbs', 'ps1', 'cpp', 'cc', 'c', 'h', 'hpp', 'cs', 'kt', 'kts',
      'java', 'xml', 'json', 'md', 'txt', 'py', 'sh', 'js', 'ts', 'html', 'css', 'rc', 'ini', 'yml', 'yaml',
    ]);
    const isText = textExts.has(ext) || (file.type && file.type.startsWith('text/'));

    if (!$('#fFilename').value) $('#fFilename').value = file.name;
    if (!$('#fTitle').value) $('#fTitle').value = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');

    if (ext === 'bat' || ext === 'cmd' || ext === 'vbs') $('#fCategory').value = 'batch';
    else if (ext === 'cpp' || ext === 'h' || ext === 'cs' || ext === 'exe') $('#fCategory').value = 'cpp';
    else if (ext === 'kt' || ext === 'apk' || ext === 'xml') {
      $('#fCategory').value = 'android';
      $('#fPlatform').value = 'Android';
    }

    if (isText) {
      const text = await file.text();
      state.pendingFile = { isBinary: false, mimeType: file.type || 'text/plain', text, size: file.size };
      $('#codeFieldWrap').hidden = false;
      $('#fContent').value = text;
    } else {
      const buf = await file.arrayBuffer();
      state.pendingFile = {
        isBinary: true,
        mimeType: file.type || 'application/octet-stream',
        base64: bytesToB64(new Uint8Array(buf)),
        size: file.size,
      };
      $('#codeFieldWrap').hidden = true;
      $('#fContent').value = '';
    }

    $('#dropTitle').textContent = `Ausgewählt: ${file.name}`;
    $('#dropMeta').textContent = `${formatBytes(file.size)} · ${isText ? 'Text/Code' : 'Binärdatei'}`;
    updateEditorStats();
    updateLivePreview();
  }

  /* =========================
     Admin: Export, Import & GitHub Push
     ========================= */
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

  function loadGhSettings() {
    const savedRepo = localStorage.getItem('tools_gh_repo');
    const savedBranch = localStorage.getItem('tools_gh_branch');
    const savedToken = localStorage.getItem('tools_gh_token');
    if (savedRepo) $('#ghRepo').value = savedRepo;
    if (savedBranch) $('#ghBranch').value = savedBranch;
    if (savedToken) $('#ghToken').value = savedToken;
  }

  async function githubPutFile(repo, branch, token, path, contentStr, message) {
    const apiBase = `https://api.github.com/repos/${repo}/contents/${path}`;
    const headers = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    };

    let sha;
    const getRes = await fetch(`${apiBase}?ref=${encodeURIComponent(branch)}`, { headers });
    if (getRes.ok) {
      const data = await getRes.json();
      sha = data.sha;
    } else if (getRes.status !== 404) {
      const errTxt = await getRes.text();
      throw new Error(`GitHub GET ${path} fehlgeschlagen (${getRes.status}): ${errTxt}`);
    }

    const body = {
      message,
      content: bytesToB64(new TextEncoder().encode(contentStr)),
      branch,
    };
    if (sha) body.sha = sha;

    const putRes = await fetch(apiBase, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!putRes.ok) {
      const errJson = await putRes.json().catch(() => ({}));
      throw new Error(errJson.message || `GitHub PUT ${path} fehlgeschlagen (${putRes.status})`);
    }
    return putRes.json();
  }

  async function pushToGitHub() {
    if (state.session?.role !== 'admin') return;
    const repo = $('#ghRepo').value.trim() || 'Labtoso/Tools';
    const branch = $('#ghBranch').value.trim() || 'main';
    const token = $('#ghToken').value.trim() || localStorage.getItem('tools_gh_token') || '';
    const ghOk = $('#ghOk');
    const ghErr = $('#ghErr');
    ghOk.hidden = true;
    ghErr.hidden = true;

    if (!token) {
      switchAdminTab('publish');
      ghErr.textContent = 'Bitte zuerst deinen GitHub Fine-Grained Token (Contents: Write für Labtoso/Tools) eintragen.';
      ghErr.hidden = false;
      $('#admin').scrollIntoView({ behavior: 'smooth' });
      return;
    }

    try {
      const encVault = await encryptVaultDoc(state.rawVaultKey, state.vault);
      await githubPutFile(
        repo,
        branch,
        token,
        'data/vault.enc.json',
        JSON.stringify(encVault, null, 2) + '\n',
        `chore(vault): update encrypted scripts v${state.vault.vaultVersion}`
      );

      if (state.authDoc) {
        await githubPutFile(
          repo,
          branch,
          token,
          'data/auth.json',
          JSON.stringify(state.authDoc, null, 2) + '\n',
          `chore(auth): sync user credentials`
        );
      }

      await idbPut(STORE_KV, false, 'local_dirty');
      state.localDirty = false;
      updateSyncBanner();
      await logAudit(`GitHub Push -> ${repo} (${branch})`);
      switchAdminTab('publish');
      ghOk.textContent = `Erfolgreich auf ${repo} (${branch}) gepusht. GitHub Pages deployt automatisch.`;
      ghOk.hidden = false;
    } catch (err) {
      switchAdminTab('publish');
      ghErr.textContent = err.message || 'GitHub-Push fehlgeschlagen.';
      ghErr.hidden = false;
    }
  }

  /* =========================
     Interactive Stack Comparator (.demo)
     ========================= */
  const INITIAL_STACKS = [
    { id: 'cpp', name: 'C++ Native', sub: 'Win32 / MinGW', score: 8.5, why: 'Standalone ohne Runtime & kein CMD-Fenster' },
    { id: 'cs', name: 'C# / .NET', sub: 'Windows Desktop', score: 6.8, why: 'Schnelle Entwicklung, aber .NET-Runtime nötig' },
    { id: 'bat', name: 'Batch + VBS', sub: 'CMD / WScript', score: 5.5, why: 'Sekundenschnell editierbar, klassische Pranks' },
    { id: 'kt', name: 'Kotlin / Android', sub: 'API 26–34 APK', score: 7.4, why: 'Einzige saubere Option für Android 11–15' },
  ];

  let stacks = INITIAL_STACKS.map((s) => ({ ...s }));

  function renderRankList() {
    const listEl = $('#rankList');
    if (!listEl) return;
    const sorted = [...stacks].sort((a, b) => b.score - a.score);
    const maxScore = Math.max(10, ...sorted.map((s) => s.score));
    listEl.style.height = `${sorted.length * 68}px`;

    if (!listEl.children.length) {
      stacks.forEach((s) => {
        const row = document.createElement('div');
        row.className = 'song';
        row.dataset.id = s.id;
        row.innerHTML = `
          <span class="i">01</span>
          <div style="min-width:0;">
            <div class="t">${escHtml(s.name)} <small>${escHtml(s.sub)}</small></div>
            <div class="why">${escHtml(s.why)}</div>
          </div>
          <div class="acts">
            <button type="button" data-delta="3" title="Favorit (+3)">▲</button>
            <button type="button" data-delta="1" title="Getestet (+1)">✓</button>
            <button type="button" data-delta="-2" title="Abwerten (-2)">▼</button>
          </div>
          <div class="meter"></div>
        `;
        listEl.appendChild(row);
      });
    }

    sorted.forEach((s, idx) => {
      const row = listEl.querySelector(`.song[data-id="${s.id}"]`);
      if (!row) return;
      row.style.transform = `translateY(${idx * 68}px)`;
      row.querySelector('.i').textContent = `0${idx + 1}`;
      const whyEl = row.querySelector('.why');
      whyEl.textContent = `${s.why} (${s.score.toFixed(1)} Pkt)`;
      whyEl.classList.toggle('up', idx === 0);
      const pct = Math.max(6, Math.min(100, (s.score / maxScore) * 100));
      row.querySelector('.meter').style.width = `calc(${pct}% - 30px)`;
    });
  }

  function initRevealObserver() {
    const els = $$('.rv');
    if (!('IntersectionObserver' in window)) {
      els.forEach((el) => el.classList.add('in'));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('in');
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08 }
    );
    els.forEach((el) => io.observe(el));
  }

  /* =========================
     Event Wiring
     ========================= */
  function init() {
    applyAccent(state.accent);
    applyLang(state.lang);
    startAmbientCanvas($('#loginCanvas'));
    renderRankList();

    window.addEventListener('scroll', () => {
      $('#bar').classList.toggle('solid', window.scrollY > 24);
    }, { passive: true });

    // Settings drawer
    $('#gear').addEventListener('click', () => setSettingsOpen(true));
    $('#closeSettings').addEventListener('click', () => setSettingsOpen(false));
    $('#scrim').addEventListener('click', () => {
      setSettingsOpen(false);
      setPreviewOpen(false);
    });

    $('#langChoice').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-lang]');
      if (btn) applyLang(btn.dataset.lang);
    });

    $('#accentChoice').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-accent]');
      if (btn) applyAccent(btn.dataset.accent);
    });

    // Mobile sheet
    $('#burger').addEventListener('click', () => $('#sheet').classList.toggle('open'));
    $$('#sheet a').forEach((a) => a.addEventListener('click', () => $('#sheet').classList.remove('open')));

    // Login
    $('#togglePw').addEventListener('click', () => {
      const input = $('#loginPass');
      input.type = input.type === 'password' ? 'text' : 'password';
    });

    $('#loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = $('#loginError');
      const btn = $('#loginSubmit');
      errEl.hidden = true;
      btn.disabled = true;
      btn.textContent = 'Prüfe Schlüssel…';

      try {
        await handleLogin($('#loginUser').value, $('#loginPass').value);
      } catch (err) {
        errEl.textContent = err.message || 'Anmeldung fehlgeschlagen.';
        errEl.hidden = false;
      } finally {
        btn.disabled = false;
        btn.textContent = I18N[state.lang].btnLogin;
      }
    });

    $('#navLogoutBtn').addEventListener('click', logout);
    $('#panelLogoutBtn').addEventListener('click', logout);

    // Vault filter & search
    $('#catFilter').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-cat]');
      if (!btn) return;
      state.filterCat = btn.dataset.cat;
      $$('#catFilter button').forEach((b) => b.classList.toggle('on', b === btn));
      renderScripts();
    });

    $('#scriptSearch').addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      renderScripts();
    });

    // Vault row actions
    $('#scriptList').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn || !state.vault) return;
      const idx = state.vault.scripts.findIndex((s) => s.id === btn.dataset.id);
      if (idx < 0) return;
      const script = state.vault.scripts[idx];
      const act = btn.dataset.act;
      const isAdmin = state.session?.role === 'admin';

      if (act === 'download') {
        downloadScript(script);
      } else if (act === 'preview' && isAdmin) {
        openScriptPreview(script);
      } else if (act === 'edit' && isAdmin) {
        populateEditForm(script);
      } else if (act === 'pin' && isAdmin) {
        script.pinned = !script.pinned;
        await persistVaultLocally(`${script.pinned ? 'Angepinnt' : 'Entpinnt'}: ${script.title}`);
      } else if (act === 'toggle-vis' && isAdmin) {
        script.visibility = script.visibility === 'admin' ? 'public' : 'admin';
        await persistVaultLocally(`Sichtbarkeit (${script.visibility}): ${script.title}`);
      } else if (act === 'up' && isAdmin && idx > 0) {
        [state.vault.scripts[idx - 1], state.vault.scripts[idx]] = [state.vault.scripts[idx], state.vault.scripts[idx - 1]];
        await persistVaultLocally(`Reihenfolge geändert: ${script.title}`);
      } else if (act === 'down' && isAdmin && idx < state.vault.scripts.length - 1) {
        [state.vault.scripts[idx + 1], state.vault.scripts[idx]] = [state.vault.scripts[idx], state.vault.scripts[idx + 1]];
        await persistVaultLocally(`Reihenfolge geändert: ${script.title}`);
      } else if (act === 'delete' && isAdmin) {
        if (!confirm(`Skript „${script.title}“ wirklich aus dem Vault löschen?`)) return;
        state.vault.scripts.splice(idx, 1);
        await persistVaultLocally(`Gelöscht: ${script.filename}`);
      }
    });

    // Code Preview Modal (Admin)
    $('#closePreview').addEventListener('click', () => setPreviewOpen(false));
    $('#pmCopyBtn').addEventListener('click', async () => {
      await navigator.clipboard.writeText($('#pmCode').textContent || '');
      $('#pmCopyBtn').textContent = 'Kopiert';
      setTimeout(() => ($('#pmCopyBtn').textContent = 'Code kopieren'), 1500);
    });
    $('#pmDownloadBtn').addEventListener('click', () => {
      const s = state.vault?.scripts.find((x) => x.id === state.previewScriptId);
      if (s) downloadScript(s);
    });

    // Admin Studio Tabs
    $('#adminTabs').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-atab]');
      if (btn) switchAdminTab(btn.dataset.atab);
    });

    // Live preview updates as Admin types
    ['fTitle', 'fBadge', 'fFilename', 'fCategory', 'fVersion', 'fPlatform', 'fVisibility', 'fPinned', 'fDesc', 'fStop', 'fContent'].forEach((id) => {
      const el = $(`#${id}`);
      if (!el) return;
      el.addEventListener('input', () => {
        if (id === 'fContent') updateEditorStats();
        updateLivePreview();
      });
      el.addEventListener('change', updateLivePreview);
    });

    // Tab indentation in code editor
    $('#fContent').addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        const el = e.target;
        const start = el.selectionStart;
        const end = el.selectionEnd;
        el.value = el.value.substring(0, start) + '  ' + el.value.substring(end);
        el.selectionStart = el.selectionEnd = start + 2;
        updateEditorStats();
      }
    });

    $('#bumpVersionBtn').addEventListener('click', () => {
      $('#fVersion').value = bumpPatchVersion($('#fVersion').value.trim() || '1.0.0');
      updateLivePreview();
    });

    $('#ceInsertTpl').addEventListener('click', () => {
      const cat = $('#fCategory').value;
      const templates = {
        batch: '@echo off\ntitle Labtoso Tool\ncolor 0a\necho Starte Tool...\npause\n',
        cpp: '#include <windows.h>\n\nint WINAPI WinMain(HINSTANCE, HINSTANCE, LPSTR, int) {\n  return 0;\n}\n',
        android: 'package de.labtoso.tool\n\n// Kotlin Android Entry\n',
        other: '# Labtoso Tool\n',
      };
      $('#fContent').value = templates[cat] || templates.other;
      updateEditorStats();
      updateLivePreview();
    });

    $('#ceClear').addEventListener('click', () => {
      $('#fContent').value = '';
      updateEditorStats();
      updateLivePreview();
    });

    // Drag & drop upload
    const dz = $('#dropzone');
    const fi = $('#fileInput');
    dz.addEventListener('click', () => fi.click());
    dz.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fi.click();
      }
    });
    dz.addEventListener('dragover', (e) => {
      e.preventDefault();
      dz.classList.add('drag');
    });
    dz.addEventListener('dragleave', () => dz.classList.remove('drag'));
    dz.addEventListener('drop', (e) => {
      e.preventDefault();
      dz.classList.remove('drag');
      if (e.dataTransfer.files?.[0]) handlePickedFile(e.dataTransfer.files[0]);
    });
    fi.addEventListener('change', () => {
      if (fi.files?.[0]) handlePickedFile(fi.files[0]);
      fi.value = '';
    });

    // Save Script (Upload / Edit)
    $('#uploadForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (state.session?.role !== 'admin' || !state.vault) return;

      const okEl = $('#uploadSuccess');
      const errEl = $('#uploadError');
      okEl.hidden = true;
      errEl.hidden = true;

      const title = $('#fTitle').value.trim();
      const filename = $('#fFilename').value.trim();
      const description = $('#fDesc').value.trim();
      if (!title || !filename || !description) {
        errEl.textContent = 'Titel, Dateiname und Beschreibung sind Pflichtfelder.';
        errEl.hidden = false;
        return;
      }

      const isBinary = Boolean(state.pendingFile?.isBinary);
      const content = isBinary ? '' : $('#fContent').value;
      if (!isBinary && !content.trim()) {
        errEl.textContent = 'Bitte eine Datei auswählen oder Skript-Code im Editor eingeben.';
        errEl.hidden = false;
        return;
      }

      const now = new Date().toISOString();
      const editId = $('#editScriptId').value;

      const record = {
        id: editId || `scr-${Date.now()}`,
        title,
        badge: $('#fBadge').value.trim(),
        filename,
        category: $('#fCategory').value,
        version: $('#fVersion').value.trim() || '1.0.0',
        platform: $('#fPlatform').value.trim() || 'Windows',
        visibility: $('#fVisibility').value,
        pinned: Boolean($('#fPinned').checked),
        description,
        stopCommand: $('#fStop').value.trim(),
        isBinary,
        mimeType: state.pendingFile?.mimeType || 'text/plain',
        size: isBinary ? state.pendingFile.size : new TextEncoder().encode(content).length,
        uploadedBy: state.session.username,
        updatedAt: now,
      };

      if (isBinary) record.contentBase64 = state.pendingFile.base64;
      else record.content = content;

      if (editId) {
        const idx = state.vault.scripts.findIndex((s) => s.id === editId);
        if (idx >= 0) {
          record.createdAt = state.vault.scripts[idx].createdAt || now;
          state.vault.scripts[idx] = record;
        }
        await persistVaultLocally(`Bearbeitet: ${title} (${filename})`);
        okEl.textContent = `„${title}“ aktualisiert und lokal gespeichert.`;
      } else {
        record.createdAt = now;
        state.vault.scripts.unshift(record);
        await persistVaultLocally(`Upload: ${title} (${filename})`);
        okEl.textContent = `„${title}“ hochgeladen und im Vault gespeichert.`;
      }

      okEl.hidden = false;
      resetUploadForm();
    });

    $('#cancelEditBtn').addEventListener('click', resetUploadForm);

    // Tab 2: Site Display Form
    $('#displayForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (state.session?.role !== 'admin' || !state.vault) return;
      state.vault.siteConfig = {
        heroLine1: $('#dHero1').value.trim() || DEFAULT_SITE_CONFIG.heroLine1,
        heroLine2: $('#dHero2').value.trim() || DEFAULT_SITE_CONFIG.heroLine2,
        heroAccent: $('#dHeroAccent').value.trim() || DEFAULT_SITE_CONFIG.heroAccent,
        heroLead: $('#dHeroLead').value.trim() || DEFAULT_SITE_CONFIG.heroLead,
        vaultTitle: $('#dVaultTitle').value.trim() || DEFAULT_SITE_CONFIG.vaultTitle,
        vaultAccent: $('#dVaultAccent').value.trim() || DEFAULT_SITE_CONFIG.vaultAccent,
        vaultSub: $('#dVaultSub').value.trim() || DEFAULT_SITE_CONFIG.vaultSub,
        announcement: $('#dAnnouncement').value.trim(),
      };
      await persistVaultLocally('Seiten-Display aktualisiert');
      const ok = $('#displayOk');
      ok.textContent = 'Display-Texte gespeichert und live übernommen.';
      ok.hidden = false;
    });

    $('#resetDisplayBtn').addEventListener('click', async () => {
      if (state.session?.role !== 'admin' || !state.vault) return;
      state.vault.siteConfig = { ...DEFAULT_SITE_CONFIG };
      await persistVaultLocally('Seiten-Display zurückgesetzt');
      const ok = $('#displayOk');
      ok.textContent = 'Standard-Texte wiederhergestellt.';
      ok.hidden = false;
    });

    // Tab 3: User Management
    $('#userTableBody').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-del-user]');
      if (!btn || state.session?.role !== 'admin' || !state.authDoc) return;
      const target = btn.dataset.delUser;
      if (target.toLowerCase() === state.session.username.toLowerCase()) return;
      if (!confirm(`Account „${target}“ wirklich entfernen?`)) return;
      state.authDoc.users = state.authDoc.users.filter((u) => u.username !== target);
      state.authDoc.updatedAt = new Date().toISOString();
      await idbPut(STORE_KV, state.authDoc, 'auth_override');
      await idbPut(STORE_KV, true, 'local_dirty');
      state.localDirty = true;
      updateSyncBanner();
      renderUsersTable();
      await logAudit(`Account entfernt: ${target}`);
    });

    $('#addUserForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (state.session?.role !== 'admin' || !state.rawVaultKey || !state.authDoc) return;
      const ok = $('#addUserOk');
      const err = $('#addUserErr');
      ok.hidden = true;
      err.hidden = true;

      const uname = $('#newUsername').value.trim();
      const role = $('#newUserRole').value;
      const pw = $('#newUserPass').value;

      if (!uname || pw.length < 8) {
        err.textContent = 'Benutzername erforderlich und Passwort mind. 8 Zeichen.';
        err.hidden = false;
        return;
      }
      if (state.authDoc.users.some((u) => u.username.toLowerCase() === uname.toLowerCase())) {
        err.textContent = `Benutzername „${uname}“ existiert bereits.`;
        err.hidden = false;
        return;
      }

      const wrapped = await wrapVaultKey(state.rawVaultKey, pw);
      state.authDoc.users.push({
        username: uname,
        role,
        displayName: uname,
        ...wrapped,
      });
      state.authDoc.updatedAt = new Date().toISOString();
      await idbPut(STORE_KV, state.authDoc, 'auth_override');
      await idbPut(STORE_KV, true, 'local_dirty');
      state.localDirty = true;
      updateSyncBanner();
      renderUsersTable();
      await logAudit(`Account angelegt: ${uname} (${role})`);
      $('#addUserForm').reset();
      ok.textContent = `Account „${uname}“ (${role}) angelegt. Zum Veröffentlichen auf GitHub pushen.`;
      ok.hidden = false;
    });

    $('#updatePwBtn').addEventListener('click', async () => {
      if (state.session?.role !== 'admin' || !state.rawVaultKey || !state.authDoc) return;
      const target = $('#pwTargetUser').value;
      const newPw = $('#pwNewVal').value;
      const pwOk = $('#pwOk');
      const pwErr = $('#pwErr');
      pwOk.hidden = true;
      pwErr.hidden = true;

      if (newPw.length < 8) {
        pwErr.textContent = 'Passwort muss mindestens 8 Zeichen lang sein.';
        pwErr.hidden = false;
        return;
      }

      const entry = state.authDoc.users.find((u) => u.username === target);
      if (!entry) return;
      const wrapped = await wrapVaultKey(state.rawVaultKey, newPw);
      Object.assign(entry, wrapped);
      state.authDoc.updatedAt = new Date().toISOString();
      await idbPut(STORE_KV, state.authDoc, 'auth_override');
      await idbPut(STORE_KV, true, 'local_dirty');
      state.localDirty = true;
      updateSyncBanner();
      await logAudit(`Passwort geändert: ${target}`);
      $('#pwNewVal').value = '';
      pwOk.textContent = `Passwort für „${target}“ aktualisiert. Zum Veröffentlichen auf GitHub pushen oder auth.json exportieren.`;
      pwOk.hidden = false;
    });

    // Tab 4: Export / Import / GitHub Push / Version Restore
    const exportVaultFn = async () => {
      if (state.session?.role !== 'admin') return;
      const enc = await encryptVaultDoc(state.rawVaultKey, state.vault);
      triggerJsonDownload('vault.enc.json', enc);
    };
    $('#exportVaultBtn').addEventListener('click', exportVaultFn);
    $('#exportVaultBtn2').addEventListener('click', exportVaultFn);

    $('#exportAuthBtn').addEventListener('click', () => {
      if (state.session?.role !== 'admin' || !state.authDoc) return;
      triggerJsonDownload('auth.json', state.authDoc);
    });

    $('#importVaultBtn').addEventListener('click', () => $('#importVaultFile').click());
    $('#importVaultFile').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file || state.session?.role !== 'admin' || !state.rawVaultKey) return;
      try {
        const enc = JSON.parse(await file.text());
        const decrypted = await decryptVaultDoc(state.rawVaultKey, enc);
        if (!Array.isArray(decrypted.scripts)) throw new Error('Ungültiges Vault-Format.');
        state.vault = decrypted;
        await persistVaultLocally(`Backup importiert (${file.name})`);
        alert('Vault-Backup erfolgreich entschlüsselt und wiederhergestellt.');
      } catch {
        alert('Import fehlgeschlagen: Datei passt nicht zum aktuellen Vault-Schlüssel oder ist ungültig.');
      }
    });

    $('#versionList').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-restore]');
      if (!btn || state.session?.role !== 'admin') return;
      const all = await idbGetAll(STORE_VERSIONS);
      const snap = all.find((x) => x.id === btn.dataset.restore);
      if (!snap) return;
      try {
        const restored = await decryptVaultDoc(state.rawVaultKey, snap.encDoc);
        state.vault = restored;
        await idbPut(STORE_KV, snap.encDoc, 'vault_override_enc');
        await idbPut(STORE_KV, true, 'local_dirty');
        state.localDirty = true;
        applySiteConfig();
        renderScripts();
        updateStats();
        updateSyncBanner();
        await logAudit(`Snapshot wiederhergestellt: v${snap.version}`);
      } catch {
        alert('Snapshot konnte nicht wiederhergestellt werden.');
      }
    });

    $('#saveGhBtn').addEventListener('click', () => {
      localStorage.setItem('tools_gh_repo', $('#ghRepo').value.trim() || 'Labtoso/Tools');
      localStorage.setItem('tools_gh_branch', $('#ghBranch').value.trim() || 'main');
      localStorage.setItem('tools_gh_token', $('#ghToken').value.trim());
      $('#ghOk').textContent = 'GitHub-Einstellungen lokal im Browser gespeichert.';
      $('#ghOk').hidden = false;
      $('#ghErr').hidden = true;
    });

    $('#pushGhBtn').addEventListener('click', pushToGitHub);
    $('#quickPushBtn').addEventListener('click', pushToGitHub);

    // Stack Comparator & Reference Tabs (Admin-only)
    $('#rankList').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-delta]');
      if (!btn) return;
      const row = btn.closest('.song');
      const item = stacks.find((s) => s.id === row.dataset.id);
      if (!item) return;
      item.score = Math.max(0.5, item.score + Number(btn.dataset.delta));
      renderRankList();
    });

    $('#resetRank').addEventListener('click', () => {
      stacks = INITIAL_STACKS.map((s) => ({ ...s }));
      renderRankList();
    });

    $('#refTabs').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-tab]');
      if (!btn) return;
      const tab = btn.dataset.tab;
      $$('#refTabs button').forEach((b) => b.classList.toggle('on', b === btn));
      $$('.pane[data-pane]').forEach((p) => p.classList.toggle('on', p.dataset.pane === tab));
    });

    $$('.copy-term').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const pre = btn.closest('.term').querySelector('pre');
        await navigator.clipboard.writeText(pre.textContent || '');
        const orig = btn.textContent;
        btn.textContent = 'Kopiert';
        setTimeout(() => (btn.textContent = orig), 1500);
      });
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        setSettingsOpen(false);
        setPreviewOpen(false);
        $('#sheet').classList.remove('open');
      }
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
