(() => {
  'use strict';

  const C = window.ToolsCore;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const state = {
    session: null,
    rawVaultKey: null,
    vault: null,
    filterCat: 'all',
    searchQuery: '',
    detailScriptId: null,
    previewScriptId: null,
    lbImages: [],
    lbIndex: 0,
    lang: localStorage.getItem('tools_lang') || 'de',
    accent: 'amber',
    pendingInvite: null,
    pendingForcePw: null,
    pendingDlChoice: null,
  };

  const I18N = {
    de: {
      navScripts: 'Skripte',
      navAdmin: 'Admin',
      navUsers: 'Accounts',
      navActions: 'Actions',
      navUpload: 'Upload',
      navLogout: 'Abmelden',
      gateTitle1: 'Labtoso Tools.',
      gateLead: 'tools.labtoso.de',
      gateCardTitle: 'Anmelden',
      labelUser: 'Benutzername',
      labelPass: 'Passwort',
      labelRemember: 'Angemeldet bleiben (30 Tage)',
      btnLogin: 'Anmelden',
      heroCtaScripts: 'Downloads',
      heroCtaAdmin: 'Admin',
      scriptsLab: 'Downloads',
      setTitle: 'Einstellungen',
      setLang: 'Sprache',
      setAccent: 'Akzentfarbe',
    },
    en: {
      navScripts: 'Scripts',
      navAdmin: 'Admin',
      navUsers: 'Accounts',
      navActions: 'Actions',
      navUpload: 'Upload',
      navLogout: 'Sign out',
      gateTitle1: 'Labtoso Tools.',
      gateLead: 'tools.labtoso.de',
      gateCardTitle: 'Sign in',
      labelUser: 'Username',
      labelPass: 'Password',
      labelRemember: 'Stay signed in (30 days)',
      btnLogin: 'Sign in',
      heroCtaScripts: 'Downloads',
      heroCtaAdmin: 'Admin',
      scriptsLab: 'Downloads',
      setTitle: 'Settings',
      setLang: 'Language',
      setAccent: 'Accent colour',
    },
  };

  let stopHeroCanvas = null;

  function applyTheme(theme) {
    const key = C.applyTheme(theme);
    $$('#themeChoice button').forEach((b) => b.classList.toggle('on', b.dataset.theme === key));
  }

  function applyAccent(accent) {
    state.accent = C.applyAccentColor(accent);
    $$('#accentChoice button').forEach((b) => b.classList.toggle('on', b.dataset.accent === state.accent));
  }

  function applyLang(lang) {
    state.lang = I18N[lang] ? lang : 'de';
    localStorage.setItem('tools_lang', state.lang);
    document.documentElement.lang = state.lang;
    const dict = I18N[state.lang];
    $$('[data-i18n]').forEach((el) => {
      if (dict[el.dataset.i18n]) el.innerHTML = dict[el.dataset.i18n];
    });
    $$('#langChoice button').forEach((b) => b.classList.toggle('on', b.dataset.lang === state.lang));
    if (state.vault) renderScripts();
  }

  function syncModalBodyState() {
    const anyOpen =
      $('#previewModal').classList.contains('open') ||
      $('#forcePwModal').classList.contains('open') ||
      $('#syncCodeModal').classList.contains('open');
    document.body.classList.toggle('modal-open', anyOpen);
  }

  function isSpinoffType(type) {
    return String(type || '').trim().toLowerCase() === 'spinoff';
  }

  function resolveSpinoffChoice(script) {
    const isAdmin = state.session?.role === 'admin';
    const releases = Array.isArray(script.releases) ? script.releases : [];
    const latestType = script.updates?.[0]?.type || '';
    const latestIsSpinoff = isSpinoffType(latestType) || script.category === 'spinoff';

    let spinoffTarget = latestIsSpinoff ? script : null;
    let normalTarget = latestIsSpinoff ? null : script;

    for (const rel of releases) {
      const relIsSpinoff = isSpinoffType(rel.updateType);
      if (relIsSpinoff && !spinoffTarget) spinoffTarget = rel;
      if (!relIsSpinoff && !normalTarget) normalTarget = rel;
    }

    if (spinoffTarget && !normalTarget && script.referenceScriptId && state.vault) {
      const ref = state.vault.scripts.find((x) => x.id === script.referenceScriptId);
      if (ref && (isAdmin || ref.visibility !== 'admin')) {
        normalTarget = ref;
      }
    }

    if (spinoffTarget && normalTarget) {
      return { spinoff: spinoffTarget, normal: normalTarget };
    }
    return null;
  }

  function openDlPopover(script, choice, anchorEl) {
    const pop = $('#dlPopover');
    if (!pop.hidden && state.pendingDlChoice?.anchorEl === anchorEl) {
      closeDlPopover();
      return;
    }
    state.pendingDlChoice = { ...choice, anchorEl };
    const spVer = C.formatVersion(choice.spinoff.version || '1.0.0');
    const nmVer = C.formatVersion(choice.normal.version || '1.0.0');
    $('#dlChoiceSpinoffVer').textContent = spVer;
    $('#dlChoiceSpinoffMeta').textContent = `${choice.spinoff.filename || ''} · ${C.formatBytes(C.getScriptByteSize(choice.spinoff))}`;
    $('#dlChoiceNormalVer').textContent = nmVer;
    $('#dlChoiceNormalMeta').textContent = `${choice.normal.filename || ''} · ${C.formatBytes(C.getScriptByteSize(choice.normal))}`;

    pop.classList.remove('above');
    pop.hidden = false;

    const rect = anchorEl.getBoundingClientRect();
    const popW = pop.offsetWidth || 296;
    const popH = pop.offsetHeight || 140;
    const pad = 12;
    const btnCenterX = rect.left + rect.width / 2;
    let left = btnCenterX - popW / 2;
    left = Math.max(pad, Math.min(left, window.innerWidth - popW - pad));

    let top = rect.bottom + 11;
    if (top + popH > window.innerHeight - pad && rect.top - popH - 11 > pad) {
      top = rect.top - popH - 11;
      pop.classList.add('above');
    }

    const arrowX = Math.max(22, Math.min(btnCenterX - left, popW - 22));
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
    pop.style.setProperty('--arrow-x', `${Math.round(arrowX)}px`);
  }

  function closeDlPopover() {
    state.pendingDlChoice = null;
    const pop = $('#dlPopover');
    if (pop) pop.hidden = true;
  }

  function triggerScriptDownload(script, anchorEl) {
    const choice = resolveSpinoffChoice(script);
    if (choice && anchorEl) {
      openDlPopover(script, choice, anchorEl);
      return;
    }
    C.downloadScript(script, state.rawVaultKey, '').catch((err) => alert(err.message || 'Download fehlgeschlagen.'));
  }

  function setForcePwOpen(open) {
    const modal = $('#forcePwModal');
    modal.classList.toggle('open', open);
    modal.setAttribute('aria-hidden', open ? 'false' : 'true');
    syncModalBodyState();
  }

  function openSyncCodeModal(title, desc, code) {
    $('#syncModalTitle').textContent = title;
    $('#syncModalDesc').textContent = desc;
    $('#syncCodeOut').value = code;
    const modal = $('#syncCodeModal');
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    syncModalBodyState();
  }

  function closeSyncCodeModal() {
    const modal = $('#syncCodeModal');
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    syncModalBodyState();
  }

  function setPreviewOpen(open) {
    const modal = $('#previewModal');
    modal.classList.toggle('open', open);
    modal.setAttribute('aria-hidden', open ? 'false' : 'true');
    syncModalBodyState();
  }

  function closeDetailView(updateHash = true) {
    state.detailScriptId = null;
    $('#detailView').hidden = true;
    $('#hero').hidden = false;
    $('#scripts').hidden = false;
    if (state.session) {
      document.title = 'Labtoso Tools — Downloads';
    }
    if (updateHash && location.hash.startsWith('#item=')) {
      history.replaceState(null, '', location.pathname + location.search);
    }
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

  function applySiteConfig() {
    const cfg = { ...C.DEFAULT_SITE_CONFIG, ...(state.vault?.siteConfig || {}) };
    $('#heroLine1').textContent = 'Labtoso Tools.';
    $('#heroLeadText').textContent = 'Windows & Android';
    $('#vaultTitle').textContent = 'Downloads';

    const ann = (cfg.announcement || '').trim();
    $('#announcementBar').hidden = !ann;
    $('#announcementText').textContent = ann;
  }

  function enterApp() {
    const isAdmin = state.session.role === 'admin';
    document.title = 'Labtoso Tools — Downloads';

    $('#loginGate').hidden = true;
    $('#appShell').hidden = false;
    $('#navLinks').hidden = false;
    $('#rolePill').hidden = false;
    $('#navLogoutBtn').hidden = false;
    $('#burger').hidden = false;
    $('#settingsSessionOpt').hidden = false;

    $('#rolePill').classList.toggle('is-admin', isAdmin);
    $('#rolePillText').textContent = isAdmin
      ? `${state.session.username} · Admin`
      : state.session.username;

    $$('[data-admin-only]').forEach((el) => {
      el.hidden = !isAdmin;
    });

    if (stopHeroCanvas) stopHeroCanvas();
    stopHeroCanvas = C.startAmbientCanvas($('#heroCanvas'));

    applySiteConfig();
    renderScripts();
    updateMeta();

    const hashMatch = location.hash.match(/^#item=(.+)$/);
    if (hashMatch) {
      const targetId = decodeURIComponent(hashMatch[1]);
      const target = state.vault.scripts.find((x) => x.id === targetId);
      if (target) openDetailView(target, false);
    }
  }

  function logout() {
    C.clearSessionCookie();
    C.clearAllSavedAccounts();
    state.session = null;
    state.rawVaultKey = null;
    state.vault = null;
    state.detailScriptId = null;
    state.previewScriptId = null;

    if (stopHeroCanvas) {
      stopHeroCanvas();
      stopHeroCanvas = null;
    }

    document.title = 'Labtoso Tools — Login';
    $('#scriptList').innerHTML = '';
    $('#pmCode').textContent = '';
    $('#appShell').hidden = true;
    $$('[data-admin-only]').forEach((el) => (el.hidden = true));
    $('#navLinks').hidden = true;
    $('#rolePill').hidden = true;
    $('#navLogoutBtn').hidden = true;
    $('#burger').hidden = true;
    $('#settingsSessionOpt').hidden = true;
    $('#sheet').classList.remove('open');
    document.body.classList.remove('set-open');
    setPreviewOpen(false);
    closeDetailView(true);
    closeLightbox();

    $('#loginGate').hidden = false;
    $('#loginPass').value = '';
    $('#loginError').hidden = true;
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function updateMeta() {
    if (!state.vault || !state.session) return;
    const isAdmin = state.session.role === 'admin';
    const count = state.vault.scripts.filter((s) => isAdmin || s.visibility !== 'admin').length;
    $('#metaVersion').textContent = state.vault.vaultVersion || '1.1.0';
    $('#metaCount').innerHTML = `<b>${count}</b> ${count === 1 ? 'Datei' : 'Dateien'}`;
  }

  function updateCategoryFilter() {
    if (!state.vault || !state.session) return;
    const isAdmin = state.session.role === 'admin';
    const visible = (state.vault.scripts || []).filter((s) => isAdmin || s.visibility !== 'admin');
    const counts = { batch: 0, cpp: 0, spinoff: 0, android: 0, other: 0 };
    visible.forEach((s) => {
      if (s.category && Object.prototype.hasOwnProperty.call(counts, s.category)) {
        counts[s.category] += 1;
      }
    });

    if (state.filterCat !== 'all' && !counts[state.filterCat]) {
      state.filterCat = 'all';
    }

    let visibleCats = 0;
    $$('#catFilter button[data-cat]').forEach((btn) => {
      const cat = btn.dataset.cat;
      if (cat === 'all') {
        btn.hidden = false;
      } else {
        const show = (counts[cat] || 0) > 0;
        btn.hidden = !show;
        if (show) visibleCats += 1;
      }
      btn.classList.toggle('on', cat === state.filterCat);
    });
    $('#catFilter').hidden = visibleCats === 0;
  }

  function getScripts() {
    if (!state.vault || !Array.isArray(state.vault.scripts)) return [];
    const isAdmin = state.session?.role === 'admin';
    const q = state.searchQuery.trim().toLowerCase();

    const filtered = state.vault.scripts.filter((s) => {
      if (!isAdmin && s.visibility === 'admin') return false;
      if (state.filterCat !== 'all' && s.category !== state.filterCat) return false;
      if (q) {
        const hay = `${s.title} ${s.badge || ''} ${s.filename} ${s.description} ${s.behavior || ''} ${s.platform}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...filtered.filter((s) => s.pinned), ...filtered.filter((s) => !s.pinned)];
  }

  function openDetailView(script, pushHash = true) {
    const isAdmin = state.session?.role === 'admin';
    if (!isAdmin && script.visibility === 'admin') return;
    state.detailScriptId = script.id;

    const hasCat = script.category && script.category !== 'none';
    const cat = hasCat ? (C.CAT_LABELS[script.category] || script.category) : '';
    const size = C.formatBytes(C.getScriptByteSize(script));
    const verLabel = C.formatVersion(script.version || '1.0.0');

    $('#dvTitle').textContent = script.title;
    $('#dvSub').textContent = `${script.filename} · ${size} · ${script.platform || 'Windows'} · ${C.formatDate(script.updatedAt, state.lang)}`;
    $('#dvFileHint').textContent = `${script.filename} · ${size}`;

    $('#dvBadges').innerHTML = [
      cat ? `<span class="yours acc">${C.escHtml(cat)}</span>` : '',
      `<span class="yours">${C.escHtml(verLabel)}</span>`,
      script.language ? `<span class="yours">${C.escHtml(script.language)}</span>` : '',
      script.badge ? `<span class="yours">${C.escHtml(script.badge)}</span>` : '',
      script.visibility === 'admin' ? `<span class="yours hidden-badge">Nur Admin</span>` : '',
    ].join('');

    $('#dvDesc').innerHTML = C.renderMarkdown(script.description || '');

    const behWrap = $('#dvBehaviorWrap');
    const behEl = $('#dvBehavior');
    const behText = (script.behavior || '').trim();
    if (behText) {
      behWrap.hidden = false;
      behEl.innerHTML = C.renderMarkdown(behText);
    } else {
      behWrap.hidden = true;
      behEl.innerHTML = '';
    }

    const canSeeCode = !script.isBinary && (isAdmin || script.allowCodeView === true);
    $('#dvCodeBtn').hidden = !canSeeCode;
    $('#dvUpdateBtn').hidden = !isAdmin;
    $('#dvEditBtn').hidden = !isAdmin;
    if (isAdmin) {
      $('#dvUpdateBtn').href = `admin/?tab=editor&update=${encodeURIComponent(script.id)}`;
      $('#dvEditBtn').href = `admin/?tab=editor&edit=${encodeURIComponent(script.id)}`;
    }

    const specRows = [
      ['Dateiname', script.filename],
      ['Version', verLabel],
      ['Größe', size],
      ['Plattform', script.platform || 'Windows'],
      script.language ? ['Sprache', script.language] : null,
      cat ? ['Kategorie', cat] : null,
      ['Aktualisiert', C.formatDate(script.updatedAt, state.lang)],
      ['Schutz', script.blobId ? 'AES-256-GCM (.lbt)' : 'AES-256-GCM Vault'],
    ].filter(Boolean);
    $('#dvSpecs').innerHTML = specRows
      .map(([k, v]) => `<div><dt>${C.escHtml(k)}</dt><dd>${C.escHtml(v)}</dd></div>`)
      .join('');

    const stopText = (script.stopCommand || '').trim();
    $('#dvStopWrap').hidden = !stopText;
    $('#dvStop').textContent = stopText;

    const refWrap = $('#dvRef');
    const refParts = [];
    if (script.referenceScriptId) {
      const refTarget = state.vault.scripts.find((x) => x.id === script.referenceScriptId);
      if (refTarget && (isAdmin || refTarget.visibility !== 'admin')) {
        refParts.push(`<button type="button" data-open-ref="${C.escHtml(refTarget.id)}"><span>Original: ${C.escHtml(refTarget.title)}</span><span>→</span></button>`);
      }
    }
    if (script.referenceUrl) {
      refParts.push(`<a href="${C.escHtml(script.referenceUrl)}" target="_blank" rel="noopener"><span>Referenz öffnen</span><span>↗</span></a>`);
    }
    refWrap.hidden = !refParts.length;
    refWrap.innerHTML = refParts.length ? `<span>Original-Referenz</span>${refParts.join('')}` : '';

    const shots = Array.isArray(script.screenshots) ? script.screenshots : [];
    const shotsWrap = $('#dvShotsWrap');
    const shotsGrid = $('#dvShots');
    if (shots.length) {
      shotsWrap.hidden = false;
      shotsGrid.innerHTML = shots
        .map(
          (img, i) =>
            `<button type="button" class="detail-shot" data-detail-shot="${i}" aria-label="Screenshot vergrößern"><img src="${img.dataUrl}" alt="${C.escHtml(img.name || 'Screenshot')}"></button>`
        )
        .join('');
    } else {
      shotsWrap.hidden = true;
      shotsGrid.innerHTML = '';
    }

    const releases = Array.isArray(script.releases) ? script.releases : [];
    const updates = Array.isArray(script.updates) ? script.updates : [];
    const clWrap = $('#dvChangelog');
    const clList = $('#dvChangelogList');

    const spinoffChoice = resolveSpinoffChoice(script);
    const spBtn = $('#dvSpinoffBtn');
    if (spinoffChoice) {
      const nmVer = C.formatVersion(spinoffChoice.normal.version || '1.0.0');
      const spVer = C.formatVersion(spinoffChoice.spinoff.version || '1.0.0');
      $('#dvDownloadLabel').textContent = `Download (${nmVer} · Normal)`;
      $('#dvSpinoffLabel').textContent = `Spinoff (${spVer})`;
      spBtn.hidden = false;
    } else {
      spBtn.hidden = true;
      $('#dvDownloadLabel').textContent = releases.length
        ? `Download (${verLabel} · Latest)`
        : `Download (${verLabel})`;
    }

    if (releases.length || updates.length) {
      clWrap.hidden = false;
      const rows = [];

      rows.push(`
        <li>
          <div class="changelog-row">
            <div style="min-width:0;flex:1;">
              <div class="changelog-head">
                <span class="yours acc">${C.escHtml(verLabel)} · Latest</span>
                ${updates[0]?.type ? `<span class="yours">${C.escHtml(updates[0].type)}</span>` : ''}
                <small>${C.formatDate(script.updatedAt, state.lang)}</small>
              </div>
              <div>${C.escHtml(updates[0]?.notes || script.filename)}</div>
            </div>
            <button type="button" class="changelog-dl" data-dl-rel="latest">Download</button>
          </div>
        </li>
      `);

      releases.forEach((rel, idx) => {
        const relSize = C.formatBytes(C.getScriptByteSize(rel));
        rows.push(`
          <li>
            <div class="changelog-row">
              <div style="min-width:0;flex:1;">
                <div class="changelog-head">
                  <span class="yours">${C.escHtml(C.formatVersion(rel.version || '1.0.0'))}</span>
                  ${rel.updateType ? `<span class="yours">${C.escHtml(rel.updateType)}</span>` : ''}
                  <small>${C.escHtml(rel.filename || '')} · ${relSize} · ${C.formatDate(rel.archivedAt || rel.updatedAt, state.lang)}</small>
                </div>
                ${rel.notes ? `<div>${C.escHtml(rel.notes)}</div>` : ''}
              </div>
              <button type="button" class="changelog-dl" data-dl-rel="${idx}">Download</button>
            </div>
          </li>
        `);
      });

      if (!releases.length && updates.length > 1) {
        updates.slice(1).forEach((u) => {
          rows.push(`
            <li>
              <div class="changelog-head">
                <span class="yours">${C.escHtml(C.formatVersion(u.version))}</span>
                <span class="yours">${C.escHtml(u.type || 'Update')}</span>
                <small>${C.formatDate(u.date, state.lang)}</small>
              </div>
              <div>${C.escHtml(u.notes || '')}</div>
            </li>
          `);
        });
      }

      clList.innerHTML = rows.join('');
    } else {
      clWrap.hidden = true;
      clList.innerHTML = '';
    }

    $('#hero').hidden = true;
    $('#scripts').hidden = true;
    $('#detailView').hidden = false;
    document.title = `Labtoso Tools — ${script.title}`;
    if (pushHash) {
      const targetHash = `#item=${encodeURIComponent(script.id)}`;
      if (location.hash !== targetHash) history.pushState(null, '', targetHash);
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function openCodeModal(script) {
    const isAdmin = state.session?.role === 'admin';
    if (!isAdmin && !script.allowCodeView) return;
    if (script.isBinary) return;

    state.previewScriptId = script.id;
    $('#pmTitle').textContent = script.title;
    $('#pmMeta').textContent = `${script.filename} · ${C.formatVersion(script.version || '1.0.0')} · ${script.platform || 'Windows'}`;
    $('#pmFilename').textContent = script.filename;
    $('#pmCode').textContent = script.content || '';
    $('#pmStop').textContent = script.stopCommand ? `Hinweis: ${script.stopCommand}` : '';
    setPreviewOpen(true);
  }

  function renderScripts() {
    const container = $('#scriptList');
    if (!state.session || !state.vault) {
      container.innerHTML = '';
      return;
    }

    updateCategoryFilter();
    const isAdmin = state.session.role === 'admin';
    const list = getScripts();

    if (!list.length) {
      container.innerHTML = `<div class="empty-state">Keine Einträge vorhanden.</div>`;
      return;
    }

    container.innerHTML = list
      .map((s, idx) => {
        const hasCat = s.category && s.category !== 'none';
        const cat = hasCat ? (C.CAT_LABELS[s.category] || s.category) : '';
        const catTag = cat ? `<span class="yours acc">${C.escHtml(cat)}</span>` : '';
        const size = C.formatBytes(C.getScriptByteSize(s));
        const langTag = s.language ? `<span class="yours">${C.escHtml(s.language)}</span>` : '';
        const badge = s.badge ? `<span class="yours">${C.escHtml(s.badge)}</span>` : '';
        const hiddenBadge = s.visibility === 'admin' ? `<span class="yours hidden-badge">Nur Admin</span>` : '';
        const canSeeCode = !s.isBinary && (isAdmin || s.allowCodeView === true);
        const codeBtn = canSeeCode
          ? `<button type="button" class="go sec-btn" data-code="${C.escHtml(s.id)}">Code</button>`
          : '';
        const updateLink = isAdmin
          ? `<a class="go sec-btn" href="admin/?tab=editor&update=${encodeURIComponent(s.id)}">Update</a>`
          : '';
        const editLink = isAdmin
          ? `<a class="go sec-btn" href="admin/?tab=editor&edit=${encodeURIComponent(s.id)}">Bearbeiten</a>`
          : '';

        const shots = Array.isArray(s.screenshots) ? s.screenshots : [];
        const shotsHtml = shots.length
          ? `<div class="shot-strip">${shots
              .map(
                (img, i) =>
                  `<button type="button" class="shot-thumb" data-shot-script="${C.escHtml(s.id)}" data-shot-idx="${i}" aria-label="Screenshot öffnen"><img src="${img.dataUrl}" alt="${C.escHtml(img.name || 'Screenshot')}" loading="lazy"></button>`
              )
              .join('')}</div>`
          : '';

        return `
          <div class="dl" style="animation-delay:${Math.min(idx * 45, 280)}ms;">
            <div class="n dl-open" data-detail="${C.escHtml(s.id)}">
              <div class="n-top"><span class="n-title">${C.escHtml(s.title)}</span></div>
              <div class="n-top">
                ${catTag}
                <span class="yours">${C.escHtml(C.formatVersion(s.version || '1.0.0'))}</span>
                ${langTag}
                ${badge}
                ${hiddenBadge}
              </div>
            </div>
            <div class="d">
              <p class="dl-open" data-detail="${C.escHtml(s.id)}" style="white-space:pre-line;">${C.escHtml(C.stripMarkdown(s.description || '').slice(0, 260))}${C.stripMarkdown(s.description || '').length > 260 ? '…' : ''}</p>
              <small>
                ${C.escHtml(s.filename)} · ${size} · ${C.escHtml(s.platform || 'Windows')} · ${C.formatDate(s.updatedAt, state.lang)}
                ${s.stopCommand ? `<br><span class="stop-note">Hinweis: ${C.escHtml(s.stopCommand)}</span>` : ''}
              </small>
              ${shotsHtml}
            </div>
            <div class="dl-actions">
              <button type="button" class="go sec-btn" data-detail="${C.escHtml(s.id)}">Details</button>
              ${codeBtn}
              ${updateLink}
              ${editLink}
              <button type="button" class="go primary-dl" data-dl="${C.escHtml(s.id)}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                  <polyline points="7 10 12 15 17 10"/>
                  <line x1="12" y1="15" x2="12" y2="3"/>
                </svg>
                Download
              </button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  async function unlockVault(session, rawVaultKey) {
    const { encDoc } = await C.loadEncryptedVaultDocument('');
    const vault = await C.decryptVaultDoc(rawVaultKey, encDoc);
    if (!vault.siteConfig) vault.siteConfig = { ...C.DEFAULT_SITE_CONFIG };
    if (!Array.isArray(vault.scripts)) vault.scripts = [];
    state.session = session;
    state.rawVaultKey = rawVaultKey;
    state.vault = vault;
    enterApp();
  }

  async function tryRestoreFromCookie() {
    const saved = C.readSessionCookie();
    if (!saved) return false;
    try {
      await unlockVault(saved.session, saved.rawVaultKey);
      C.upsertSavedAccount(saved.session, saved.rawVaultKey, saved.ghToken, true);
      return true;
    } catch {
      C.clearSessionCookie();
      return false;
    }
  }

  async function handleLogin(username, password, remember) {
    const { session, rawVaultKey, ghToken, authSalt } = await C.authenticate('', username, password);
    if (session.mustChangePassword) {
      state.pendingForcePw = { session, rawVaultKey, ghToken, authSalt, remember };
      $('#forcePw1').value = '';
      $('#forcePw2').value = '';
      $('#forcePwErr').hidden = true;
      setForcePwOpen(true);
      setTimeout(() => $('#forcePw1').focus(), 40);
      return;
    }
    await unlockVault(session, rawVaultKey);
    C.saveSessionCookie(session, rawVaultKey, remember, ghToken);
  }

  function showInviteFormIfPresent() {
    const m = location.hash.match(/^#invite=(.+)$/);
    if (!m) return false;
    const errEl = $('#loginError');
    try {
      const parsed = C.parseInviteToken(decodeURIComponent(m[1]));
      state.pendingInvite = parsed;
      if (state.session) {
        $('#appShell').hidden = true;
        $('#loginGate').hidden = false;
      }
      $('#loginForm').hidden = true;
      $('#inviteForm').hidden = false;
      $('#inviteError').hidden = true;
      $('#inviteUser').value = parsed.preUser || '';
      $('#inviteUser').readOnly = Boolean(parsed.preUser);
      $('#invitePinWrap').hidden = !parsed.needsPin;
      $('#invitePin').required = Boolean(parsed.needsPin);
      $('#invitePin').value = '';
      $('#invitePass').value = '';
      $('#invitePass2').value = '';
      const roleLabel = parsed.role === 'admin' ? 'Admin' : 'User';
      const expText = parsed.expiresAt ? ` · Gültig bis ${C.formatDate(new Date(parsed.expiresAt).toISOString(), state.lang)}` : '';
      $('#inviteSub').textContent = `Rolle: ${roleLabel}${expText}`;
      document.title = 'Labtoso Tools — Account erstellen';
      return true;
    } catch (err) {
      errEl.textContent = err.message || 'Ungültiger Einladungs-Link.';
      errEl.hidden = false;
      history.replaceState(null, '', location.pathname + location.search);
      return false;
    }
  }

  async function switchAccount(entry, remember) {
    setPreviewOpen(false);
    closeDetailView(true);
    closeLightbox();
    state.filterCat = 'all';
    state.searchQuery = '';
    $('#scriptSearch').value = '';
    await unlockVault(entry.session, entry.rawVaultKey);
    C.saveSessionCookie(entry.session, entry.rawVaultKey, remember, entry.ghToken || '');
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  async function init() {
    document.title = 'Labtoso Tools — Login';
    applyTheme(C.applyStoredTheme());
    const storedAccent = C.applyStoredAccent();
    applyAccent(storedAccent);
    applyLang(state.lang);
    C.startAmbientCanvas($('#loginCanvas'));

    window.addEventListener('scroll', () => {
      $('#bar').classList.toggle('solid', window.scrollY > 24);
    }, { passive: true });

    $('#gear').addEventListener('click', () => document.body.classList.add('set-open'));
    $('#closeSettings').addEventListener('click', () => document.body.classList.remove('set-open'));
    $('#scrim').addEventListener('click', () => {
      document.body.classList.remove('set-open');
      setPreviewOpen(false);
      closeDlPopover();
    });

    $('#langChoice').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-lang]');
      if (btn) applyLang(btn.dataset.lang);
    });

    $('#accentChoice').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-accent]');
      if (btn) applyAccent(btn.dataset.accent);
    });

    $('#themeChoice').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-theme]');
      if (btn) applyTheme(btn.dataset.theme);
    });

    $('#burger').addEventListener('click', () => $('#sheet').classList.toggle('open'));
    $$('#sheet a').forEach((a) => a.addEventListener('click', () => $('#sheet').classList.remove('open')));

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
      btn.textContent = '…';

      try {
        await handleLogin($('#loginUser').value, $('#loginPass').value, $('#loginRemember').checked);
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

    C.mountAccountSwitcher({
      pillEl: $('#rolePill'),
      getSession: () => state.session,
      getRawVaultKey: () => state.rawVaultKey,
      getBasePath: () => '',
      onSwitch: switchAccount,
      onLogout: logout,
    });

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

    $('#scriptList').addEventListener('click', (e) => {
      if (!state.vault || !state.session) return;

      const shotBtn = e.target.closest('button[data-shot-script]');
      if (shotBtn) {
        const s = state.vault.scripts.find((x) => x.id === shotBtn.dataset.shotScript);
        if (s && Array.isArray(s.screenshots)) {
          openLightbox(s.screenshots, Number(shotBtn.dataset.shotIdx) || 0);
        }
        return;
      }

      const codeBtn = e.target.closest('button[data-code]');
      if (codeBtn) {
        const s = state.vault.scripts.find((x) => x.id === codeBtn.dataset.code);
        if (s) openCodeModal(s);
        return;
      }

      const dlBtn = e.target.closest('button[data-dl]');
      if (dlBtn) {
        e.stopPropagation();
        const s = state.vault.scripts.find((x) => x.id === dlBtn.dataset.dl);
        if (!s) return;
        if (state.session.role !== 'admin' && s.visibility === 'admin') return;
        triggerScriptDownload(s, dlBtn);
        return;
      }

      const detailTrigger = e.target.closest('[data-detail]');
      if (detailTrigger) {
        const s = state.vault.scripts.find((x) => x.id === detailTrigger.dataset.detail);
        if (s) openDetailView(s);
      }
    });

    $('#dvBackBtn').addEventListener('click', () => {
      closeDetailView(true);
      window.scrollTo({ top: 0, behavior: 'instant' });
    });

    $$('a[href="#scripts"], a[href="#top"]').forEach((a) => {
      a.addEventListener('click', () => {
        if (state.detailScriptId) closeDetailView(true);
      });
    });

    window.addEventListener('hashchange', () => {
      if (!state.vault || !state.session) return;
      const m = location.hash.match(/^#item=(.+)$/);
      if (m) {
        const target = state.vault.scripts.find((x) => x.id === decodeURIComponent(m[1]));
        if (target) openDetailView(target, false);
      } else if (state.detailScriptId) {
        closeDetailView(false);
      }
    });

    $('#dvDownloadBtn').addEventListener('click', () => {
      const s = state.vault?.scripts.find((x) => x.id === state.detailScriptId);
      if (!s) return;
      const choice = resolveSpinoffChoice(s);
      const target = choice ? choice.normal : s;
      C.downloadScript(target, state.rawVaultKey, '').catch((err) => alert(err.message || 'Download fehlgeschlagen.'));
    });
    $('#dvSpinoffBtn').addEventListener('click', () => {
      const s = state.vault?.scripts.find((x) => x.id === state.detailScriptId);
      if (!s) return;
      const choice = resolveSpinoffChoice(s);
      if (choice) {
        C.downloadScript(choice.spinoff, state.rawVaultKey, '').catch((err) => alert(err.message || 'Download fehlgeschlagen.'));
      }
    });
    document.addEventListener('click', (e) => {
      const pop = $('#dlPopover');
      if (pop && !pop.hidden && !pop.contains(e.target) && !e.target.closest('button[data-dl]')) {
        closeDlPopover();
      }
    });
    window.addEventListener('scroll', closeDlPopover, { passive: true });
    window.addEventListener('resize', closeDlPopover);
    $('#dlChoiceSpinoff').addEventListener('click', () => {
      const target = state.pendingDlChoice?.spinoff;
      closeDlPopover();
      if (target) C.downloadScript(target, state.rawVaultKey, '').catch((err) => alert(err.message || 'Download fehlgeschlagen.'));
    });
    $('#dlChoiceNormal').addEventListener('click', () => {
      const target = state.pendingDlChoice?.normal;
      closeDlPopover();
      if (target) C.downloadScript(target, state.rawVaultKey, '').catch((err) => alert(err.message || 'Download fehlgeschlagen.'));
    });
    $('#dvCodeBtn').addEventListener('click', () => {
      const s = state.vault?.scripts.find((x) => x.id === state.detailScriptId);
      if (s) openCodeModal(s);
    });
    $('#dvShots').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-detail-shot]');
      if (!btn) return;
      const s = state.vault?.scripts.find((x) => x.id === state.detailScriptId);
      if (s && Array.isArray(s.screenshots)) {
        openLightbox(s.screenshots, Number(btn.dataset.detailShot) || 0);
      }
    });

    $('#dvRef').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-open-ref]');
      if (!btn || !state.vault) return;
      const target = state.vault.scripts.find((x) => x.id === btn.dataset.openRef);
      if (target) openDetailView(target);
    });

    $('#dvChangelogList').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-dl-rel]');
      if (!btn || !state.vault) return;
      const s = state.vault.scripts.find((x) => x.id === state.detailScriptId);
      if (!s) return;
      if (btn.dataset.dlRel === 'latest') {
        C.downloadScript(s, state.rawVaultKey, '').catch((err) => alert(err.message || 'Download fehlgeschlagen.'));
        return;
      }
      const rel = Array.isArray(s.releases) ? s.releases[Number(btn.dataset.dlRel)] : null;
      if (rel) C.downloadScript(rel, state.rawVaultKey, '').catch((err) => alert(err.message || 'Download fehlgeschlagen.'));
    });

    $('#closePreview').addEventListener('click', () => setPreviewOpen(false));
    $('#pmCopyBtn').addEventListener('click', async () => {
      await navigator.clipboard.writeText($('#pmCode').textContent || '');
      $('#pmCopyBtn').textContent = 'Kopiert';
      setTimeout(() => ($('#pmCopyBtn').textContent = 'Kopieren'), 1500);
    });
    $('#pmDownloadBtn').addEventListener('click', () => {
      const s = state.vault?.scripts.find((x) => x.id === state.previewScriptId);
      if (s) C.downloadScript(s, state.rawVaultKey, '').catch((err) => alert(err.message || 'Download fehlgeschlagen.'));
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
        if (!$('#dlPopover').hidden) {
          closeDlPopover();
        } else if ($('#previewModal').classList.contains('open')) {
          setPreviewOpen(false);
        } else if (document.body.classList.contains('set-open')) {
          document.body.classList.remove('set-open');
        } else if ($('#sheet').classList.contains('open')) {
          $('#sheet').classList.remove('open');
        } else if (state.detailScriptId) {
          closeDetailView(true);
        }
      }
    });

    $('#inviteCancelBtn').addEventListener('click', () => {
      state.pendingInvite = null;
      $('#inviteForm').hidden = true;
      $('#loginForm').hidden = false;
      history.replaceState(null, '', location.pathname + location.search);
      if (state.session) {
        $('#loginGate').hidden = true;
        $('#appShell').hidden = false;
        document.title = 'Labtoso Tools — Downloads';
      }
    });

    $('#inviteForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = $('#inviteError');
      const btn = $('#inviteSubmit');
      errEl.hidden = true;
      const parsed = state.pendingInvite;
      if (!parsed) return;

      const uname = $('#inviteUser').value.trim();
      const pw1 = $('#invitePass').value;
      const pw2 = $('#invitePass2').value;
      const pin = $('#invitePin').value.trim();
      if (!uname || pw1.length < 8) {
        errEl.textContent = 'Benutzername erforderlich, Passwort mind. 8 Zeichen.';
        errEl.hidden = false;
        return;
      }
      if (pw1 !== pw2) {
        errEl.textContent = 'Passwörter stimmen nicht überein.';
        errEl.hidden = false;
        return;
      }

      btn.disabled = true;
      btn.textContent = '…';
      try {
        const rawVaultKey = await C.redeemInviteToken(parsed, pin);
        const wrapped = await C.wrapVaultKey(rawVaultKey, pw1);
        const session = { username: uname, role: parsed.role, displayName: uname, mustChangePassword: false };
        C.saveLocalAccount({
          username: uname,
          role: parsed.role,
          displayName: uname,
          mustChangePassword: false,
          ...wrapped,
        });
        const syncCode = C.createSyncCode({ username: uname, role: parsed.role, displayName: uname, wrapped });
        state.pendingInvite = null;
        $('#inviteForm').hidden = true;
        $('#loginForm').hidden = false;
        history.replaceState(null, '', location.pathname + location.search);
        await unlockVault(session, rawVaultKey);
        C.saveSessionCookie(session, rawVaultKey, true, '');
        openSyncCodeModal(
          `Account „${uname}“ erstellt`,
          'Dein Account ist in diesem Browser sofort aktiv. Für andere Geräte sende diesen Code an den Admin:',
          syncCode
        );
      } catch (err) {
        errEl.textContent = err.message || 'Account konnte nicht erstellt werden.';
        errEl.hidden = false;
      } finally {
        btn.disabled = false;
        btn.textContent = 'Account erstellen';
      }
    });

    $('#forcePwForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = $('#forcePwErr');
      const btn = $('#forcePwSubmit');
      errEl.hidden = true;
      const ctx = state.pendingForcePw;
      if (!ctx) return;

      const pw1 = $('#forcePw1').value;
      const pw2 = $('#forcePw2').value;
      if (pw1.length < 8) {
        errEl.textContent = 'Passwort muss mind. 8 Zeichen lang sein.';
        errEl.hidden = false;
        return;
      }
      if (pw1 !== pw2) {
        errEl.textContent = 'Passwörter stimmen nicht überein.';
        errEl.hidden = false;
        return;
      }

      btn.disabled = true;
      btn.textContent = '…';
      try {
        const wrapped = await C.wrapVaultKey(ctx.rawVaultKey, pw1);
        const nextSession = { ...ctx.session, mustChangePassword: false };
        C.saveLocalAccount({
          username: nextSession.username,
          role: nextSession.role,
          displayName: nextSession.displayName,
          mustChangePassword: false,
          replacesSalt: ctx.authSalt || '',
          ...wrapped,
        });
        const syncCode = C.createSyncCode({
          username: nextSession.username,
          role: nextSession.role,
          displayName: nextSession.displayName,
          wrapped,
        });
        state.pendingForcePw = null;
        setForcePwOpen(false);
        await unlockVault(nextSession, ctx.rawVaultKey);
        C.saveSessionCookie(nextSession, ctx.rawVaultKey, ctx.remember, ctx.ghToken || '');
        openSyncCodeModal(
          'Neues Passwort gespeichert',
          'Das Einmalpasswort ist hier deaktiviert. Für andere Geräte sende diesen Code an den Admin:',
          syncCode
        );
      } catch (err) {
        errEl.textContent = err.message || 'Passwort konnte nicht gespeichert werden.';
        errEl.hidden = false;
      } finally {
        btn.disabled = false;
        btn.textContent = 'Speichern';
      }
    });

    $('#copySyncOutBtn').addEventListener('click', async () => {
      await navigator.clipboard.writeText($('#syncCodeOut').value || '');
      $('#copySyncOutBtn').textContent = 'Kopiert';
      setTimeout(() => ($('#copySyncOutBtn').textContent = 'Code kopieren'), 1500);
    });
    $('#closeSyncModal').addEventListener('click', closeSyncCodeModal);
    $('#doneSyncModalBtn').addEventListener('click', closeSyncCodeModal);

    if (!showInviteFormIfPresent()) {
      await tryRestoreFromCookie();
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
