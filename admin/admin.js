(() => {
  'use strict';

  const C = window.ToolsCore;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const state = {
    authDoc: null,
    session: null,
    rawVaultKey: null,
    preconfiguredGhToken: '',
    vault: null,
    localDirty: false,
    pendingFile: null,
    pendingDescFormat: 'txt',
    pendingBehaviorFormat: 'txt',
    editingReleaseIndex: 'latest',
    pendingShots: [],
    previewScriptId: null,
    adminSearch: '',
    auditLog: [],
    lbImages: [],
    lbIndex: 0,
    isPushing: false,
  };

  function applyTheme(theme) {
    const key = C.applyTheme(theme);
    $$('#themeChoice button').forEach((b) => b.classList.toggle('on', b.dataset.theme === key));
  }

  function applyAccent(accent) {
    const key = C.applyAccentColor(accent);
    $$('#accentChoice button').forEach((b) => b.classList.toggle('on', b.dataset.accent === key));
  }

  function setPreviewOpen(open) {
    const modal = $('#previewModal');
    modal.classList.toggle('open', open);
    modal.setAttribute('aria-hidden', open ? 'false' : 'true');
    document.body.classList.toggle('modal-open', open);
  }

  function openLightbox(images, index = 0) {
    if (!images || !images.length) return;
    state.lbImages = images;
    state.lbIndex = Math.max(0, Math.min(index, images.length - 1));
    updateLightbox();
    const lb = $('#lightbox');
    lb.hidden = false;
    lb.classList.remove('zoom');
    requestAnimationFrame(() => lb.classList.add('open'));
    lb.setAttribute('aria-hidden', 'false');
  }

  function closeLightbox() {
    const lb = $('#lightbox');
    lb.classList.remove('open', 'zoom');
    lb.setAttribute('aria-hidden', 'true');
    lb.hidden = true;
  }

  function updateLightbox() {
    const item = state.lbImages[state.lbIndex];
    if (!item) return;
    const img = $('#lbImg');
    img.src = item.dataUrl;
    img.alt = item.name || 'Screenshot';
    const caption = item.name ? ` · ${item.name}` : '';
    $('#lbCounter').textContent = `${state.lbIndex + 1} / ${state.lbImages.length}${caption}`;
    $('#lbPrev').hidden = state.lbImages.length <= 1;
    $('#lbNext').hidden = state.lbImages.length <= 1;
  }

  const TAB_TITLES = {
    editor: 'Upload',
    scripts: 'Skripte',
    display: 'Website-Editor',
    users: 'Accounts',
    publish: 'Actions',
  };

  function switchTab(tab) {
    const valid = new Set(['editor', 'scripts', 'display', 'users', 'publish']);
    const target = valid.has(tab) ? tab : 'editor';
    $$('.side-nav button[data-atab]').forEach((b) => b.classList.toggle('on', b.dataset.atab === target));
    $$('.admin-pane[data-apane]').forEach((p) => p.classList.toggle('on', p.dataset.apane === target));
    document.body.classList.remove('side-open');
    document.title = `Labtoso Tools — ${TAB_TITLES[target]}`;
    const url = new URL(location.href);
    url.searchParams.set('tab', target);
    if (target !== 'editor') url.searchParams.delete('edit');
    history.replaceState(null, '', url);
  }

  async function logAudit(action) {
    state.auditLog.unshift({ action, time: new Date().toISOString() });
    state.auditLog = state.auditLog.slice(0, 30);
    await C.idbPut(C.STORE_KV, state.auditLog, 'audit_log');
    renderAuditLog();
  }

  function renderAuditLog() {
    const ul = $('#auditLogList');
    if (!ul) return;
    if (!state.auditLog.length) {
      ul.innerHTML = `<li><span>Keine Einträge</span><span>—</span></li>`;
      return;
    }
    ul.innerHTML = state.auditLog
      .map((a) => `<li><span>${C.escHtml(a.action)}</span><span>${C.formatDate(a.time)}</span></li>`)
      .join('');
  }

  function updateSyncBanner() {
    const banner = $('.admin-banner');
    const txt = $('#syncStatusText');
    const ver = state.vault?.vaultVersion || '1.1.0';
    if (banner) banner.style.borderColor = state.localDirty ? 'rgba(var(--acc-rgb), .55)' : 'var(--line)';
    if (txt) {
      txt.textContent = state.localDirty
        ? `v${ver} · Lokale Änderungen noch nicht gepusht`
        : `v${ver} · Synchronisiert`;
      txt.style.color = state.localDirty ? 'var(--accent)' : 'var(--muted)';
    }
    $('#sideScriptCount').textContent = String(state.vault?.scripts?.length || 0);
    $('#sideUserCount').textContent = String(state.authDoc?.users?.length || 0);
  }

  function applyDisplayFields() {
    return;
  }

  function renderShotPreviews() {
    const wrap = $('#shotPreviewList');
    if (!state.pendingShots.length) {
      wrap.innerHTML = '';
      return;
    }
    wrap.innerHTML = state.pendingShots
      .map(
        (img, i) => `
          <div class="shot-thumb-edit">
            <img src="${img.dataUrl}" alt="${C.escHtml(img.name)}" data-open-shot="${i}" style="cursor:zoom-in;">
            <button type="button" data-rm-shot="${i}" aria-label="Entfernen">✕</button>
          </div>
        `
      )
      .join('');
  }

  function updateEditorStats() {
    const text = $('#fContent').value || '';
    const lines = text ? text.split('\n').length : 0;
    const bytes = new TextEncoder().encode(text).length;
    $('#ceStats').textContent = `${lines} Zeilen · ${C.formatBytes(bytes)}`;
  }

  function renderVersionPresets() {
    const mode = $('#fVersionMode').value;
    const wrap = $('#verPresets');
    const bumpBtn = $('#bumpVersionBtn');
    const cur = $('#fVersion').value.trim();

    if (mode === 'vnum') {
      bumpBtn.textContent = '+1';
      bumpBtn.hidden = false;
      const presets = ['V1', 'V2', 'V3', 'V4', 'V5'];
      wrap.innerHTML = presets
        .map((p) => `<button type="button" class="${cur.toUpperCase() === p ? 'on' : ''}" data-ver="${p}">${p}</button>`)
        .join('');
    } else if (mode === 'semver') {
      bumpBtn.textContent = '+0.0.1';
      bumpBtn.hidden = false;
      const presets = ['1.0.0', '1.1.0', '1.2.0', '2.0.0'];
      wrap.innerHTML = presets
        .map((p) => `<button type="button" class="${cur === p ? 'on' : ''}" data-ver="${p}">${p}</button>`)
        .join('');
    } else {
      bumpBtn.hidden = true;
      wrap.innerHTML = '';
    }
  }

  function detectVersionMode(ver) {
    const v = String(ver || '').trim();
    if (/^[vV]\d+$/.test(v)) return 'vnum';
    if (/^\d+\.\d+(\.\d+)?$/.test(v)) return 'semver';
    return 'custom';
  }

  function populateParentProjectOptions(selectedId = '') {
    const sel = $('#fParentProject');
    if (!sel) return;
    const scripts = state.vault?.scripts || [];
    sel.innerHTML = `<option value="">Neues Projekt erstellen</option>` + scripts
      .map((s) => `<option value="${C.escHtml(s.id)}">${C.escHtml(s.title)} (Aktuell: ${C.escHtml(C.formatVersion(s.version || '1.0.0'))})</option>`)
      .join('');
    sel.value = scripts.some((s) => s.id === selectedId) ? selectedId : '';
  }

  function populateRefScriptOptions(excludeId = '') {
    const sel = $('#fRefScript');
    if (!sel) return;
    const prev = sel.value;
    const scripts = (state.vault?.scripts || []).filter((s) => s.id !== excludeId);
    sel.innerHTML = `<option value="">Keine Verknüpfung</option>` + scripts
      .map((s) => `<option value="${C.escHtml(s.id)}">${C.escHtml(s.title)} (${C.escHtml(C.formatVersion(s.version || '1.0.0'))})</option>`)
      .join('');
    if (scripts.some((s) => s.id === prev)) sel.value = prev;
  }

  function updateLivePreview() {
    const el = $('#livePreview');
    const isBinary = Boolean(state.pendingFile?.isBinary);
    const content = $('#fContent').value || '';
    const title = $('#fTitle').value.trim() || 'Titel';
    const badge = $('#fBadge').value.trim();
    const lang = $('#fLang').value;
    const catVal = $('#fCategory').value;
    const cat = catVal && catVal !== 'none' ? (C.CAT_LABELS[catVal] || catVal) : '';
    const ver = $('#fVersion').value.trim() || 'V1';
    const filename = $('#fFilename').value.trim() || 'datei.txt';
    const platform = $('#fPlatform').value.trim() || 'Windows';
    const desc = $('#fDesc').value.trim() || 'Beschreibung erscheint hier.';
    const behavior = $('#fBehavior').value.trim();
    const stop = $('#fStop').value.trim();
    const allowCode = $('#fAllowCode').checked;
    const size = C.formatBytes(isBinary ? state.pendingFile.size : new TextEncoder().encode(content).length);

    const shotsHtml = state.pendingShots.length
      ? `<div class="shot-strip">${state.pendingShots
          .map((img, i) => `<button type="button" class="shot-thumb" data-open-shot="${i}"><img src="${img.dataUrl}" alt=""></button>`)
          .join('')}</div>`
      : '';

    const behHtml = behavior
      ? `<div class="detail-section" style="margin:12px 0 8px;padding-top:12px;"><h4>Verhalten</h4><div class="md-body" style="font-size:14.5px;margin:0;">${C.renderMarkdown(behavior)}</div></div>`
      : '';

    el.innerHTML = `
      <div class="dl">
        <div class="n">
          <div class="n-top"><span>${C.escHtml(title)}</span></div>
          <div class="n-top">
            ${cat ? `<span class="yours acc">${C.escHtml(cat)}</span>` : ''}
            <span class="yours">${C.escHtml(C.formatVersion(ver))}</span>
            ${lang ? `<span class="yours">${C.escHtml(lang)}</span>` : ''}
            ${badge ? `<span class="yours">${C.escHtml(badge)}</span>` : ''}
            ${$('#fVisibility').value === 'admin' ? '<span class="yours hidden-badge">Nur Admin</span>' : ''}
          </div>
        </div>
        <div class="d">
          <div class="md-body" style="font-size:15px;margin:0 0 8px;">${C.renderMarkdown(desc)}</div>
          ${behHtml}
          <small>
            ${C.escHtml(filename)} · ${size} · ${C.escHtml(platform)}
            ${stop ? `<br><span class="stop-note">Hinweis: ${C.escHtml(stop)}</span>` : ''}
          </small>
          ${shotsHtml}
        </div>
        <div class="dl-actions">
          ${allowCode && !isBinary ? '<button type="button" class="go sec-btn" disabled>Code</button>' : ''}
          <button type="button" class="go primary-dl" disabled>Download</button>
        </div>
      </div>
    `;
  }

  function renderAdminScripts() {
    const listEl = $('#adminScriptList');
    const q = state.adminSearch.trim().toLowerCase();
    const all = state.vault?.scripts || [];
    const items = q
      ? all.filter((s) => `${s.title} ${s.filename} ${s.description}`.toLowerCase().includes(q))
      : all;

    if (!items.length) {
      listEl.innerHTML = `<div class="empty-state">Keine Skripte vorhanden.</div>`;
      return;
    }

    listEl.innerHTML = items
      .map((s) => {
        const cat = s.category && s.category !== 'none' ? (C.CAT_LABELS[s.category] || s.category) : '';
        const size = C.formatBytes(C.getScriptByteSize(s));
        const shotCount = Array.isArray(s.screenshots) ? s.screenshots.length : 0;
        return `
          <div class="admin-script-row">
            <div>
              <div class="asr-title">
                <span>${C.escHtml(s.title)}</span>
                ${cat ? `<span class="yours acc">${C.escHtml(cat)}</span>` : ''}
                <span class="yours">${C.escHtml(C.formatVersion(s.version || '1.0.0'))}</span>
                ${s.language ? `<span class="yours">${C.escHtml(s.language)}</span>` : ''}
                ${s.visibility === 'admin' ? '<span class="yours hidden-badge">Nur Admin</span>' : ''}
                ${s.allowCodeView ? '<span class="yours">Code sichtbar</span>' : ''}
              </div>
              <div class="asr-desc">${C.escHtml(C.stripMarkdown(s.description || '').slice(0, 180))}</div>
              <div class="asr-meta">${C.escHtml(s.filename)} · ${size} · ${shotCount} Bilder · ${C.formatDate(s.updatedAt)}</div>
            </div>
            <div class="asr-btns">
              <button type="button" data-act="up" data-id="${C.escHtml(s.id)}" title="Hoch">↑</button>
              <button type="button" data-act="down" data-id="${C.escHtml(s.id)}" title="Runter">↓</button>
              <button type="button" class="${s.pinned ? 'pinned-on' : ''}" data-act="pin" data-id="${C.escHtml(s.id)}" title="Anpinnen">★</button>
              <button type="button" data-act="toggle-vis" data-id="${C.escHtml(s.id)}">${s.visibility === 'admin' ? 'Freigeben' : 'Verstecken'}</button>
              ${!s.isBinary ? `<button type="button" data-act="toggle-code" data-id="${C.escHtml(s.id)}">${s.allowCodeView ? 'Code aus' : 'Code an'}</button>` : ''}
              ${!s.isBinary ? `<button type="button" data-act="preview" data-id="${C.escHtml(s.id)}">Code</button>` : ''}
              <button type="button" class="pinned-on" data-act="update" data-id="${C.escHtml(s.id)}">Update</button>
              <button type="button" data-act="edit" data-id="${C.escHtml(s.id)}">Bearbeiten</button>
              <button type="button" data-act="download" data-id="${C.escHtml(s.id)}">Download</button>
              <button type="button" class="del-btn" data-act="delete" data-id="${C.escHtml(s.id)}">Löschen</button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderUsersTable() {
    const tbody = $('#userTableBody');
    const select = $('#pwTargetUser');
    if (!state.authDoc) return;

    tbody.innerHTML = state.authDoc.users
      .map((u) => {
        const isSelf = u.username.toLowerCase() === state.session?.username?.toLowerCase();
        const badge = u.role === 'admin' ? '<span class="yours acc">Admin</span>' : '<span class="yours">User</span>';
        const otpBadge = u.mustChangePassword ? ' <span class="yours hidden-badge">Einmal-PW</span>' : '';
        const act = isSelf
          ? '<span style="color:var(--dim);font:13px var(--sans);">Aktiv</span>'
          : `<button type="button" class="btn sm danger" data-del-user="${C.escHtml(u.username)}">Entfernen</button>`;
        return `<tr><td><b>${C.escHtml(u.username)}</b>${otpBadge}</td><td>${badge}</td><td>${act}</td></tr>`;
      })
      .join('');

    select.innerHTML = state.authDoc.users
      .map((u) => `<option value="${C.escHtml(u.username)}">${C.escHtml(u.username)} (${u.role})</option>`)
      .join('');
    C.syncAllSelects();
  }

  async function renderVersionHistory() {
    const ul = $('#versionList');
    const all = await C.idbGetAll(C.STORE_VERSIONS);
    all.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    const top = all.slice(0, 12);

    if (!top.length) {
      ul.innerHTML = `<li><span style="color:var(--dim);">Noch keine Snapshots.</span></li>`;
      return;
    }

    ul.innerHTML = top
      .map(
        (v) => `
          <li>
            <div>
              <b>v${C.escHtml(v.version)}</b> · ${C.escHtml(v.reason)}
              <small>${C.formatDate(v.createdAt)} · ${v.scriptCount} Skripte</small>
            </div>
            <button type="button" class="btn sm" data-restore="${C.escHtml(v.id)}">Restore</button>
          </li>
        `
      )
      .join('');
  }

  async function persistVault(reason) {
    state.vault.updatedAt = new Date().toISOString();
    state.vault.vaultVersion = C.bumpPatchVersion(state.vault.vaultVersion || '1.1.0');
    const encDoc = await C.encryptVaultDoc(state.rawVaultKey, state.vault);
    await C.idbPut(C.STORE_KV, encDoc, 'vault_override_enc');
    await C.idbPut(C.STORE_KV, true, 'local_dirty');
    state.localDirty = true;

    await C.idbPut(C.STORE_VERSIONS, {
      id: `v-${Date.now()}`,
      version: state.vault.vaultVersion,
      reason,
      createdAt: state.vault.updatedAt,
      scriptCount: state.vault.scripts.length,
      encDoc,
    });

    await logAudit(reason);
    updateSyncBanner();
    renderAdminScripts();
    await renderVersionHistory();
  }

  function populateEditVersionSelect(script) {
    const wrap = $('#editVersionWrap');
    const sel = $('#fEditVersionSelect');
    if (!script) {
      wrap.hidden = true;
      return;
    }
    const rels = Array.isArray(script.releases) ? script.releases : [];
    const opts = [
      `<option value="latest">Aktuelle Version (${C.escHtml(C.formatVersion(script.version || '1.0.0'))} · Latest)</option>`,
      ...rels.map(
        (r, i) =>
          `<option value="${i}">Archiviert: ${C.escHtml(C.formatVersion(r.version || '1.0.0'))} (${C.escHtml(r.filename || '')})</option>`
      ),
    ];
    sel.innerHTML = opts.join('');
    sel.value = 'latest';
    wrap.hidden = false;
    C.syncAllSelects();
  }

  function applyVersionTargetToForm(script, targetVal) {
    const isLatest = targetVal === 'latest';
    state.editingReleaseIndex = isLatest ? 'latest' : Number(targetVal);
    const src = isLatest ? script : script.releases?.[Number(targetVal)];
    if (!src) return;

    const ver = src.version || '1.0.0';
    $('#fVersionMode').value = detectVersionMode(ver);
    $('#fVersion').value = ver;
    $('#fFilename').value = src.filename || '';
    $('#fUpdateType').value = isLatest ? (script.updates?.[0]?.type || 'Release') : (src.updateType || 'Release');
    $('#fUpdateNotes').value = isLatest ? (script.updates?.[0]?.notes || '') : (src.notes || '');
    $('#updateModeBadge').textContent = isLatest ? 'Bearbeite Latest' : `Bearbeite Archiv (${C.formatVersion(ver)})`;

    if (src.isBinary) {
      $('#codeFieldWrap').hidden = true;
      $('#fContent').value = '';
      state.pendingFile = {
        isBinary: true,
        mimeType: src.mimeType,
        blobId: src.blobId || '',
        base64: src.contentBase64 || '',
        size: C.getScriptByteSize(src),
      };
      $('#dropTitle').textContent = `Geladen: ${src.filename}`;
      $('#dropMeta').textContent = `${C.formatBytes(C.getScriptByteSize(src))} · Verschlüsselt${src.blobId ? ` (${src.blobId.slice(0, 10)}.lbt)` : ''} · Neue Datei ablegen zum Ersetzen`;
    } else {
      $('#codeFieldWrap').hidden = false;
      $('#fContent').value = src.content || '';
      state.pendingFile = null;
      $('#dropTitle').textContent = 'Optional: Datei ablegen zum Ersetzen';
      $('#dropMeta').textContent = `${src.filename} (${C.formatBytes(C.getScriptByteSize(src))})`;
    }

    renderVersionPresets();
    updateEditorStats();
    updateLivePreview();
    C.syncAllSelects();
  }

  function resetUploadForm() {
    $('#editScriptId').value = '';
    $('#isUpdateFlag').value = '0';
    state.editingReleaseIndex = 'latest';
    $('#parentProjectWrap').hidden = false;
    $('#editVersionWrap').hidden = true;
    $('#uploadFormHeading').textContent = 'Skript hochladen';
    $('#saveScriptBtn').textContent = 'Lokal speichern';
    $('#cancelEditBtn').hidden = true;
    $('#uploadForm').reset();
    $('#fVersionMode').value = 'vnum';
    $('#fVersion').value = 'V1';
    $('#fPlatform').value = 'Windows';
    $('#fAllowCode').checked = false;
    $('#fUpdateType').value = 'Release';
    $('#fUpdateNotes').value = '';
    $('#updateModeBadge').textContent = '';
    $('#codeFieldWrap').hidden = false;
    $('#dropTitle').textContent = 'Skript-Datei hier ablegen oder klicken';
    $('#dropMeta').textContent = '.bat, .vbs, .cpp, .cs, .kt, .ps1, .py, .exe, .apk, .zip, .md …';
    state.pendingFile = null;
    state.pendingDescFormat = 'txt';
    state.pendingBehaviorFormat = 'txt';
    state.pendingShots = [];
    $('#descFileInfo').hidden = true;
    $('#descFileInfo').textContent = '';
    $('#descFileInfo').dataset.source = '';
    $('#behaviorFileInfo').hidden = true;
    $('#behaviorFileInfo').textContent = '';
    $('#behaviorFileInfo').dataset.source = '';
    populateParentProjectOptions('');
    populateRefScriptOptions('');
    renderVersionPresets();
    renderShotPreviews();
    updateEditorStats();
    updateLivePreview();
    C.syncAllSelects();
  }

  function loadIntoEditor(script, isUpdateMode = false) {
    switchTab('editor');
    populateParentProjectOptions(isUpdateMode ? script.id : '');
    populateRefScriptOptions(script.id);
    $('#editScriptId').value = script.id;
    $('#isUpdateFlag').value = isUpdateMode ? '1' : '0';
    state.editingReleaseIndex = 'latest';
    $('#parentProjectWrap').hidden = !isUpdateMode;

    $('#uploadFormHeading').textContent = isUpdateMode ? `Update: ${script.title}` : `Bearbeiten: ${script.title}`;
    $('#saveScriptBtn').textContent = isUpdateMode ? 'Update speichern' : 'Änderungen speichern';
    $('#cancelEditBtn').hidden = false;
    $('#fTitle').value = script.title || '';
    $('#fBadge').value = script.badge || '';
    $('#fFilename').value = script.filename || '';
    $('#fCategory').value = script.category || 'other';

    const curVer = script.version || '1.0.0';
    const mode = detectVersionMode(curVer);
    $('#fVersionMode').value = mode;
    const nextVer = isUpdateMode ? C.bumpVersion(curVer, mode) : curVer;
    $('#fVersion').value = nextVer;

    $('#fLang').value = script.language || '';
    $('#fPlatform').value = script.platform || 'Windows';
    $('#fRefScript').value = script.referenceScriptId || '';
    $('#fRefUrl').value = script.referenceUrl || '';
    $('#fVisibility').value = script.visibility || 'public';
    $('#fPinned').checked = Boolean(script.pinned);
    $('#fAllowCode').checked = Boolean(script.allowCodeView);

    $('#fDesc').value = script.description || '';
    state.pendingDescFormat = script.descriptionFormat || 'txt';
    $('#descFileInfo').hidden = !script.descriptionSource;
    $('#descFileInfo').dataset.source = script.descriptionSource || '';
    $('#descFileInfo').textContent = script.descriptionSource
      ? `Geladen: ${script.descriptionSource} (${state.pendingDescFormat.toUpperCase()})`
      : '';

    $('#fBehavior').value = script.behavior || '';
    state.pendingBehaviorFormat = script.behaviorFormat || 'txt';
    $('#behaviorFileInfo').hidden = !script.behaviorSource;
    $('#behaviorFileInfo').dataset.source = script.behaviorSource || '';
    $('#behaviorFileInfo').textContent = script.behaviorSource
      ? `Geladen: ${script.behaviorSource} (${state.pendingBehaviorFormat.toUpperCase()})`
      : '';

    $('#fStop').value = script.stopCommand || '';
    $('#fUpdateType').value = isUpdateMode ? 'Feature' : (script.updates?.[0]?.type || 'Release');
    $('#fUpdateNotes').value = isUpdateMode ? '' : (script.updates?.[0]?.notes || '');
    $('#updateModeBadge').textContent = isUpdateMode
      ? `${C.formatVersion(curVer)} → ${C.formatVersion(nextVer)}`
      : `Bearbeite ${C.formatVersion(curVer)}`;
    $('#fReleaseMsg').value = `${isUpdateMode ? 'Update' : 'Edit'} ${script.title} ${C.formatVersion(nextVer)}`;

    state.pendingShots = Array.isArray(script.screenshots)
      ? script.screenshots.map((x) => ({ ...x }))
      : [];

    if (!isUpdateMode) {
      populateEditVersionSelect(script);
    } else {
      $('#editVersionWrap').hidden = true;
    }

    renderVersionPresets();
    renderShotPreviews();

    if (script.isBinary) {
      $('#codeFieldWrap').hidden = true;
      $('#fContent').value = '';
      state.pendingFile = {
        isBinary: true,
        mimeType: script.mimeType,
        blobId: script.blobId || '',
        base64: script.contentBase64 || '',
        size: C.getScriptByteSize(script),
      };
      $('#dropTitle').textContent = `Geladen: ${script.filename}`;
      $('#dropMeta').textContent = `${C.formatBytes(C.getScriptByteSize(script))} · Verschlüsselt${script.blobId ? ` (${script.blobId.slice(0, 10)}.lbt)` : ''} · Neue Datei ablegen zum Ersetzen`;
    } else {
      $('#codeFieldWrap').hidden = false;
      $('#fContent').value = script.content || '';
      state.pendingFile = null;
      $('#dropTitle').textContent = 'Optional: Datei ablegen zum Ersetzen';
      $('#dropMeta').textContent = `${script.filename} (${C.formatBytes(C.getScriptByteSize(script))})`;
    }

    updateEditorStats();
    updateLivePreview();
    C.syncAllSelects();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (isUpdateMode) setTimeout(() => $('#fUpdateNotes').focus(), 200);
  }

  async function handlePickedScriptFile(file) {
    if (!file) return;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const textExts = new Set([
      'bat', 'cmd', 'vbs', 'ps1', 'cpp', 'cc', 'c', 'h', 'hpp', 'cs', 'kt', 'kts',
      'java', 'xml', 'json', 'md', 'txt', 'py', 'sh', 'js', 'ts', 'html', 'css', 'rc', 'ini', 'yml', 'yaml',
    ]);
    const isText = textExts.has(ext) || (file.type && file.type.startsWith('text/'));

    if (!$('#fFilename').value) $('#fFilename').value = file.name;
    if (!$('#fTitle').value) $('#fTitle').value = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
    if (!$('#fReleaseMsg').value) $('#fReleaseMsg').value = `Release: ${file.name}`;

    if (!$('#editScriptId').value) {
      const mSem = file.name.match(/(\d+\.\d+\.\d+)/);
      const mV = file.name.match(/(?:^|[_\-\s])([vV]\d+)(?:[.\-_\s]|$)/);
      if (mSem) {
        $('#fVersionMode').value = 'semver';
        $('#fVersion').value = mSem[1];
        renderVersionPresets();
      } else if (mV) {
        $('#fVersionMode').value = 'vnum';
        $('#fVersion').value = mV[1].toUpperCase();
        renderVersionPresets();
      }
    }

    if (ext === 'bat' || ext === 'cmd') { $('#fCategory').value = 'batch'; $('#fLang').value = 'Batch'; }
    else if (ext === 'vbs') { $('#fCategory').value = 'batch'; $('#fLang').value = 'VBScript'; }
    else if (ext === 'cpp' || ext === 'cc' || ext === 'c' || ext === 'h' || ext === 'hpp') { $('#fCategory').value = 'cpp'; $('#fLang').value = 'C++'; }
    else if (ext === 'cs') { $('#fCategory').value = 'cpp'; $('#fLang').value = 'C#'; }
    else if (ext === 'exe') { $('#fCategory').value = 'cpp'; }
    else if (ext === 'kt' || ext === 'kts' || ext === 'apk' || ext === 'xml') {
      $('#fCategory').value = 'android';
      $('#fLang').value = 'Kotlin';
      $('#fPlatform').value = 'Android';
    }
    else if (ext === 'ps1') $('#fLang').value = 'PowerShell';
    else if (ext === 'py') $('#fLang').value = 'Python';
    else if (ext === 'js' || ext === 'ts') $('#fLang').value = 'JavaScript';
    else if (ext === 'sh') $('#fLang').value = 'Bash';
    else if (ext === 'md' || ext === 'txt') $('#fLang').value = 'Markdown';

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
        rawBytes: new Uint8Array(buf),
        size: file.size,
      };
      $('#codeFieldWrap').hidden = true;
      $('#fContent').value = '';
    }

    $('#dropTitle').textContent = `Ausgewählt: ${file.name}`;
    $('#dropMeta').textContent = `${C.formatBytes(file.size)} · ${isText ? 'Text' : 'Binärdatei (wird AES-256-GCM als .lbt verschlüsselt)'}`;
    updateEditorStats();
    updateLivePreview();
    C.syncAllSelects();
  }

  function compressImageToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Bild konnte nicht gelesen werden.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => resolve({ name: file.name, dataUrl: reader.result });
        img.onload = () => {
          const maxW = 1600;
          const scale = img.width > maxW ? maxW / img.width : 1;
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const out = canvas.toDataURL('image/webp', 0.86);
          resolve({ name: file.name, dataUrl: out.startsWith('data:image/webp') ? out : canvas.toDataURL('image/jpeg', 0.86) });
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  async function handlePickedDescFile(file) {
    if (!file) return;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (ext !== 'txt' && ext !== 'md') {
      $('#uploadError').textContent = 'Für Beschreibungen werden nur .txt und .md unterstützt.';
      $('#uploadError').hidden = false;
      return;
    }
    $('#uploadError').hidden = true;
    const text = await file.text();
    $('#fDesc').value = text;
    state.pendingDescFormat = ext === 'md' ? 'md' : 'txt';
    const info = $('#descFileInfo');
    info.textContent = `Geladen: ${file.name} (${ext.toUpperCase()} · ${C.formatBytes(file.size)})`;
    info.dataset.source = file.name;
    info.hidden = false;
    updateLivePreview();
  }

  async function handlePickedBehaviorFile(file) {
    if (!file) return;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (ext !== 'txt' && ext !== 'md') {
      $('#uploadError').textContent = 'Für Behavior werden nur .txt und .md unterstützt.';
      $('#uploadError').hidden = false;
      return;
    }
    $('#uploadError').hidden = true;
    const text = await file.text();
    $('#fBehavior').value = text;
    state.pendingBehaviorFormat = ext === 'md' ? 'md' : 'txt';
    const info = $('#behaviorFileInfo');
    info.textContent = `Geladen: ${file.name} (${ext.toUpperCase()} · ${C.formatBytes(file.size)})`;
    info.dataset.source = file.name;
    info.hidden = false;
    updateLivePreview();
  }

  async function handlePickedScreenshots(fileList) {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/'));
    for (const f of files) {
      const shot = await compressImageToDataUrl(f);
      state.pendingShots.push(shot);
    }
    renderShotPreviews();
    updateLivePreview();
  }

  async function saveScriptFromForm() {
    const okEl = $('#uploadSuccess');
    const errEl = $('#uploadError');
    okEl.hidden = true;
    errEl.hidden = true;

    const title = $('#fTitle').value.trim();
    const filename = $('#fFilename').value.trim();
    const description = $('#fDesc').value.trim();
    if (!title || !filename || !description) {
      errEl.textContent = 'Titel, Dateiname und Beschreibung ausfüllen.';
      errEl.hidden = false;
      return null;
    }

    const isBinary = Boolean(state.pendingFile?.isBinary);
    const content = isBinary ? '' : $('#fContent').value;
    if (!isBinary && !content.trim()) {
      errEl.textContent = 'Datei auswählen oder Code eingeben.';
      errEl.hidden = false;
      return null;
    }

    const now = new Date().toISOString();
    const editId = $('#editScriptId').value;

    const existing = editId ? state.vault.scripts.find((s) => s.id === editId) : null;
    const isUpdate = $('#isUpdateFlag').value === '1';
    const prevUpdates = Array.isArray(existing?.updates) ? existing.updates.map((x) => ({ ...x })) : [];
    const prevReleases = Array.isArray(existing?.releases) ? existing.releases.map((x) => ({ ...x })) : [];
    const updateNotes = $('#fUpdateNotes').value.trim();
    const updateType = $('#fUpdateType').value || 'Release';
    const ver = $('#fVersion').value.trim() || 'V1';
    const behavior = $('#fBehavior').value.trim();

    if (existing && !isUpdate && state.editingReleaseIndex !== 'latest') {
      const rIdx = Number(state.editingReleaseIndex);
      if (prevReleases[rIdx]) {
        const editedRel = {
          ...prevReleases[rIdx],
          version: ver,
          filename,
          isBinary,
          mimeType: state.pendingFile?.mimeType || prevReleases[rIdx].mimeType || 'text/plain',
          size: isBinary ? state.pendingFile.size : new TextEncoder().encode(content).length,
          updateType,
          notes: updateNotes,
          updatedAt: now,
        };
        if (isBinary) {
          let bytesToEncrypt = state.pendingFile?.rawBytes || null;
          if (!bytesToEncrypt && !state.pendingFile?.blobId && state.pendingFile?.base64) {
            bytesToEncrypt = C.b64ToBytes(state.pendingFile.base64);
          }
          if (bytesToEncrypt) {
            const { blobId, blobBytes } = await C.encryptBinaryBlob(state.rawVaultKey, bytesToEncrypt);
            await C.idbPut(C.STORE_BLOBS, blobBytes, blobId);
            const pendingBlobs = (await C.idbGet(C.STORE_KV, 'pending_blobs')) || [];
            if (!pendingBlobs.includes(blobId)) {
              pendingBlobs.push(blobId);
              await C.idbPut(C.STORE_KV, pendingBlobs, 'pending_blobs');
            }
            editedRel.blobId = blobId;
            delete editedRel.contentBase64;
          }
        } else {
          editedRel.content = content;
          delete editedRel.blobId;
          delete editedRel.contentBase64;
        }
        prevReleases[rIdx] = editedRel;
        const idx = state.vault.scripts.findIndex((s) => s.id === editId);
        if (idx >= 0) {
          state.vault.scripts[idx] = {
            ...existing,
            title,
            badge: $('#fBadge').value.trim(),
            category: $('#fCategory').value,
            language: $('#fLang').value,
            platform: $('#fPlatform').value.trim() || 'Windows',
            referenceScriptId: $('#fRefScript').value,
            referenceUrl: $('#fRefUrl').value.trim(),
            visibility: $('#fVisibility').value,
            pinned: Boolean($('#fPinned').checked),
            allowCodeView: Boolean($('#fAllowCode').checked),
            description,
            descriptionFormat: state.pendingDescFormat || 'txt',
            descriptionSource: $('#descFileInfo').dataset.source || existing.descriptionSource || '',
            behavior,
            behaviorFormat: state.pendingBehaviorFormat || 'txt',
            behaviorSource: $('#behaviorFileInfo').dataset.source || existing.behaviorSource || '',
            stopCommand: $('#fStop').value.trim(),
            screenshots: state.pendingShots.map((x) => ({ ...x })),
            releases: prevReleases,
            updatedAt: now,
          };
        }
        const customMsg = $('#fReleaseMsg').value.trim();
        await persistVault(customMsg || `Archiv-Version bearbeitet: ${title} ${C.formatVersion(ver)}`);
        okEl.textContent = `Archiv-Version ${C.formatVersion(ver)} von „${title}“ aktualisiert.`;
        okEl.hidden = false;
        resetUploadForm();
        return customMsg || `Edit ${title} ${C.formatVersion(ver)}`;
      }
    }

    if (existing && isUpdate) {
      const archived = {
        version: existing.version || '1.0.0',
        filename: existing.filename,
        isBinary: Boolean(existing.isBinary),
        mimeType: existing.mimeType || 'text/plain',
        size: C.getScriptByteSize(existing),
        updatedAt: existing.updatedAt || now,
        archivedAt: now,
        updateType: existing.updates?.[0]?.type || 'Release',
        notes: existing.updates?.[0]?.notes || '',
      };
      if (existing.blobId) archived.blobId = existing.blobId;
      else if (existing.isBinary) archived.contentBase64 = existing.contentBase64;
      else archived.content = existing.content || '';
      prevReleases.unshift(archived);
    }

    if (updateNotes) {
      if (!isUpdate && existing && prevUpdates.length && prevUpdates[0].version === existing.version) {
        prevUpdates[0] = { version: ver, type: updateType, notes: updateNotes, date: now };
      } else {
        prevUpdates.unshift({
          version: ver,
          type: updateType,
          notes: updateNotes,
          date: now,
        });
      }
    }

    const record = {
      id: editId || `scr-${Date.now()}`,
      title,
      badge: $('#fBadge').value.trim(),
      filename,
      category: $('#fCategory').value,
      version: ver,
      language: $('#fLang').value,
      platform: $('#fPlatform').value.trim() || 'Windows',
      referenceScriptId: $('#fRefScript').value,
      referenceUrl: $('#fRefUrl').value.trim(),
      visibility: $('#fVisibility').value,
      pinned: Boolean($('#fPinned').checked),
      allowCodeView: Boolean($('#fAllowCode').checked),
      description,
      descriptionFormat: state.pendingDescFormat || 'txt',
      descriptionSource: $('#descFileInfo').dataset.source || existing?.descriptionSource || '',
      behavior,
      behaviorFormat: state.pendingBehaviorFormat || 'txt',
      behaviorSource: $('#behaviorFileInfo').dataset.source || existing?.behaviorSource || '',
      stopCommand: $('#fStop').value.trim(),
      screenshots: state.pendingShots.map((x) => ({ ...x })),
      updates: prevUpdates,
      releases: prevReleases,
      isBinary,
      mimeType: state.pendingFile?.mimeType || 'text/plain',
      size: isBinary ? state.pendingFile.size : new TextEncoder().encode(content).length,
      uploadedBy: state.session.username,
      updatedAt: now,
    };

    if (isBinary) {
      let bytesToEncrypt = state.pendingFile?.rawBytes || null;
      if (!bytesToEncrypt && !state.pendingFile?.blobId && state.pendingFile?.base64) {
        bytesToEncrypt = C.b64ToBytes(state.pendingFile.base64);
      }
      if (bytesToEncrypt) {
        const { blobId, blobBytes } = await C.encryptBinaryBlob(state.rawVaultKey, bytesToEncrypt);
        await C.idbPut(C.STORE_BLOBS, blobBytes, blobId);
        const pendingBlobs = (await C.idbGet(C.STORE_KV, 'pending_blobs')) || [];
        if (!pendingBlobs.includes(blobId)) {
          pendingBlobs.push(blobId);
          await C.idbPut(C.STORE_KV, pendingBlobs, 'pending_blobs');
        }
        record.blobId = blobId;
      } else if (state.pendingFile?.blobId) {
        record.blobId = state.pendingFile.blobId;
      }
    } else {
      record.content = content;
    }

    const customMsg = $('#fReleaseMsg').value.trim();

    if (editId) {
      const idx = state.vault.scripts.findIndex((s) => s.id === editId);
      if (idx >= 0) {
        record.createdAt = state.vault.scripts[idx].createdAt || now;
        state.vault.scripts[idx] = record;
      }
      await persistVault(customMsg || `Update: ${title}`);
      okEl.textContent = `„${title}“ gespeichert.`;
    } else {
      record.createdAt = now;
      state.vault.scripts.unshift(record);
      await persistVault(customMsg || `Release: ${title}`);
      okEl.textContent = `„${title}“ hinzugefügt.`;
    }

    okEl.hidden = false;
    resetUploadForm();
    return customMsg || `Release: ${title} v${record.version}`;
  }

  function syncGhTokenModeUi() {
    const mode = $('#ghTokenMode').value;
    const isCustom = mode === 'custom';
    $('#ghCustomWrap').hidden = !isCustom;
    const info = $('#ghPreconfInfo');
    info.hidden = isCustom;
    if (!isCustom) {
      info.textContent = state.preconfiguredGhToken
        ? 'Vorkonfigurierter Token aktiv · verschlüsselt geladen'
        : 'Vorkonfigurierter Token nicht in dieser Session geladen – neu einloggen';
    }
  }

  function loadGhSettings() {
    const repo = localStorage.getItem('tools_gh_repo');
    const branch = localStorage.getItem('tools_gh_branch');
    const token = localStorage.getItem('tools_gh_token');
    const mode = localStorage.getItem('tools_gh_mode') || 'preconfigured';
    if (repo) $('#ghRepo').value = repo;
    if (branch) $('#ghBranch').value = branch;
    if (token) $('#ghToken').value = token;
    $('#ghTokenMode').value = mode === 'custom' ? 'custom' : 'preconfigured';
    syncGhTokenModeUi();
    C.syncAllSelects();
  }

  function getActiveGhToken() {
    const mode = $('#ghTokenMode')?.value || localStorage.getItem('tools_gh_mode') || 'preconfigured';
    if (mode === 'preconfigured') {
      return state.preconfiguredGhToken || '';
    }
    return $('#ghToken').value.trim() || localStorage.getItem('tools_gh_token') || '';
  }

  async function githubPutFile(repo, branch, token, path, contentInput, message, isRawBytes = false) {
    const apiBase = `https://api.github.com/repos/${repo}/contents/${path}`;
    const headers = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    const encodedContent = isRawBytes
      ? C.bytesToB64(contentInput)
      : C.bytesToB64(new TextEncoder().encode(contentInput));

    for (let attempt = 0; attempt < 3; attempt++) {
      let sha;
      const getRes = await fetch(`${apiBase}?ref=${encodeURIComponent(branch)}&_=${Date.now()}`, {
        headers,
        cache: 'no-store',
      });
      if (getRes.ok) {
        const data = await getRes.json();
        sha = data.sha;
      } else if (getRes.status !== 404) {
        throw new Error(`GitHub GET ${path} (${getRes.status})`);
      }

      const body = {
        message,
        content: encodedContent,
        branch,
      };
      if (sha) body.sha = sha;

      const putRes = await fetch(apiBase, {
        method: 'PUT',
        headers: { ...headers, 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify(body),
      });

      if (putRes.ok) return putRes.json();
      if ((putRes.status === 409 || putRes.status === 422) && attempt < 2) {
        await new Promise((r) => setTimeout(r, 450 * (attempt + 1)));
        continue;
      }
      const errJson = await putRes.json().catch(() => ({}));
      throw new Error(errJson.message || `GitHub PUT ${path} (${putRes.status})`);
    }
  }

  async function githubDeleteFile(repo, branch, token, path, message) {
    const apiBase = `https://api.github.com/repos/${repo}/contents/${path}`;
    const headers = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    const getRes = await fetch(`${apiBase}?ref=${encodeURIComponent(branch)}&_=${Date.now()}`, {
      headers,
      cache: 'no-store',
    });
    if (getRes.status === 404) return false;
    if (!getRes.ok) throw new Error(`GitHub GET ${path} (${getRes.status})`);
    const { sha } = await getRes.json();
    const delRes = await fetch(apiBase, {
      method: 'DELETE',
      headers: { ...headers, 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({ message, sha, branch }),
    });
    if (!delRes.ok && delRes.status !== 404) {
      const errJson = await delRes.json().catch(() => ({}));
      throw new Error(errJson.message || `GitHub DELETE ${path} (${delRes.status})`);
    }
    return true;
  }

  function opaqueCommitMessage() {
    const rnd = Array.from(crypto.getRandomValues(new Uint8Array(4)))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return `sync ${rnd}`;
  }

  async function checkLatestActionRun() {
    const repo = $('#ghRepo').value.trim() || 'Labtoso/Tools';
    const token = getActiveGhToken();
    const headers = { Accept: 'application/vnd.github+json' };
    if (token) headers.Authorization = `Bearer ${token}`;

    try {
      const res = await fetch(`https://api.github.com/repos/${repo}/actions/runs?per_page=1&_=${Date.now()}`, {
        headers,
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await res.json();
      const run = data.workflow_runs?.[0];
      if (!run) return;
      $('#actionsBox').hidden = false;
      $('#actionsLink').href = run.html_url || `https://github.com/${repo}/actions`;
      const stateLabel = run.status === 'completed' ? (run.conclusion === 'success' ? 'Live deployed' : `Status: ${run.conclusion}`) : 'Deploy läuft…';
      $('#actionsTitle').textContent = `${run.display_title || 'Release'} · ${stateLabel}`;
      $('#actionsDetail').textContent = `${run.name} · ${C.formatDate(run.updated_at)}`;
    } catch {
      return;
    }
  }

  function setPushButtonsDisabled(disabled) {
    ['#pushGhBtn', '#quickPushBtn', '#saveAndPushBtn', '#applyAndPushSyncBtn'].forEach((sel) => {
      const btn = $(sel);
      if (btn) btn.disabled = disabled;
    });
  }

  async function pushToGitHub(explicitMessage) {
    if (state.isPushing) return;
    const repo = $('#ghRepo').value.trim() || 'Labtoso/Tools';
    const branch = $('#ghBranch').value.trim() || 'main';
    const token = getActiveGhToken();
    const commitMsg = (explicitMessage || $('#ghCommitMsg').value.trim() || `Release v${state.vault.vaultVersion}`).trim();
    const ghOk = $('#ghOk');
    const ghErr = $('#ghErr');
    ghOk.hidden = true;
    ghErr.hidden = true;

    if (!token) {
      switchTab('publish');
      ghErr.textContent =
        $('#ghTokenMode').value === 'preconfigured'
          ? 'Bitte einmal ab- und wieder anmelden, damit der vorkonfigurierte Token entschlüsselt wird.'
          : 'Bitte zuerst einen eigenen GitHub Token eintragen.';
      ghErr.hidden = false;
      return;
    }

    state.isPushing = true;
    setPushButtonsDisabled(true);
    try {
      const opaqueMsg = opaqueCommitMessage();
      const pendingBlobs = (await C.idbGet(C.STORE_KV, 'pending_blobs')) || [];
      for (const blobId of pendingBlobs) {
        const blobBytes = await C.idbGet(C.STORE_BLOBS, blobId);
        if (blobBytes) {
          await githubPutFile(
            repo,
            branch,
            token,
            `data/blobs/${blobId}.lbt`,
            blobBytes instanceof Uint8Array ? blobBytes : new Uint8Array(blobBytes),
            opaqueMsg,
            true
          );
        }
      }
      await C.idbPut(C.STORE_KV, [], 'pending_blobs');

      const vaultBytes = await C.sealVaultBytes(state.rawVaultKey, state.vault);
      await githubPutFile(repo, branch, token, 'data/v.lbt', vaultBytes, opaqueMsg, true);

      if (state.authDoc) {
        const authBytes = await C.sealAuthBytes(state.rawVaultKey, state.authDoc);
        await githubPutFile(repo, branch, token, 'data/a.lbt', authBytes, opaqueMsg, true);
      }

      for (const legacyPath of ['data/vault.enc.json', 'data/auth.json']) {
        await githubDeleteFile(repo, branch, token, legacyPath, opaqueMsg);
      }

      await C.idbPut(C.STORE_KV, false, 'local_dirty');
      state.localDirty = false;
      updateSyncBanner();
      await logAudit(`Push: ${commitMsg}`);

      $('#actionsBox').hidden = false;
      $('#actionsLink').href = `https://github.com/${repo}/actions`;
      $('#actionsTitle').textContent = `${commitMsg} · Deploy gestartet`;
      $('#actionsDetail').textContent = `Gepusht als „${opaqueMsg}“ (verschlüsselt, ohne Klartext im Repo)`;
      setTimeout(checkLatestActionRun, 4500);

      ghErr.hidden = true;
      ghOk.textContent = `Gepusht (${commitMsg}). Im Repo nur verschlüsselte .lbt-Dateien, Commit „${opaqueMsg}“.`;
      ghOk.hidden = false;
    } catch (err) {
      switchTab('publish');
      ghOk.hidden = true;
      ghErr.textContent = err.message || 'Push fehlgeschlagen.';
      ghErr.hidden = false;
    } finally {
      state.isPushing = false;
      setPushButtonsDisabled(false);
    }
  }

  function logout() {
    C.clearSessionCookie();
    C.clearAllSavedAccounts();
    location.replace('../');
  }

  async function init() {
    applyTheme(C.applyStoredTheme());
    const storedAccent = C.applyStoredAccent();
    applyAccent(storedAccent);

    const saved = C.readSessionCookie();
    if (!saved || saved.session.role !== 'admin') {
      location.replace('../');
      return;
    }

    try {
      const authWire = await C.loadAuthWire('../');
      state.authDoc = await C.openAuthDoc(saved.rawVaultKey, authWire);
      const { encDoc, localDirty } = await C.loadEncryptedVaultDocument('../');
      const vault = await C.decryptVaultDoc(saved.rawVaultKey, encDoc);
      if (!vault.siteConfig) vault.siteConfig = { ...C.DEFAULT_SITE_CONFIG };
      if (!Array.isArray(vault.scripts)) vault.scripts = [];

      state.session = saved.session;
      state.rawVaultKey = saved.rawVaultKey;
      state.preconfiguredGhToken = saved.ghToken || '';
      state.vault = vault;
      state.localDirty = localDirty;
      state.auditLog = (await C.idbGet(C.STORE_KV, 'audit_log')) || [];
    } catch {
      C.clearSessionCookie();
      location.replace('../');
      return;
    }

    $('#rolePillText').textContent = `${state.session.username} · Admin`;
    $('#adminShell').hidden = false;
    C.startAmbientCanvas($('#adminCanvas'));
    C.upsertSavedAccount(state.session, state.rawVaultKey, state.preconfiguredGhToken, true);

    C.mountAccountSwitcher({
      pillEl: $('#rolePill'),
      getSession: () => state.session,
      getRawVaultKey: () => state.rawVaultKey,
      getBasePath: () => '../',
      onSwitch: async (entry, remember) => {
        C.saveSessionCookie(entry.session, entry.rawVaultKey, remember, entry.ghToken || '');
        if (entry.session.role === 'admin') location.reload();
        else location.replace('../');
      },
      onLogout: logout,
    });

    const mq = window.matchMedia('(max-width: 1020px)');
    const syncSideBtn = () => {
      $('#sideToggle').style.display = mq.matches ? 'inline-flex' : 'none';
    };
    syncSideBtn();
    mq.addEventListener('change', syncSideBtn);

    $('#sideToggle').addEventListener('click', () => document.body.classList.toggle('side-open'));
    $('#gear').addEventListener('click', () => document.body.classList.add('set-open'));
    $('#closeSettings').addEventListener('click', () => document.body.classList.remove('set-open'));
    $('#scrim').addEventListener('click', () => {
      document.body.classList.remove('set-open', 'side-open');
      setPreviewOpen(false);
    });

    $('#accentChoice').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-accent]');
      if (btn) applyAccent(btn.dataset.accent);
    });

    $('#themeChoice').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-theme]');
      if (btn) applyTheme(btn.dataset.theme);
    });

    $('#fParentProject').addEventListener('change', () => {
      const pid = $('#fParentProject').value;
      if (!pid) {
        resetUploadForm();
        return;
      }
      const target = state.vault.scripts.find((s) => s.id === pid);
      if (target) loadIntoEditor(target, true);
    });

    $('#navLogoutBtn').addEventListener('click', logout);
    $('#panelLogoutBtn').addEventListener('click', logout);

    $$('.side-nav button[data-atab]').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.atab));
    });

    $('#newScriptShortcut').addEventListener('click', () => {
      resetUploadForm();
      switchTab('editor');
    });

    $('#fEditVersionSelect').addEventListener('change', () => {
      const editId = $('#editScriptId').value;
      const script = state.vault?.scripts.find((s) => s.id === editId);
      if (script) applyVersionTargetToForm(script, $('#fEditVersionSelect').value);
    });

    ['fTitle', 'fBadge', 'fFilename', 'fCategory', 'fVersion', 'fLang', 'fPlatform', 'fRefScript', 'fRefUrl', 'fVisibility', 'fPinned', 'fAllowCode', 'fDesc', 'fBehavior', 'fStop', 'fContent'].forEach((id) => {
      const el = $(`#${id}`);
      if (!el) return;
      el.addEventListener('input', () => {
        if (id === 'fContent') updateEditorStats();
        if (id === 'fVersion') renderVersionPresets();
        updateLivePreview();
      });
      el.addEventListener('change', updateLivePreview);
    });

    $('#fVersionMode').addEventListener('change', () => {
      const mode = $('#fVersionMode').value;
      const cur = $('#fVersion').value.trim();
      if (mode === 'vnum' && !/^[vV]\d+$/.test(cur)) $('#fVersion').value = 'V1';
      else if (mode === 'semver' && !/^\d+\.\d+(\.\d+)?$/.test(cur)) $('#fVersion').value = '1.0.0';
      renderVersionPresets();
      updateLivePreview();
    });

    $('#verPresets').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-ver]');
      if (!btn) return;
      $('#fVersion').value = btn.dataset.ver;
      renderVersionPresets();
      updateLivePreview();
    });

    $('#fContent').addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        const el = e.target;
        const start = el.selectionStart;
        el.value = el.value.substring(0, start) + '  ' + el.value.substring(el.selectionEnd);
        el.selectionStart = el.selectionEnd = start + 2;
        updateEditorStats();
      }
    });

    $('#bumpVersionBtn').addEventListener('click', () => {
      const mode = $('#fVersionMode').value;
      $('#fVersion').value = C.bumpVersion($('#fVersion').value.trim() || (mode === 'vnum' ? 'V1' : '1.0.0'), mode);
      renderVersionPresets();
      updateLivePreview();
    });

    $('#ceInsertTpl').addEventListener('click', () => {
      const cat = $('#fCategory').value;
      const tpls = {
        batch: '@echo off\ntitle Labtoso Tool\ncolor 0a\necho Start...\npause\n',
        cpp: '#include <windows.h>\n\nint WINAPI WinMain(HINSTANCE, HINSTANCE, LPSTR, int) {\n  return 0;\n}\n',
        android: 'package de.labtoso.tool\n',
        other: '# Tool\n',
      };
      $('#fContent').value = tpls[cat] || tpls.other;
      updateEditorStats();
      updateLivePreview();
    });

    $('#ceClear').addEventListener('click', () => {
      $('#fContent').value = '';
      updateEditorStats();
      updateLivePreview();
    });

    const dz = $('#dropzone');
    const fi = $('#fileInput');
    dz.addEventListener('click', () => fi.click());
    dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('drag'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('drag'));
    dz.addEventListener('drop', (e) => {
      e.preventDefault();
      dz.classList.remove('drag');
      if (e.dataTransfer.files?.[0]) handlePickedScriptFile(e.dataTransfer.files[0]);
    });
    fi.addEventListener('change', () => {
      if (fi.files?.[0]) handlePickedScriptFile(fi.files[0]);
      fi.value = '';
    });

    const descBtn = $('#descUploadBtn');
    const descInput = $('#descFileInput');
    const descTa = $('#fDesc');
    descBtn.addEventListener('click', () => descInput.click());
    descInput.addEventListener('change', () => {
      if (descInput.files?.[0]) handlePickedDescFile(descInput.files[0]);
      descInput.value = '';
    });
    descTa.addEventListener('dragover', (e) => { e.preventDefault(); descTa.classList.add('drag'); });
    descTa.addEventListener('dragleave', () => descTa.classList.remove('drag'));
    descTa.addEventListener('drop', (e) => {
      e.preventDefault();
      descTa.classList.remove('drag');
      if (e.dataTransfer.files?.[0]) handlePickedDescFile(e.dataTransfer.files[0]);
    });

    C.attachRichToolbar($('#fDesc'), $('#descFmtBar'));
    C.attachRichToolbar($('#fBehavior'), $('#behaviorFmtBar'));

    const behBtn = $('#behaviorUploadBtn');
    const behInput = $('#behaviorFileInput');
    const behTa = $('#fBehavior');
    behBtn.addEventListener('click', () => behInput.click());
    behInput.addEventListener('change', () => {
      if (behInput.files?.[0]) handlePickedBehaviorFile(behInput.files[0]);
      behInput.value = '';
    });
    behTa.addEventListener('dragover', (e) => { e.preventDefault(); behTa.classList.add('drag'); });
    behTa.addEventListener('dragleave', () => behTa.classList.remove('drag'));
    behTa.addEventListener('drop', (e) => {
      e.preventDefault();
      behTa.classList.remove('drag');
      if (e.dataTransfer.files?.[0]) handlePickedBehaviorFile(e.dataTransfer.files[0]);
    });

    const sdz = $('#shotDropzone');
    const sfi = $('#shotInput');
    sdz.addEventListener('click', () => sfi.click());
    sdz.addEventListener('dragover', (e) => { e.preventDefault(); sdz.classList.add('drag'); });
    sdz.addEventListener('dragleave', () => sdz.classList.remove('drag'));
    sdz.addEventListener('drop', (e) => {
      e.preventDefault();
      sdz.classList.remove('drag');
      if (e.dataTransfer.files?.length) handlePickedScreenshots(e.dataTransfer.files);
    });
    sfi.addEventListener('change', () => {
      if (sfi.files?.length) handlePickedScreenshots(sfi.files);
      sfi.value = '';
    });

    $('#shotPreviewList').addEventListener('click', (e) => {
      const rm = e.target.closest('button[data-rm-shot]');
      if (rm) {
        state.pendingShots.splice(Number(rm.dataset.rmShot), 1);
        renderShotPreviews();
        updateLivePreview();
        return;
      }
      const open = e.target.closest('[data-open-shot]');
      if (open) openLightbox(state.pendingShots, Number(open.dataset.openShot));
    });

    $('#livePreview').addEventListener('click', (e) => {
      const open = e.target.closest('[data-open-shot]');
      if (open) openLightbox(state.pendingShots, Number(open.dataset.openShot));
    });

    $('#uploadForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      await saveScriptFromForm();
    });

    $('#saveAndPushBtn').addEventListener('click', async () => {
      const msg = await saveScriptFromForm();
      if (msg) await pushToGitHub(msg);
    });

    $('#cancelEditBtn').addEventListener('click', resetUploadForm);

    $('#adminScriptSearch').addEventListener('input', (e) => {
      state.adminSearch = e.target.value;
      renderAdminScripts();
    });

    $('#adminScriptList').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const idx = state.vault.scripts.findIndex((s) => s.id === btn.dataset.id);
      if (idx < 0) return;
      const script = state.vault.scripts[idx];
      const act = btn.dataset.act;

      if (act === 'download') {
        C.downloadScript(script, state.rawVaultKey, '../').catch((err) => alert(err.message || 'Download fehlgeschlagen.'));
      } else if (act === 'update') {
        loadIntoEditor(script, true);
      } else if (act === 'edit') {
        loadIntoEditor(script, false);
      } else if (act === 'preview' && !script.isBinary) {
        state.previewScriptId = script.id;
        $('#pmTitle').textContent = script.title;
        $('#pmMeta').textContent = `${script.filename} · v${script.version || '1.0.0'}`;
        $('#pmFilename').textContent = script.filename;
        $('#pmCode').textContent = script.content || '';
        $('#pmStop').textContent = script.stopCommand ? `Hinweis: ${script.stopCommand}` : '';
        setPreviewOpen(true);
      } else if (act === 'pin') {
        script.pinned = !script.pinned;
        await persistVault(`${script.pinned ? 'Angepinnt' : 'Entpinnt'}: ${script.title}`);
      } else if (act === 'toggle-vis') {
        script.visibility = script.visibility === 'admin' ? 'public' : 'admin';
        await persistVault(`Sichtbarkeit (${script.visibility}): ${script.title}`);
      } else if (act === 'toggle-code') {
        script.allowCodeView = !script.allowCodeView;
        await persistVault(`Code-Ansicht (${script.allowCodeView ? 'an' : 'aus'}): ${script.title}`);
      } else if (act === 'up' && idx > 0) {
        [state.vault.scripts[idx - 1], state.vault.scripts[idx]] = [state.vault.scripts[idx], state.vault.scripts[idx - 1]];
        await persistVault(`Sortiert: ${script.title}`);
      } else if (act === 'down' && idx < state.vault.scripts.length - 1) {
        [state.vault.scripts[idx + 1], state.vault.scripts[idx]] = [state.vault.scripts[idx], state.vault.scripts[idx + 1]];
        await persistVault(`Sortiert: ${script.title}`);
      } else if (act === 'delete') {
        if (!confirm(`„${script.title}“ wirklich löschen?`)) return;
        state.vault.scripts.splice(idx, 1);
        await persistVault(`Gelöscht: ${script.filename}`);
      }
    });

    $('#backFromLockedBtn').addEventListener('click', () => switchTab('editor'));

    $('#userTableBody').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-del-user]');
      if (!btn) return;
      const target = btn.dataset.delUser;
      if (target.toLowerCase() === state.session.username.toLowerCase()) return;
      if (!confirm(`Account „${target}“ entfernen?`)) return;
      state.authDoc.users = state.authDoc.users.filter((u) => u.username !== target);
      state.authDoc.updatedAt = new Date().toISOString();
      await C.idbPut(C.STORE_KV, state.authDoc, 'auth_override');
      await C.idbPut(C.STORE_KV, true, 'local_dirty');
      state.localDirty = true;
      updateSyncBanner();
      renderUsersTable();
      await logAudit(`Account entfernt: ${target}`);
    });

    $('#genOtpBtn').addEventListener('click', () => {
      const otp = C.generateOneTimePassword();
      $('#newUserPass').value = otp;
      $('#newUserOneTime').checked = true;
    });

    $('#addUserForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const ok = $('#addUserOk');
      const err = $('#addUserErr');
      ok.hidden = true;
      err.hidden = true;

      const uname = $('#newUsername').value.trim();
      const role = $('#newUserRole').value;
      const pw = $('#newUserPass').value;
      const isOneTime = Boolean($('#newUserOneTime').checked);
      if (!uname || pw.length < 8) {
        err.textContent = 'Name erforderlich, Passwort mind. 8 Zeichen.';
        err.hidden = false;
        return;
      }
      if (state.authDoc.users.some((u) => u.username.toLowerCase() === uname.toLowerCase())) {
        err.textContent = 'Benutzername existiert bereits.';
        err.hidden = false;
        return;
      }

      const wrapped = await C.wrapVaultKey(state.rawVaultKey, pw);
      const newUser = {
        username: uname,
        role,
        displayName: uname,
        mustChangePassword: isOneTime,
        ...wrapped,
      };
      if (role === 'admin' && state.preconfiguredGhToken) {
        newUser.encGhToken = await C.encryptSecretWithPassword(state.preconfiguredGhToken, pw);
      }
      state.authDoc.users.push(newUser);
      state.authDoc.updatedAt = new Date().toISOString();
      await C.idbPut(C.STORE_KV, state.authDoc, 'auth_override');
      await C.idbPut(C.STORE_KV, true, 'local_dirty');
      state.localDirty = true;
      updateSyncBanner();
      renderUsersTable();
      await logAudit(`Account angelegt: ${uname} (${role}${isOneTime ? ', Einmal-PW' : ''})`);
      $('#addUserForm').reset();
      C.syncAllSelects();
      ok.innerHTML = isOneTime
        ? `Account „${C.escHtml(uname)}“ angelegt (Einmal-PW: <b>${C.escHtml(pw)}</b>) — noch auf GitHub pushen.`
        : `Account „${C.escHtml(uname)}“ angelegt.`;
      ok.hidden = false;
    });

    $('#genInviteBtn').addEventListener('click', async () => {
      const token = await C.createInviteToken(state.rawVaultKey, {
        role: $('#invRole').value,
        expiresHours: Number($('#invExpiry').value) || 0,
        preUser: $('#invPreUser').value.trim(),
        pin: $('#invPin').value.trim(),
      });
      const baseUrl = new URL('../', location.href).href.replace(/#.*$/, '');
      const fullUrl = `${baseUrl}#invite=${token}`;
      $('#invResultUrl').value = fullUrl;
      $('#invResultWrap').hidden = false;
      $('#copyInviteBtn').hidden = false;
      try {
        await navigator.clipboard.writeText(fullUrl);
        $('#copyInviteBtn').textContent = 'Kopiert';
        setTimeout(() => ($('#copyInviteBtn').textContent = 'Link kopieren'), 1600);
      } catch {
        $('#copyInviteBtn').textContent = 'Link kopieren';
      }
      await logAudit(`Einladungs-Link erstellt (${$('#invRole').value})`);
    });

    $('#copyInviteBtn').addEventListener('click', async () => {
      const val = $('#invResultUrl').value;
      if (!val) return;
      await navigator.clipboard.writeText(val);
      $('#copyInviteBtn').textContent = 'Kopiert';
      setTimeout(() => ($('#copyInviteBtn').textContent = 'Link kopieren'), 1500);
    });

    $('#syncCodeInput').addEventListener('input', () => {
      const raw = $('#syncCodeInput').value.trim();
      const prev = $('#syncCodePreview');
      if (!raw) {
        prev.hidden = true;
        return;
      }
      try {
        const parsed = C.parseSyncCode(raw);
        const exists = state.authDoc.users.some((u) => u.username.toLowerCase() === parsed.username.toLowerCase());
        prev.textContent = exists
          ? `Passwort-Update für „${parsed.username}“ (${parsed.role}) · Einmal-PW wird deaktiviert`
          : `Neuer Account: „${parsed.username}“ (${parsed.role})`;
        prev.style.color = 'var(--accent)';
        prev.hidden = false;
      } catch (err) {
        prev.textContent = err.message;
        prev.style.color = 'var(--bad)';
        prev.hidden = false;
      }
    });

    async function applySyncCode(andPush = false) {
      const ok = $('#syncCodeOk');
      const err = $('#syncCodeErr');
      ok.hidden = true;
      err.hidden = true;
      try {
        const parsed = C.parseSyncCode($('#syncCodeInput').value);
        const existingIdx = state.authDoc.users.findIndex(
          (u) => u.username.toLowerCase() === parsed.username.toLowerCase()
        );
        if (existingIdx >= 0) {
          const prevUser = state.authDoc.users[existingIdx];
          state.authDoc.users[existingIdx] = {
            ...prevUser,
            salt: parsed.salt,
            iv: parsed.iv,
            iterations: parsed.iterations,
            wrappedKey: parsed.wrappedKey,
            mustChangePassword: false,
          };
          await logAudit(`Sync-Code übernommen (Passwort): ${prevUser.username}`);
        } else {
          state.authDoc.users.push(parsed);
          await logAudit(`Sync-Code übernommen (Neu): ${parsed.username} (${parsed.role})`);
        }
        state.authDoc.updatedAt = new Date().toISOString();
        await C.idbPut(C.STORE_KV, state.authDoc, 'auth_override');
        await C.idbPut(C.STORE_KV, true, 'local_dirty');
        state.localDirty = true;
        updateSyncBanner();
        renderUsersTable();
        $('#syncCodeInput').value = '';
        $('#syncCodePreview').hidden = true;
        ok.textContent = `Account „${parsed.username}“ übernommen.`;
        ok.hidden = false;
        if (andPush) await pushToGitHub(`Sync account: ${parsed.username}`);
      } catch (e) {
        err.textContent = e.message || 'Ungültiger Sync-Code.';
        err.hidden = false;
      }
    }

    $('#applySyncCodeBtn').addEventListener('click', () => applySyncCode(false));
    $('#applyAndPushSyncBtn').addEventListener('click', () => applySyncCode(true));

    $('#updatePwBtn').addEventListener('click', async () => {
      const target = $('#pwTargetUser').value;
      const newPw = $('#pwNewVal').value;
      const ok = $('#pwOk');
      const err = $('#pwErr');
      ok.hidden = true;
      err.hidden = true;

      if (newPw.length < 8) {
        err.textContent = 'Mind. 8 Zeichen.';
        err.hidden = false;
        return;
      }

      const entry = state.authDoc.users.find((u) => u.username === target);
      if (!entry) return;
      Object.assign(entry, await C.wrapVaultKey(state.rawVaultKey, newPw));
      entry.mustChangePassword = false;
      if (entry.role === 'admin' && state.preconfiguredGhToken) {
        entry.encGhToken = await C.encryptSecretWithPassword(state.preconfiguredGhToken, newPw);
      }
      state.authDoc.updatedAt = new Date().toISOString();
      await C.idbPut(C.STORE_KV, state.authDoc, 'auth_override');
      await C.idbPut(C.STORE_KV, true, 'local_dirty');
      state.localDirty = true;
      updateSyncBanner();
      await logAudit(`Passwort geändert: ${target}`);
      $('#pwNewVal').value = '';
      ok.textContent = `Passwort für „${target}“ aktualisiert.`;
      ok.hidden = false;
    });

    const exportVaultFn = async () => {
      const enc = await C.encryptVaultDoc(state.rawVaultKey, state.vault);
      C.triggerJsonDownload('vault.enc.json', enc);
    };
    $('#exportVaultBtn').addEventListener('click', exportVaultFn);
    $('#exportVaultBtn2').addEventListener('click', exportVaultFn);
    $('#exportAuthBtn').addEventListener('click', () => C.triggerJsonDownload('auth.json', state.authDoc));

    $('#importVaultBtn').addEventListener('click', () => $('#importVaultFile').click());
    $('#importVaultFile').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const enc = JSON.parse(await file.text());
        const dec = await C.decryptVaultDoc(state.rawVaultKey, enc);
        if (!Array.isArray(dec.scripts)) throw new Error();
        state.vault = dec;
        applyDisplayFields();
        await persistVault(`Import: ${file.name}`);
      } catch {
        alert('Import fehlgeschlagen.');
      }
    });

    $('#versionList').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-restore]');
      if (!btn) return;
      const all = await C.idbGetAll(C.STORE_VERSIONS);
      const snap = all.find((x) => x.id === btn.dataset.restore);
      if (!snap) return;
      try {
        state.vault = await C.decryptVaultDoc(state.rawVaultKey, snap.encDoc);
        await C.idbPut(C.STORE_KV, snap.encDoc, 'vault_override_enc');
        await C.idbPut(C.STORE_KV, true, 'local_dirty');
        state.localDirty = true;
        applyDisplayFields();
        renderAdminScripts();
        updateSyncBanner();
        await logAudit(`Restore: v${snap.version}`);
      } catch {
        alert('Restore fehlgeschlagen.');
      }
    });

    $('#ghTokenMode').addEventListener('change', () => {
      localStorage.setItem('tools_gh_mode', $('#ghTokenMode').value);
      syncGhTokenModeUi();
    });

    $('#saveGhBtn').addEventListener('click', () => {
      localStorage.setItem('tools_gh_repo', $('#ghRepo').value.trim() || 'Labtoso/Tools');
      localStorage.setItem('tools_gh_branch', $('#ghBranch').value.trim() || 'main');
      localStorage.setItem('tools_gh_mode', $('#ghTokenMode').value);
      if ($('#ghTokenMode').value === 'custom') {
        localStorage.setItem('tools_gh_token', $('#ghToken').value.trim());
      }
      $('#ghOk').textContent = 'Einstellungen gespeichert.';
      $('#ghOk').hidden = false;
      $('#ghErr').hidden = true;
    });

    $('#pushGhBtn').addEventListener('click', () => pushToGitHub());
    $('#quickPushBtn').addEventListener('click', () => pushToGitHub());
    $('#refreshActionsBtn').addEventListener('click', checkLatestActionRun);

    $('#closePreview').addEventListener('click', () => setPreviewOpen(false));
    $('#pmCopyBtn').addEventListener('click', async () => {
      await navigator.clipboard.writeText($('#pmCode').textContent || '');
      $('#pmCopyBtn').textContent = 'Kopiert';
      setTimeout(() => ($('#pmCopyBtn').textContent = 'Kopieren'), 1500);
    });
    $('#pmDownloadBtn').addEventListener('click', () => {
      const s = state.vault?.scripts.find((x) => x.id === state.previewScriptId);
      if (s) C.downloadScript(s, state.rawVaultKey, '../').catch((err) => alert(err.message || 'Download fehlgeschlagen.'));
    });

    $('#lbClose').addEventListener('click', closeLightbox);
    $('#lbPrev').addEventListener('click', () => {
      state.lbIndex = (state.lbIndex - 1 + state.lbImages.length) % state.lbImages.length;
      $('#lightbox').classList.remove('zoom');
      updateLightbox();
    });
    $('#lbNext').addEventListener('click', () => {
      state.lbIndex = (state.lbIndex + 1) % state.lbImages.length;
      $('#lightbox').classList.remove('zoom');
      updateLightbox();
    });
    $('#lbImg').addEventListener('click', () => $('#lightbox').classList.toggle('zoom'));
    $('#lightbox').addEventListener('click', (e) => {
      if (e.target === $('#lightbox') || e.target === $('.lb-stage')) closeLightbox();
    });

    window.addEventListener('keydown', (e) => {
      if ($('#lightbox').classList.contains('open')) {
        if (e.key === 'Escape') closeLightbox();
        else if (e.key === 'ArrowLeft' && state.lbImages.length > 1) $('#lbPrev').click();
        else if (e.key === 'ArrowRight' && state.lbImages.length > 1) $('#lbNext').click();
        return;
      }
      if (e.key === 'Escape') {
        document.body.classList.remove('set-open', 'side-open');
        setPreviewOpen(false);
      }
    });

    loadGhSettings();
    applyDisplayFields();
    populateParentProjectOptions('');
    populateRefScriptOptions('');
    renderVersionPresets();
    renderAdminScripts();
    renderUsersTable();
    renderAuditLog();
    updateSyncBanner();
    updateEditorStats();
    updateLivePreview();
    C.enhanceAllSelects();
    await renderVersionHistory();

    const params = new URLSearchParams(location.search);
    const updateId = params.get('update');
    const editId = params.get('edit');
    if (updateId) {
      const target = state.vault.scripts.find((s) => s.id === updateId);
      if (target) loadIntoEditor(target, true);
    } else if (editId) {
      const target = state.vault.scripts.find((s) => s.id === editId);
      if (target) loadIntoEditor(target, false);
    } else if (params.get('tab')) {
      switchTab(params.get('tab'));
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
