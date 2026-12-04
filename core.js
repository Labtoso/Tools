window.ToolsCore = (() => {
  'use strict';

  const DB_NAME = 'labtoso_tools_db';
  const DB_VERSION = 2;
  const STORE_KV = 'kv';
  const STORE_VERSIONS = 'versions';
  const STORE_BLOBS = 'blobs';
  const SESSION_COOKIE = 'labtoso_tools_session';
  const SAVED_ACCOUNTS_KEY = 'labtoso_tools_accounts';
  const LOCAL_AUTH_KEY = 'labtoso_tools_local_auth';
  const SESSION_MAX_AGE = 60 * 60 * 24 * 30;

  const DEFAULT_SITE_CONFIG = {
    heroLine1: 'Labtoso Tools.',
    heroLine2: '',
    heroAccent: '',
    heroLead: 'Windows & Android',
    vaultTitle: 'Downloads',
    vaultAccent: '',
    vaultSub: '',
    announcement: '',
  };

  const CAT_LABELS = {
    batch: 'Batch / VBS',
    cpp: 'Remake',
    spinoff: 'Spinoff',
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

  function bytesToB64Url(bytes) {
    return bytesToB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  function b64UrlToBytes(b64u) {
    let s = String(b64u || '').trim().replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    return b64ToBytes(s);
  }

  function generateOneTimePassword() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const rnd = crypto.getRandomValues(new Uint8Array(12));
    let raw = '';
    for (let i = 0; i < 12; i++) raw += alphabet[rnd[i] % alphabet.length];
    return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
  }

  function escHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function stripMarkdown(src = '') {
    return String(src || '')
      .replace(/\r\n?/g, '\n')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/<\/?u>/gi, '')
      .replace(/\+\+([^+]+)\+\+/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/^>\s?/gm, '')
      .replace(/^[\-*+]\s+/gm, '• ')
      .replace(/[*_~]+/g, '')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function renderInlineMd(escapedLine) {
    return escapedLine
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/&lt;u&gt;([\s\S]*?)&lt;\/u&gt;/gi, '<u>$1</u>')
      .replace(/\+\+([^+]+)\+\+/g, '<u>$1</u>')
      .replace(/~~([^~]+)~~/g, '<del>$1</del>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/__([^_]+)__/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<em>$2</em>')
      .replace(/(^|[^_\w])_([^_]+)_(?![_\w])/g, '$1<em>$2</em>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  }

  function renderMarkdown(src = '') {
    const text = String(src || '').replace(/\r\n?/g, '\n');
    if (!text.trim()) return '';

    const codeBlocks = [];
    const withPlaceholders = text.replace(/```[^\n]*\n([\s\S]*?)```/g, (_, code) => {
      const idx = codeBlocks.length;
      codeBlocks.push(`<pre><code>${escHtml(code.replace(/\n$/, ''))}</code></pre>`);
      return `\n@@CODEBLOCK_${idx}@@\n`;
    });

    const lines = withPlaceholders.split('\n');
    const out = [];
    let inUl = false;
    let inOl = false;
    let para = [];
    let emptyRun = 0;

    const flushPara = () => {
      if (!para.length) return;
      out.push(`<p>${para.map((l) => renderInlineMd(escHtml(l))).join('<br>')}</p>`);
      para = [];
    };
    const closeLists = () => {
      if (inUl) { out.push('</ul>'); inUl = false; }
      if (inOl) { out.push('</ol>'); inOl = false; }
    };

    for (const line of lines) {
      const trimmed = line.trim();
      const cbMatch = trimmed.match(/^@@CODEBLOCK_(\d+)@@$/);
      if (cbMatch) {
        emptyRun = 0;
        flushPara();
        closeLists();
        out.push(codeBlocks[Number(cbMatch[1])]);
        continue;
      }
      if (!trimmed) {
        flushPara();
        closeLists();
        emptyRun += 1;
        if (emptyRun > 1 && out.length) {
          out.push('<div class="md-spacer" aria-hidden="true"></div>');
        }
        continue;
      }
      emptyRun = 0;
      if (/^---+$/.test(trimmed) || /^\*\*\*+$/.test(trimmed)) {
        flushPara();
        closeLists();
        out.push('<hr>');
        continue;
      }
      const h = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (h) {
        flushPara();
        closeLists();
        const lvl = Math.min(h[1].length + 2, 6);
        out.push(`<h${lvl}>${renderInlineMd(escHtml(h[2]))}</h${lvl}>`);
        continue;
      }
      const bq = trimmed.match(/^>\s?(.*)$/);
      if (bq) {
        flushPara();
        closeLists();
        out.push(`<blockquote>${renderInlineMd(escHtml(bq[1]))}</blockquote>`);
        continue;
      }
      const ul = trimmed.match(/^[-*+•]\s+(.+)$/);
      if (ul) {
        flushPara();
        if (inOl) { out.push('</ol>'); inOl = false; }
        if (!inUl) { out.push('<ul>'); inUl = true; }
        out.push(`<li>${renderInlineMd(escHtml(ul[1]))}</li>`);
        continue;
      }
      const ol = trimmed.match(/^\d+\.\s+(.+)$/);
      if (ol) {
        flushPara();
        if (inUl) { out.push('</ul>'); inUl = false; }
        if (!inOl) { out.push('<ol>'); inOl = true; }
        out.push(`<li>${renderInlineMd(escHtml(ol[1]))}</li>`);
        continue;
      }
      closeLists();
      para.push(line);
    }

    flushPara();
    closeLists();
    return out.join('');
  }

  function enhanceSelect(selectEl) {
    if (!selectEl || selectEl.dataset.enhanced === '1') return;
    selectEl.dataset.enhanced = '1';

    const wrap = document.createElement('div');
    wrap.className = 'cselect';
    selectEl.parentNode.insertBefore(wrap, selectEl);
    wrap.appendChild(selectEl);
    selectEl.classList.add('cselect-native');
    selectEl.tabIndex = -1;

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'cselect-trigger';
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.innerHTML = `<span class="cselect-val"></span><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`;

    const menu = document.createElement('div');
    menu.className = 'cselect-menu';
    menu.setAttribute('role', 'listbox');
    menu.hidden = true;

    wrap.appendChild(trigger);
    wrap.appendChild(menu);

    const valSpan = trigger.querySelector('.cselect-val');

    function close() {
      menu.hidden = true;
      wrap.classList.remove('open');
      trigger.setAttribute('aria-expanded', 'false');
    }

    function open() {
      document.querySelectorAll('.cselect.open').forEach((other) => {
        if (other !== wrap) {
          other.classList.remove('open');
          const m = other.querySelector('.cselect-menu');
          if (m) m.hidden = true;
        }
      });
      sync();
      menu.hidden = false;
      wrap.classList.add('open');
      trigger.setAttribute('aria-expanded', 'true');
    }

    function sync() {
      const opts = Array.from(selectEl.options);
      const selected = opts.find((o) => o.value === selectEl.value) || opts[0];
      valSpan.textContent = selected ? selected.textContent : '';
      menu.innerHTML = opts
        .map(
          (o) =>
            `<button type="button" role="option" class="cselect-opt${o.value === selectEl.value ? ' on' : ''}" data-val="${escHtml(o.value)}" aria-selected="${o.value === selectEl.value}">${escHtml(o.textContent)}</button>`
        )
        .join('');
    }

    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      if (wrap.classList.contains('open')) close();
      else open();
    });

    menu.addEventListener('click', (e) => {
      const btn = e.target.closest('.cselect-opt');
      if (!btn) return;
      selectEl.value = btn.dataset.val;
      sync();
      close();
      selectEl.dispatchEvent(new Event('change', { bubbles: true }));
      selectEl.dispatchEvent(new Event('input', { bubbles: true }));
    });

    trigger.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    });

    document.addEventListener('click', (e) => {
      if (!wrap.contains(e.target)) close();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') close();
    });

    selectEl.addEventListener('change', sync);
    selectEl.addEventListener('focus', () => trigger.focus());
    const obs = new MutationObserver(sync);
    obs.observe(selectEl, { childList: true, subtree: true, characterData: true });
    selectEl._cselectSync = sync;
    sync();
  }

  function enhanceAllSelects(root = document) {
    root.querySelectorAll('select').forEach(enhanceSelect);
  }

  function syncAllSelects(root = document) {
    root.querySelectorAll('select').forEach((s) => {
      if (typeof s._cselectSync === 'function') s._cselectSync();
    });
  }

  function attachRichToolbar(textarea, toolbarEl) {
    if (!textarea || !toolbarEl) return;

    function insertWrap(before, after, placeholder) {
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const sel = textarea.value.slice(start, end) || placeholder;
      const next = textarea.value.slice(0, start) + before + sel + after + textarea.value.slice(end);
      textarea.value = next;
      const cStart = start + before.length;
      textarea.focus();
      textarea.setSelectionRange(cStart, cStart + sel.length);
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    }

    function insertLinePrefix(prefix) {
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const val = textarea.value;
      const lineStart = val.lastIndexOf('\n', start - 1) + 1;
      const block = val.slice(lineStart, end);
      const lines = (block || '').split('\n').map((l) => (l.startsWith(prefix) ? l : prefix + l));
      const replaced = lines.join('\n');
      textarea.value = val.slice(0, lineStart) + replaced + val.slice(end);
      textarea.focus();
      const pos = lineStart + replaced.length;
      textarea.setSelectionRange(pos, pos);
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    }

    function insertText(str) {
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      textarea.value = textarea.value.slice(0, start) + str + textarea.value.slice(end);
      textarea.focus();
      const pos = start + str.length;
      textarea.setSelectionRange(pos, pos);
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    }

    toolbarEl.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-fmt]');
      if (!btn) return;
      const fmt = btn.dataset.fmt;
      if (fmt === 'h1') insertLinePrefix('# ');
      else if (fmt === 'h2') insertLinePrefix('## ');
      else if (fmt === 'bold') insertWrap('**', '**', 'Fett');
      else if (fmt === 'italic') insertWrap('*', '*', 'Kursiv');
      else if (fmt === 'underline') insertWrap('<u>', '</u>', 'Unterstrichen');
      else if (fmt === 'link') {
        const sel = textarea.value.slice(textarea.selectionStart, textarea.selectionEnd) || 'Linktext';
        const url = prompt('URL eingeben (https://...):', 'https://');
        if (url && /^https?:\/\//i.test(url.trim())) {
          insertWrap('[', `](${url.trim()})`, sel);
        }
      } else if (fmt === 'list') insertLinePrefix('- ');
      else if (fmt === 'sym-arrow') insertText('→ ');
      else if (fmt === 'sym-check') insertText('✓ ');
      else if (fmt === 'sym-warn') insertText('⚠ ');
    });

    textarea.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const pos = textarea.selectionStart;
      if (pos !== textarea.selectionEnd) return;
      const val = textarea.value;
      const lineStart = val.lastIndexOf('\n', pos - 1) + 1;
      const curLine = val.slice(lineStart, pos);

      const m = curLine.match(/^(\s*-\s+)(.*)$/);
      if (!m) return;
      e.preventDefault();
      if (!m[2].trim()) {
        textarea.value = val.slice(0, lineStart) + '\n' + val.slice(pos);
        const nextPos = lineStart + 1;
        textarea.setSelectionRange(nextPos, nextPos);
      } else {
        const insert = `\n${m[1]}`;
        textarea.value = val.slice(0, pos) + insert + val.slice(pos);
        const nextPos = pos + insert.length;
        textarea.setSelectionRange(nextPos, nextPos);
      }
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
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

  function formatVersion(v = '1.0.0') {
    const raw = String(v || '1.0.0').trim();
    if (!raw) return 'v1.0.0';
    if (/^[vV]\d/.test(raw)) return raw;
    if (/^\d+(\.\d+)*$/.test(raw)) return `v${raw}`;
    return raw;
  }

  function bumpVersion(v = '1.0.0', mode = 'auto') {
    const raw = String(v || '').trim();
    if (mode === 'vnum' || (mode === 'auto' && /^[vV](\d+)$/.test(raw))) {
      const m = raw.match(/^([vV])(\d+)$/);
      const prefix = m ? m[1] : 'V';
      const num = m ? parseInt(m[2], 10) : 0;
      return `${prefix}${num + 1}`;
    }
    const parts = raw.replace(/^[vV]/, '').split('.').map((x) => parseInt(x, 10));
    if (parts.length === 3 && !parts.some(Number.isNaN)) {
      parts[2] += 1;
      return parts.join('.');
    }
    if (parts.length === 2 && !parts.some(Number.isNaN)) {
      parts[1] += 1;
      return parts.join('.');
    }
    return mode === 'vnum' ? 'V1' : '1.0.1';
  }

  function bumpPatchVersion(v = '1.0.0') {
    return bumpVersion(v, 'auto');
  }

  function getScriptByteSize(script) {
    if (script.size) return script.size;
    if (script.isBinary && script.contentBase64) {
      return Math.floor((script.contentBase64.length * 3) / 4);
    }
    return new TextEncoder().encode(script.content || '').length;
  }

  function encodeSessionEntry(session, rawVaultKey, ghToken = '') {
    const payload = {
      username: session.username,
      role: session.role,
      displayName: session.displayName || session.username,
      vk: bytesToB64(rawVaultKey),
    };
    if (session.role === 'admin' && ghToken) {
      payload.gt = bytesToB64(new TextEncoder().encode(ghToken));
    }
    return bytesToB64(new TextEncoder().encode(JSON.stringify(payload)));
  }

  function readSavedAccountRawList() {
    const out = [];
    const seen = new Set();
    for (const store of [sessionStorage, localStorage]) {
      try {
        const raw = store.getItem(SAVED_ACCOUNTS_KEY);
        if (!raw) continue;
        const arr = JSON.parse(raw);
        if (!Array.isArray(arr)) continue;
        for (const item of arr) {
          const parsed = decodeSessionB64(item);
          if (!parsed) continue;
          const key = parsed.session.username.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          out.push({ key, b64: item, parsed });
        }
      } catch {
        continue;
      }
    }
    return out;
  }

  function listSavedAccounts() {
    return readSavedAccountRawList().map((x) => x.parsed);
  }

  function upsertSavedAccount(session, rawVaultKey, ghToken = '', persist = true) {
    try {
      const b64 = encodeSessionEntry(session, rawVaultKey, ghToken);
      const targetKey = session.username.toLowerCase();
      const writeStore = (store) => {
        let arr = [];
        try {
          const prev = JSON.parse(store.getItem(SAVED_ACCOUNTS_KEY) || '[]');
          if (Array.isArray(prev)) arr = prev;
        } catch {
          arr = [];
        }
        const filtered = arr.filter((item) => {
          const p = decodeSessionB64(item);
          return p && p.session.username.toLowerCase() !== targetKey;
        });
        filtered.unshift(b64);
        store.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(filtered.slice(0, 8)));
      };
      writeStore(sessionStorage);
      if (persist) writeStore(localStorage);
    } catch {
      return;
    }
  }

  function removeSavedAccount(username) {
    const targetKey = String(username || '').toLowerCase();
    for (const store of [sessionStorage, localStorage]) {
      try {
        const prev = JSON.parse(store.getItem(SAVED_ACCOUNTS_KEY) || '[]');
        if (!Array.isArray(prev)) continue;
        const next = prev.filter((item) => {
          const p = decodeSessionB64(item);
          return p && p.session.username.toLowerCase() !== targetKey;
        });
        store.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(next));
      } catch {
        continue;
      }
    }
  }

  function clearAllSavedAccounts() {
    for (const store of [sessionStorage, localStorage]) {
      try {
        store.removeItem(SAVED_ACCOUNTS_KEY);
      } catch {
        continue;
      }
    }
  }

  function saveSessionCookie(session, rawVaultKey, remember = true, ghToken = '') {
    const rawB64 = encodeSessionEntry(session, rawVaultKey, ghToken);
    const encoded = encodeURIComponent(rawB64);
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    const age = remember ? `; max-age=${SESSION_MAX_AGE}` : '';
    document.cookie = `${SESSION_COOKIE}=${encoded}; path=/; SameSite=Lax${age}${secure}`;
    try {
      sessionStorage.setItem(SESSION_COOKIE, rawB64);
      if (remember) localStorage.setItem(SESSION_COOKIE, rawB64);
      else localStorage.removeItem(SESSION_COOKIE);
    } catch {
      return;
    }
    upsertSavedAccount(session, rawVaultKey, ghToken, remember);
  }

  function decodeSessionB64(rawB64) {
    if (!rawB64) return null;
    try {
      const obj = JSON.parse(new TextDecoder().decode(b64ToBytes(rawB64)));
      if (!obj || !obj.username || !obj.role || !obj.vk) return null;
      return {
        session: {
          username: obj.username,
          role: obj.role,
          displayName: obj.displayName || obj.username,
        },
        rawVaultKey: b64ToBytes(obj.vk),
        ghToken: obj.gt ? new TextDecoder().decode(b64ToBytes(obj.gt)) : '',
      };
    } catch {
      return null;
    }
  }

  function readSessionCookie() {
    const parts = document.cookie ? document.cookie.split('; ') : [];
    const prefix = `${SESSION_COOKIE}=`;
    const match = parts.find((p) => p.startsWith(prefix));
    if (match) {
      const parsed = decodeSessionB64(decodeURIComponent(match.slice(prefix.length)));
      if (parsed) return parsed;
    }
    try {
      const fromSession = decodeSessionB64(sessionStorage.getItem(SESSION_COOKIE));
      if (fromSession) return fromSession;
      const fromLocal = decodeSessionB64(localStorage.getItem(SESSION_COOKIE));
      if (fromLocal) return fromLocal;
    } catch {
      return null;
    }
    return null;
  }

  function clearSessionCookie() {
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${SESSION_COOKIE}=; path=/; max-age=0; SameSite=Lax${secure}`;
    try {
      sessionStorage.removeItem(SESSION_COOKIE);
      localStorage.removeItem(SESSION_COOKIE);
    } catch {
      return;
    }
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

  async function encryptSecretWithPassword(secretText, password, iterations = 150000) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const kek = await deriveKek(password, salt, iterations);
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, kek, new TextEncoder().encode(secretText));
    return {
      salt: bytesToB64(salt),
      iv: bytesToB64(iv),
      iterations,
      ciphertext: bytesToB64(ct),
    };
  }

  async function decryptSecretWithPassword(encObj, password) {
    if (!encObj || !encObj.salt || !encObj.iv || !encObj.ciphertext) return '';
    const kek = await deriveKek(password, b64ToBytes(encObj.salt), encObj.iterations || 150000);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(encObj.iv) }, kek, b64ToBytes(encObj.ciphertext));
    return new TextDecoder().decode(pt);
  }

  async function decryptVaultDoc(rawVaultKey, encDoc) {
    if (encDoc && encDoc.bin) {
      const buf = encDoc.bin instanceof Uint8Array ? encDoc.bin : new Uint8Array(encDoc.bin);
      if (buf.length < 30 || buf[0] !== 2) throw new Error('Ungültiger Vault.');
      const plainGz = await aesDecryptRaw(rawVaultKey, buf.subarray(1));
      return JSON.parse(new TextDecoder().decode(await gunzipBytes(plainGz)));
    }
    const iv = b64ToBytes(encDoc.iv);
    const ct = b64ToBytes(encDoc.ciphertext);
    const key = await crypto.subtle.importKey('raw', rawVaultKey, { name: 'AES-GCM' }, false, ['decrypt']);
    const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
    return JSON.parse(new TextDecoder().decode(plainBuf));
  }

  function toHex(bytes) {
    return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  async function gzipBytes(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function gunzipBytes(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function aesEncryptRaw(rawKey, bytes) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await crypto.subtle.importKey('raw', rawKey, { name: 'AES-GCM' }, false, ['encrypt']);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
    const out = new Uint8Array(12 + ct.length);
    out.set(iv, 0);
    out.set(ct, 12);
    return out;
  }

  async function aesDecryptRaw(rawKey, buf) {
    const key = await crypto.subtle.importKey('raw', rawKey, { name: 'AES-GCM' }, false, ['decrypt']);
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.subarray(0, 12) }, key, buf.subarray(12)));
  }

  async function sealVaultBytes(rawVaultKey, vaultObj) {
    const gz = await gzipBytes(new TextEncoder().encode(JSON.stringify(vaultObj)));
    const enc = await aesEncryptRaw(rawVaultKey, gz);
    const out = new Uint8Array(1 + enc.length);
    out[0] = 2;
    out.set(enc, 1);
    return out;
  }

  const UID_SALT = new TextEncoder().encode('labtoso-tools-uid-v1');

  async function userLookupId(username) {
    const base = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(String(username || '').trim().toLowerCase()),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: UID_SALT, iterations: 200000, hash: 'SHA-256' },
      base,
      256
    );
    return toHex(new Uint8Array(bits));
  }

  async function findAuthEntry(authWire, username) {
    const users = Array.isArray(authWire?.users) ? authWire.users : [];
    const lower = String(username || '').trim().toLowerCase();
    const legacy = users.find((u) => u.username && u.username.toLowerCase() === lower);
    if (legacy) return legacy;
    if (!users.some((u) => u.id)) return null;
    const id = await userLookupId(lower);
    return users.find((u) => u.id === id) || null;
  }

  async function readAuthMeta(entry, rawVaultKey) {
    if (entry.username) {
      return {
        username: entry.username,
        role: entry.role,
        displayName: entry.displayName || entry.username,
        mustChangePassword: Boolean(entry.mustChangePassword),
      };
    }
    const plain = await aesDecryptRaw(rawVaultKey, b64ToBytes(entry.meta));
    const meta = JSON.parse(new TextDecoder().decode(plain));
    return {
      username: meta.username,
      role: meta.role,
      displayName: meta.displayName || meta.username,
      mustChangePassword: Boolean(meta.mustChangePassword),
    };
  }

  async function openAuthDoc(rawVaultKey, authWire) {
    const users = await Promise.all(
      (authWire?.users || []).map(async (e) => {
        const meta = await readAuthMeta(e, rawVaultKey);
        const out = {
          username: meta.username,
          role: meta.role,
          displayName: meta.displayName,
          mustChangePassword: Boolean(meta.mustChangePassword),
          salt: e.salt,
          iv: e.iv,
          iterations: e.iterations || 150000,
          wrappedKey: e.wrappedKey,
        };
        if (e.encGhToken) out.encGhToken = e.encGhToken;
        return out;
      })
    );
    return { users, updatedAt: authWire?.updatedAt || new Date().toISOString() };
  }

  async function sealAuthBytes(rawVaultKey, authDoc) {
    const users = await Promise.all(
      (authDoc?.users || []).map(async (u) => {
        const metaObj = {
          username: u.username,
          role: u.role,
          displayName: u.displayName || u.username,
        };
        if (u.mustChangePassword) metaObj.mustChangePassword = true;
        const metaBytes = new TextEncoder().encode(JSON.stringify(metaObj));
        const out = {
          id: await userLookupId(u.username),
          salt: u.salt,
          iv: u.iv,
          iterations: u.iterations || 150000,
          wrappedKey: u.wrappedKey,
          meta: bytesToB64(await aesEncryptRaw(rawVaultKey, metaBytes)),
        };
        if (u.encGhToken) out.encGhToken = u.encGhToken;
        return out;
      })
    );
    for (let i = users.length - 1; i > 0; i--) {
      const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
      [users[i], users[j]] = [users[j], users[i]];
    }
    return gzipBytes(new TextEncoder().encode(JSON.stringify({ v: 2, users })));
  }

  function getLocalAccounts() {
    try {
      const raw = localStorage.getItem(LOCAL_AUTH_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  function saveLocalAccount(entry) {
    try {
      const list = getLocalAccounts().filter(
        (u) => u.username && u.username.toLowerCase() !== entry.username.toLowerCase()
      );
      list.unshift(entry);
      localStorage.setItem(LOCAL_AUTH_KEY, JSON.stringify(list.slice(0, 12)));
    } catch {
      return;
    }
  }

  async function createInviteToken(rawVaultKey, opts = {}) {
    const role = opts.role === 'admin' ? 'admin' : 'user';
    const preUser = String(opts.preUser || '').trim();
    const hours = Number(opts.expiresHours) || 0;
    const pin = String(opts.pin || '').trim();
    const payload = {
      v: 1,
      r: role,
      u: preUser,
      e: hours > 0 ? Date.now() + hours * 3600000 : 0,
      p: pin ? 1 : 0,
    };
    if (pin) {
      payload.w = await wrapVaultKey(rawVaultKey, pin, 150000);
    } else {
      payload.k = bytesToB64(rawVaultKey);
    }
    return bytesToB64Url(new TextEncoder().encode(JSON.stringify(payload)));
  }

  function parseInviteToken(tokenStr) {
    let payload;
    try {
      payload = JSON.parse(new TextDecoder().decode(b64UrlToBytes(tokenStr)));
    } catch {
      throw new Error('Ungültiger Einladungs-Link.');
    }
    if (!payload || payload.v !== 1 || (!payload.k && !payload.w)) {
      throw new Error('Ungültiger Einladungs-Link.');
    }
    if (payload.e && Date.now() > payload.e) {
      throw new Error('Dieser Einladungs-Link ist abgelaufen.');
    }
    return {
      role: payload.r === 'admin' ? 'admin' : 'user',
      preUser: payload.u || '',
      expiresAt: payload.e || 0,
      needsPin: Boolean(payload.p),
      payload,
    };
  }

  async function redeemInviteToken(parsed, pin = '') {
    if (parsed.needsPin) {
      if (!pin) throw new Error('Bitte Einmal-Code eingeben.');
      try {
        return await unwrapVaultKey(parsed.payload.w, pin);
      } catch {
        throw new Error('Falscher Einmal-Code.');
      }
    }
    return b64ToBytes(parsed.payload.k);
  }

  function createSyncCode({ username, role, displayName, wrapped }) {
    const obj = {
      v: 1,
      u: username,
      r: role === 'admin' ? 'admin' : 'user',
      d: displayName || username,
      s: wrapped.salt,
      i: wrapped.iv,
      n: wrapped.iterations || 150000,
      k: wrapped.wrappedKey,
    };
    return `lbt-sync:${bytesToB64Url(new TextEncoder().encode(JSON.stringify(obj)))}`;
  }

  function parseSyncCode(codeStr) {
    const trimmed = String(codeStr || '').trim();
    if (!trimmed.startsWith('lbt-sync:')) {
      throw new Error('Ungültiger Sync-Code (muss mit lbt-sync: beginnen).');
    }
    let obj;
    try {
      obj = JSON.parse(new TextDecoder().decode(b64UrlToBytes(trimmed.slice(9))));
    } catch {
      throw new Error('Sync-Code konnte nicht gelesen werden.');
    }
    if (!obj || obj.v !== 1 || !obj.u || !obj.s || !obj.i || !obj.k) {
      throw new Error('Sync-Code ist unvollständig.');
    }
    return {
      username: String(obj.u).trim(),
      role: obj.r === 'admin' ? 'admin' : 'user',
      displayName: String(obj.d || obj.u).trim(),
      salt: obj.s,
      iv: obj.i,
      iterations: Number(obj.n) || 150000,
      wrappedKey: obj.k,
      mustChangePassword: false,
    };
  }

  async function loadAuthWire(basePath = '') {
    const localAuth = await idbGet(STORE_KV, 'auth_override');
    const localDirty = await idbGet(STORE_KV, 'local_dirty');
    if (localAuth && localDirty && Array.isArray(localAuth.users)) return localAuth;
    const res = await fetch(`${basePath}data/a.lbt?t=${Date.now()}`, { cache: 'no-store' });
    if (res.ok) {
      const bytes = new Uint8Array(await res.arrayBuffer());
      return JSON.parse(new TextDecoder().decode(await gunzipBytes(bytes)));
    }
    const legacy = await fetch(`${basePath}data/auth.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!legacy.ok) throw new Error('Auth-Daten konnten nicht geladen werden.');
    return legacy.json();
  }

  async function authenticate(basePath, username, password) {
    const wire = await loadAuthWire(basePath);
    const remoteEntry = await findAuthEntry(wire, username);
    const localEntry = getLocalAccounts().find(
      (u) => u.username && u.username.toLowerCase() === String(username || '').trim().toLowerCase()
    );

    if (localEntry && (!remoteEntry || (localEntry.replacesSalt && remoteEntry.salt === localEntry.replacesSalt))) {
      try {
        const rawVaultKey = await unwrapVaultKey(localEntry, password);
        return {
          session: {
            username: localEntry.username,
            role: localEntry.role,
            displayName: localEntry.displayName || localEntry.username,
            mustChangePassword: false,
          },
          rawVaultKey,
          ghToken: '',
          authSalt: localEntry.salt,
        };
      } catch {
        throw new Error('Ungültiger Benutzername oder Passwort.');
      }
    }

    if (!remoteEntry) throw new Error('Ungültiger Benutzername oder Passwort.');
    let rawVaultKey;
    try {
      rawVaultKey = await unwrapVaultKey(remoteEntry, password);
    } catch {
      throw new Error('Ungültiger Benutzername oder Passwort.');
    }
    const meta = await readAuthMeta(remoteEntry, rawVaultKey);
    let ghToken = '';
    if (meta.role === 'admin' && remoteEntry.encGhToken) {
      try {
        ghToken = await decryptSecretWithPassword(remoteEntry.encGhToken, password);
      } catch {
        ghToken = '';
      }
    }
    return { session: meta, rawVaultKey, ghToken, authSalt: remoteEntry.salt };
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

  async function deriveBlobKey(rawVaultKey, saltBytes, usage) {
    const hkdfKey = await crypto.subtle.importKey('raw', rawVaultKey, 'HKDF', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: saltBytes,
        info: new TextEncoder().encode('labtoso-tools-lbt-v2'),
      },
      hkdfKey,
      { name: 'AES-GCM', length: 256 },
      false,
      [usage]
    );
  }

  async function encryptBinaryBlob(rawVaultKey, rawBytes) {
    const data = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveBlobKey(rawVaultKey, salt, 'encrypt');
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data));
    const combined = new Uint8Array(28 + ct.length);
    combined.set(salt, 0);
    combined.set(iv, 16);
    combined.set(ct, 28);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', combined));
    const blobId = Array.from(digest)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return { blobId, blobBytes: combined };
  }

  async function decryptBinaryBlob(rawVaultKey, combinedBytes) {
    const buf = combinedBytes instanceof Uint8Array ? combinedBytes : new Uint8Array(combinedBytes);
    if (buf.length < 44) throw new Error('Ungültige verschlüsselte Datei.');
    const salt = buf.subarray(0, 16);
    const iv = buf.subarray(16, 28);
    const ct = buf.subarray(28);
    const key = await deriveBlobKey(rawVaultKey, salt, 'decrypt');
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
    return new Uint8Array(plain);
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
        if (!db.objectStoreNames.contains(STORE_BLOBS)) {
          db.createObjectStore(STORE_BLOBS);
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
    return loadAuthWire(basePath);
  }

  async function loadEncryptedVaultDocument(basePath = '') {
    const localVaultEnc = await idbGet(STORE_KV, 'vault_override_enc');
    const localDirty = await idbGet(STORE_KV, 'local_dirty');
    if (localVaultEnc && localDirty) {
      return { encDoc: localVaultEnc, localDirty: true };
    }
    const resBin = await fetch(`${basePath}data/v.lbt?t=${Date.now()}`, { cache: 'no-store' });
    if (resBin.ok) {
      return { encDoc: { bin: new Uint8Array(await resBin.arrayBuffer()) }, localDirty: false };
    }
    const res = await fetch(`${basePath}data/vault.enc.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error('Vault konnte nicht geladen werden.');
    return { encDoc: await res.json(), localDirty: false };
  }

  async function downloadScript(script, rawVaultKey = null, basePath = '') {
    let blob;
    if (script.blobId && rawVaultKey) {
      let encBytes = await idbGet(STORE_BLOBS, script.blobId);
      if (encBytes && !(encBytes instanceof Uint8Array)) {
        encBytes = new Uint8Array(encBytes);
      }
      if (!encBytes) {
        const res = await fetch(`${basePath}data/blobs/${script.blobId}.lbt?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) throw new Error('Verschlüsselte Datei konnte nicht geladen werden.');
        encBytes = new Uint8Array(await res.arrayBuffer());
      }
      const plainBytes = await decryptBinaryBlob(rawVaultKey, encBytes);
      blob = new Blob([plainBytes], {
        type: script.mimeType || 'application/octet-stream',
      });
    } else if (script.isBinary && script.contentBase64) {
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

  const ACCENTS = {
    amber: { hex: '#e09145', rgb: '224, 145, 69', ink: '#1a0f05' },
    plum: { hex: '#b56c9e', rgb: '181, 108, 158', ink: '#1a0914' },
    crimson: { hex: '#d95d5d', rgb: '217, 93, 93', ink: '#1a0606' },
    sage: { hex: '#8fb89d', rgb: '143, 184, 157', ink: '#08120c' },
    silver: { hex: '#d4d4d8', rgb: '212, 212, 216', ink: '#0b0b0c' },
  };

  const THEMES = {
    obsidian: { bg: '#0b0b0c', bg2: '#131315', bg3: '#1a1a1d', line: '#222225', line2: '#2e2e33', paper: '#ededee', muted: '#a1a1a8', dim: '#6c6c74' },
    sequoia: { bg: '#100e0d', bg2: '#181513', bg3: '#221d1a', line: '#2b2420', line2: '#3b322c', paper: '#f3ede6', muted: '#b0a499', dim: '#7c7066' },
    nordica: { bg: '#0c0f13', bg2: '#13181f', bg3: '#1b222c', line: '#212b36', line2: '#2f3c4a', paper: '#eef2f6', muted: '#98a6b5', dim: '#667586' },
  };

  function applyTheme(theme) {
    const key = THEMES[theme] ? theme : 'obsidian';
    const def = THEMES[key];
    localStorage.setItem('tools_theme', key);
    const root = document.documentElement;
    if (key === 'obsidian') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', key);
    Object.entries(def).forEach(([k, v]) => root.style.setProperty(`--${k}`, v));
    return key;
  }

  function applyStoredTheme() {
    return applyTheme(localStorage.getItem('tools_theme') || 'obsidian');
  }

  function applyAccentColor(accent) {
    const key = ACCENTS[accent] ? accent : 'amber';
    const def = ACCENTS[key];
    localStorage.setItem('tools_accent', key);
    const root = document.documentElement;
    if (key === 'amber') root.removeAttribute('data-accent');
    else root.setAttribute('data-accent', key);
    root.style.setProperty('--accent', def.hex);
    root.style.setProperty('--acc-rgb', def.rgb);
    root.style.setProperty('--ink', def.ink);
    return key;
  }

  function applyStoredAccent() {
    return applyAccentColor(localStorage.getItem('tools_accent') || 'amber');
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

    function getThemeKey() {
      return document.documentElement.getAttribute('data-theme') || 'obsidian';
    }

    function drawObsidian(rgb) {
      const startX = w > 1000 ? w * 0.28 : -40;
      const spanX = w - startX + 100;
      const baseY = h * 0.52;
      const rows = 32;
      const cols = 72;

      const glow = ctx.createRadialGradient(
        w * 0.72 + mx * 0.9,
        h * 0.48 + my * 0.9,
        14,
        w * 0.72,
        h * 0.48,
        Math.min(w, h) * 0.62
      );
      glow.addColorStop(0, `rgba(${rgb}, 0.24)`);
      glow.addColorStop(0.48, `rgba(${rgb}, 0.07)`);
      glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);

      for (let r = 0; r < rows; r++) {
        const rn = r / (rows - 1);
        const depth = (rn - 0.5) * 2;
        const yOffset = depth * Math.min(h * 0.42, 300);
        const isHeroLine = r === 9 || r === 14 || r === 15 || r === 22;

        ctx.beginPath();
        for (let c = 0; c <= cols; c++) {
          const cn = c / cols;
          const x = startX + cn * spanX + depth * 52 + mx * (0.3 + rn * 0.8);
          const wave1 = Math.sin(cn * 5.0 + t + rn * 2.4) * 44;
          const wave2 = Math.cos(cn * 2.9 - t * 0.75 + rn * 3.8) * 28;
          const ridge = Math.exp(-Math.pow((cn - 0.56) * 2.8, 2)) * Math.sin(rn * Math.PI) * -78;
          const y = baseY + yOffset + (wave1 + wave2 + ridge) * (0.45 + Math.sin(rn * Math.PI) * 0.85) + my * (0.2 + rn * 0.7);
          if (c === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }

        const edgeFade = Math.sin(rn * Math.PI);
        if (isHeroLine) {
          ctx.strokeStyle = `rgba(${rgb}, ${(0.42 + edgeFade * 0.46).toFixed(3)})`;
          ctx.lineWidth = 1.65;
        } else {
          ctx.strokeStyle = `rgba(237, 237, 238, ${(0.07 + edgeFade * 0.16).toFixed(3)})`;
          ctx.lineWidth = 1;
        }
        ctx.stroke();
      }
    }

    function drawSequoia(rgb) {
      const layers = 14;
      const startX = w > 1000 ? w * 0.18 : -40;
      const spanX = w - startX + 80;

      const sun = ctx.createRadialGradient(
        w * 0.78 + mx * 0.7,
        h * 0.24 + my * 0.7,
        16,
        w * 0.78,
        h * 0.24,
        Math.max(w, h) * 0.65
      );
      sun.addColorStop(0, `rgba(${rgb}, 0.28)`);
      sun.addColorStop(0.4, `rgba(${rgb}, 0.08)`);
      sun.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = sun;
      ctx.fillRect(0, 0, w, h);

      for (let i = 0; i < layers; i++) {
        const ln = i / (layers - 1);
        const baseY = h * (0.22 + ln * 0.72) + my * (0.2 + ln * 0.75);
        const amp = 46 + (1 - ln) * 44;
        const speed = t * (0.55 + ln * 0.35);

        ctx.beginPath();
        ctx.moveTo(startX, h + 40);
        for (let c = 0; c <= 64; c++) {
          const cn = c / 64;
          const x = startX + cn * spanX + mx * (0.15 + ln * 0.65);
          const slope = (1 - cn) * 90 * (0.6 - ln * 0.3);
          const dune =
            Math.sin(cn * 3.8 + speed + i * 0.9) * amp * 0.55 +
            Math.sin(cn * 7.2 - speed * 0.6 + i * 1.7) * amp * 0.22 +
            Math.exp(-Math.pow((cn - (0.62 - ln * 0.14)) * 2.6, 2)) * (-72 - ln * 24);
          const y = baseY + slope + dune;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w + 80, h + 40);
        ctx.closePath();

        const fillAlpha = 0.045 + ln * 0.055;
        ctx.fillStyle = `rgba(24, 21, 19, ${fillAlpha.toFixed(3)})`;
        ctx.fill();

        const isCrest = i === 3 || i === 7 || i === 11;
        ctx.strokeStyle = isCrest
          ? `rgba(${rgb}, ${(0.38 + ln * 0.42).toFixed(3)})`
          : `rgba(243, 237, 230, ${(0.06 + (1 - Math.abs(ln - 0.5)) * 0.14).toFixed(3)})`;
        ctx.lineWidth = isCrest ? 1.6 : 0.95;
        ctx.stroke();
      }
    }

    function drawNordica(rgb) {
      const cx = (w > 1000 ? w * 0.68 : w * 0.52) + mx * 0.9;
      const cy = h * 0.52 + my * 0.7;
      const rx = Math.min(w * 0.42, 460);
      const ry = Math.min(h * 0.44, 340);

      const aurora = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(rx, ry) * 1.35);
      aurora.addColorStop(0, `rgba(${rgb}, 0.26)`);
      aurora.addColorStop(0.5, `rgba(${rgb}, 0.06)`);
      aurora.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = aurora;
      ctx.fillRect(0, 0, w, h);

      const ribbons = 22;
      const steps = 160;
      for (let r = 0; r < ribbons; r++) {
        const rn = r / (ribbons - 1);
        const phase = rn * 0.85;
        const scale = 0.42 + rn * 0.68;
        const isAccent = r === 5 || r === 12 || r === 18;

        ctx.beginPath();
        for (let s = 0; s <= steps; s++) {
          const u = (s / steps) * Math.PI * 2;
          const x =
            cx +
            Math.sin(u * 2 + t * 0.9 + phase) * rx * scale * 0.78 +
            Math.cos(u * 3 - t * 0.55 + phase * 1.4) * rx * 0.28;
          const y =
            cy +
            Math.cos(u + t * 0.7 + phase * 1.2) * ry * scale * 0.82 +
            Math.sin(u * 2 - t * 0.65 + phase) * ry * 0.24;
          if (s === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();

        const fade = Math.sin(rn * Math.PI);
        if (isAccent) {
          ctx.strokeStyle = `rgba(${rgb}, ${(0.34 + fade * 0.48).toFixed(3)})`;
          ctx.lineWidth = 1.65;
        } else {
          ctx.strokeStyle = `rgba(238, 242, 246, ${(0.05 + fade * 0.14).toFixed(3)})`;
          ctx.lineWidth = 0.95;
        }
        ctx.stroke();
      }
    }

    function frame() {
      t += 0.006;
      mx += (tx - mx) * 0.04;
      my += (ty - my) * 0.04;
      ctx.clearRect(0, 0, w, h);

      const rgb = getAccentRgb();
      const theme = getThemeKey();
      if (theme === 'sequoia') drawSequoia(rgb);
      else if (theme === 'nordica') drawNordica(rgb);
      else drawObsidian(rgb);

      raf = requestAnimationFrame(frame);
    }

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
    };
  }

  function mountAccountSwitcher({ pillEl, getSession, getRawVaultKey, getBasePath, onSwitch, onLogout }) {
    if (!pillEl || pillEl.dataset.switcherMounted === '1') return { refresh: () => {} };
    pillEl.dataset.switcherMounted = '1';

    const wrap = document.createElement('div');
    wrap.className = 'acct-wrap';
    pillEl.parentNode.insertBefore(wrap, pillEl);
    wrap.appendChild(pillEl);

    pillEl.classList.add('acct-trigger');
    pillEl.setAttribute('role', 'button');
    pillEl.setAttribute('tabindex', '0');
    pillEl.setAttribute('aria-haspopup', 'menu');
    pillEl.setAttribute('aria-expanded', 'false');

    const chev = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    chev.setAttribute('viewBox', '0 0 24 24');
    chev.setAttribute('width', '14');
    chev.setAttribute('height', '14');
    chev.setAttribute('fill', 'none');
    chev.setAttribute('stroke', 'currentColor');
    chev.setAttribute('stroke-width', '2');
    chev.setAttribute('stroke-linecap', 'round');
    chev.setAttribute('stroke-linejoin', 'round');
    chev.classList.add('acct-chev');
    chev.innerHTML = '<polyline points="6 9 12 15 18 9"/>';
    pillEl.appendChild(chev);

    const menu = document.createElement('div');
    menu.className = 'acct-menu';
    menu.setAttribute('role', 'menu');
    menu.hidden = true;
    wrap.appendChild(menu);

    let modal = document.getElementById('acctSwitchModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.className = 'modal';
      modal.id = 'acctSwitchModal';
      modal.setAttribute('aria-hidden', 'true');
      modal.innerHTML = `
        <div class="modal-box" role="dialog" aria-modal="true" style="width:min(430px,100%);">
          <div class="modal-h">
            <div>
              <h3>Account wechseln</h3>
              <small>Mit einem anderen Zugang anmelden</small>
            </div>
            <button class="x" type="button" data-acct-close aria-label="Schließen">✕</button>
          </div>
          <form class="modal-body" id="acctSwitchForm" autocomplete="off">
            <div class="field">
              <label for="acctSwitchUser">Benutzername</label>
              <input id="acctSwitchUser" type="text" placeholder="Benutzername" required autocomplete="username">
            </div>
            <div class="field">
              <label for="acctSwitchPass">Passwort</label>
              <input id="acctSwitchPass" type="password" placeholder="••••••••••••" required autocomplete="current-password">
            </div>
            <label class="check-row" style="margin:2px 0 12px;">
              <input id="acctSwitchRemember" type="checkbox" checked>
              <span>Im Account-Switcher speichern</span>
            </label>
            <div class="form-err" id="acctSwitchErr" hidden></div>
            <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px;">
              <button type="button" class="btn sm" data-acct-close>Abbrechen</button>
              <button type="submit" class="btn sm solid" id="acctSwitchSubmit">Wechseln</button>
            </div>
          </form>
        </div>
      `;
      document.body.appendChild(modal);
    }

    function setModalOpen(open) {
      modal.classList.toggle('open', open);
      modal.setAttribute('aria-hidden', open ? 'false' : 'true');
      document.body.classList.toggle('modal-open', open);
      if (open) {
        const err = modal.querySelector('#acctSwitchErr');
        if (err) err.hidden = true;
        const u = modal.querySelector('#acctSwitchUser');
        const p = modal.querySelector('#acctSwitchPass');
        if (u) u.value = '';
        if (p) p.value = '';
        setTimeout(() => u?.focus(), 40);
      }
    }

    function closeMenu() {
      menu.hidden = true;
      wrap.classList.remove('open');
      pillEl.setAttribute('aria-expanded', 'false');
    }

    function renderMenu() {
      const cur = getSession();
      if (!cur) {
        closeMenu();
        return;
      }
      const curKey = cur.username.toLowerCase();
      const saved = listSavedAccounts();
      const others = saved.filter((s) => s.session.username.toLowerCase() !== curKey);
      const hasUserSaved = saved.some((s) => s.session.role !== 'admin');

      const curInit = escHtml((cur.username || '?').slice(0, 1).toUpperCase());
      const curRole = cur.role === 'admin' ? '<span class="yours acc">Admin</span>' : '<span class="yours">User</span>';

      const othersHtml = others
        .map((entry) => {
          const u = entry.session;
          const init = escHtml((u.username || '?').slice(0, 1).toUpperCase());
          const badge = u.role === 'admin' ? '<span class="yours acc">Admin</span>' : '<span class="yours">User</span>';
          return `
            <div class="acct-row">
              <button type="button" class="acct-item" data-acct-switch="${escHtml(u.username)}">
                <span class="acct-avatar">${init}</span>
                <span class="acct-name">${escHtml(u.username)}</span>
                ${badge}
              </button>
              <button type="button" class="acct-rm" data-acct-rm="${escHtml(u.username)}" title="Aus Switcher entfernen" aria-label="Entfernen">✕</button>
            </div>
          `;
        })
        .join('');

      const quickUserHtml =
        cur.role === 'admin' && !hasUserSaved
          ? `
            <button type="button" class="acct-act" data-acct-preview-user>
              <span>Als User ansehen</span>
              <span class="yours">Vorschau</span>
            </button>
          `
          : '';

      menu.innerHTML = `
        <div class="acct-head">
          <span class="acct-avatar on">${curInit}</span>
          <div class="acct-head-info">
            <b>${escHtml(cur.username)}</b>
            <span>Aktiv</span>
          </div>
          ${curRole}
        </div>
        ${othersHtml ? `<div class="acct-sep"></div><div class="acct-list">${othersHtml}</div>` : ''}
        <div class="acct-sep"></div>
        ${quickUserHtml}
        <button type="button" class="acct-act" data-acct-add>
          <span>+ Account wechseln / hinzufügen</span>
        </button>
        <button type="button" class="acct-act danger" data-acct-logout>
          <span>Abmelden</span>
        </button>
      `;
    }

    function openMenu() {
      if (!getSession()) return;
      renderMenu();
      menu.hidden = false;
      wrap.classList.add('open');
      pillEl.setAttribute('aria-expanded', 'true');
    }

    pillEl.addEventListener('click', (e) => {
      e.stopPropagation();
      if (wrap.classList.contains('open')) closeMenu();
      else openMenu();
    });

    pillEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (wrap.classList.contains('open')) closeMenu();
        else openMenu();
      } else if (e.key === 'Escape') {
        closeMenu();
      }
    });

    menu.addEventListener('click', async (e) => {
      const rmBtn = e.target.closest('button[data-acct-rm]');
      if (rmBtn) {
        e.stopPropagation();
        removeSavedAccount(rmBtn.dataset.acctRm);
        renderMenu();
        return;
      }

      const swBtn = e.target.closest('button[data-acct-switch]');
      if (swBtn) {
        const target = listSavedAccounts().find(
          (x) => x.session.username.toLowerCase() === swBtn.dataset.acctSwitch.toLowerCase()
        );
        closeMenu();
        if (target) await onSwitch(target, true);
        return;
      }

      if (e.target.closest('button[data-acct-preview-user]')) {
        const cur = getSession();
        const vk = getRawVaultKey ? getRawVaultKey() : null;
        if (cur && cur.role === 'admin' && vk) {
          closeMenu();
          const previewEntry = {
            session: { username: 'User', role: 'user', displayName: 'User' },
            rawVaultKey: vk,
            ghToken: '',
          };
          await onSwitch(previewEntry, false);
        }
        return;
      }

      if (e.target.closest('button[data-acct-add]')) {
        closeMenu();
        setModalOpen(true);
        return;
      }

      if (e.target.closest('button[data-acct-logout]')) {
        closeMenu();
        clearAllSavedAccounts();
        onLogout();
      }
    });

    modal.addEventListener('click', (e) => {
      if (e.target === modal || e.target.closest('[data-acct-close]')) {
        setModalOpen(false);
      }
    });

    modal.querySelector('#acctSwitchForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = modal.querySelector('#acctSwitchErr');
      const submitBtn = modal.querySelector('#acctSwitchSubmit');
      const uname = modal.querySelector('#acctSwitchUser').value.trim();
      const pass = modal.querySelector('#acctSwitchPass').value;
      const remember = modal.querySelector('#acctSwitchRemember').checked;
      errEl.hidden = true;
      submitBtn.disabled = true;
      submitBtn.textContent = '…';

      try {
        const basePath = getBasePath ? getBasePath() : '';
        const entry = await authenticate(basePath, uname, pass);
        setModalOpen(false);
        await onSwitch(entry, remember);
      } catch (err) {
        errEl.textContent = err.message || 'Wechsel fehlgeschlagen.';
        errEl.hidden = false;
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Wechseln';
      }
    });

    document.addEventListener('click', (e) => {
      if (!wrap.contains(e.target)) closeMenu();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeMenu();
        if (modal.classList.contains('open')) setModalOpen(false);
      }
    });

    return {
      refresh() {
        wrap.hidden = pillEl.hidden;
        if (!getSession()) closeMenu();
      },
    };
  }

  return {
    STORE_KV,
    STORE_VERSIONS,
    STORE_BLOBS,
    DEFAULT_SITE_CONFIG,
    CAT_LABELS,
    bytesToB64,
    b64ToBytes,
    bytesToB64Url,
    b64UrlToBytes,
    generateOneTimePassword,
    getLocalAccounts,
    saveLocalAccount,
    createInviteToken,
    parseInviteToken,
    redeemInviteToken,
    createSyncCode,
    parseSyncCode,
    escHtml,
    stripMarkdown,
    renderMarkdown,
    enhanceSelect,
    enhanceAllSelects,
    syncAllSelects,
    attachRichToolbar,
    formatBytes,
    formatDate,
    formatVersion,
    bumpVersion,
    bumpPatchVersion,
    getScriptByteSize,
    listSavedAccounts,
    upsertSavedAccount,
    removeSavedAccount,
    clearAllSavedAccounts,
    saveSessionCookie,
    readSessionCookie,
    clearSessionCookie,
    mountAccountSwitcher,
    unwrapVaultKey,
    wrapVaultKey,
    encryptSecretWithPassword,
    decryptSecretWithPassword,
    decryptVaultDoc,
    encryptVaultDoc,
    sealVaultBytes,
    sealAuthBytes,
    openAuthDoc,
    loadAuthWire,
    authenticate,
    encryptBinaryBlob,
    decryptBinaryBlob,
    idbGet,
    idbPut,
    idbGetAll,
    loadAuthDocument,
    loadEncryptedVaultDocument,
    downloadScript,
    triggerJsonDownload,
    applyTheme,
    applyStoredTheme,
    applyAccentColor,
    applyStoredAccent,
    startAmbientCanvas,
  };
})();
