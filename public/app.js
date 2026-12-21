const STORAGE_KEY = 'elpx_euskaraz_local_keys_v1';
const VIEW_MODE_KEY = 'elpx_euskaraz_view_mode_v1';

const state = {
  backend: null, // server adapter OR browser-engine adapter
  viewMode: 'simple', // 'simple' | 'advanced'
  project: null,
  segments: [],
  lastExport: null,
  selectedPageId: 'all',
  filterMode: 'all',
  searchQuery: '',
  eventSource: null
};

const $ = (id) => document.getElementById(id);

function createServerBackend() {
  return {
    mode: 'server',
    async getHealth() {
      const res = await fetch('/api/health');
      if (!res.ok) throw new Error('No server');
      return res.json();
    },
    async getGlossaries() {
      const res = await fetch('/api/glossaries');
      return res.json();
    },
    async saveGlossaries(body) {
      const res = await fetch('/api/glossaries', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error guardando glosarios.');
      return data;
    },
    async uploadElpx(file, { translateAuthor = false } = {}) {
      const form = new FormData();
      form.append('file', file);
      form.append('translateAuthor', String(translateAuthor));
      const res = await fetch('/api/projects/upload', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error al analizar el archivo .elpx.');
      return data;
    },
    async loadSampleElpx() {
      const res = await fetch('/api/projects/load-sample', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo cargar la muestra.');
      return data;
    },
    async attachCustomGlossary(file) {
      const form = new FormData();
      form.append('glossary', file);
      const res = await fetch(`/api/projects/${state.project.id}/glossary`, { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error cargando glosario adicional.');
      return data;
    },
    async translate(payload, onProgress) {
      const res = await fetch(`/api/projects/${state.project.id}/translate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo iniciar la traducción.');

      return new Promise((resolve, reject) => {
        if (state.eventSource) state.eventSource.close();
        const es = new EventSource(`/api/projects/${state.project.id}/progress`);
        state.eventSource = es;

        es.onmessage = (ev) => {
          const msg = JSON.parse(ev.data);
          if (msg.progress) onProgress?.(msg.progress);
          if (msg.type === 'done') {
            es.close();
            state.eventSource = null;
            resolve({ stats: msg.stats, progress: msg.progress });
          } else if (msg.type === 'error') {
            es.close();
            state.eventSource = null;
            reject(new Error(msg.error || 'Error durante la traducción.'));
          }
        };
        es.onerror = () => {
          es.close();
          state.eventSource = null;
          reject(new Error('Se interrumpió la conexión de progreso con el servidor.'));
        };
      });
    },
    async getSegments() {
      const res = await fetch(`/api/projects/${state.project.id}/segments`);
      return res.json();
    },
    async editSegment(segId, translatedText) {
      const res = await fetch(`/api/projects/${state.project.id}/segments/${encodeURIComponent(segId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ translatedText })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar el cambio.');
      return data;
    },
    async exportProject() {
      const res = await fetch(`/api/projects/${state.project.id}/export`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error al exportar.');
      return {
        ...data,
        downloadUrls: {
          elpx: `/api/projects/${state.project.id}/download/elpx`,
          translationReport: `/api/projects/${state.project.id}/download/informe-traduccion`,
          integrityReport: `/api/projects/${state.project.id}/download/informe-integridad`
        }
      };
    },
    async clearCache() {
      const res = await fetch('/api/cache', { method: 'DELETE' });
      return res.json();
    }
  };
}

async function initBackend() {
  const isStaticHost =
    location.protocol === 'file:' ||
    location.hostname.endsWith('.github.io');

  if (!isStaticHost) {
    try {
      const res = await fetch('/api/health', { headers: { Accept: 'application/json' } });
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('application/json')) {
        const data = await res.json();
        if (data?.ok) {
          state.backend = createServerBackend();
          return data;
        }
      }
    } catch {
      // Fallback to browser engine
    }
  }

  const mod = await import('./browser-engine.js?v=3');
  state.backend = mod.createBrowserClient();
  return state.backend.getHealth();
}

function announce(msg) {
  const el = $('sr-status');
  el.textContent = '';
  setTimeout(() => {
    el.textContent = msg;
  }, 50);
}

function showAlert(message, kind = 'error') {
  const box = $('global-alert');
  box.textContent = message;
  box.className = `alert alert-${kind}`;
  announce(message);
}

function clearAlert() {
  const box = $('global-alert');
  box.className = 'alert hidden';
  box.textContent = '';
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function setActiveStep(stepNum) {
  document.querySelectorAll('.step-pill').forEach((pill) => {
    pill.classList.toggle('is-active', Number(pill.dataset.step) === stepNum);
  });
}

function setViewMode(mode, { persist = true } = {}) {
  state.viewMode = mode === 'advanced' ? 'advanced' : 'simple';
  const isSimple = state.viewMode === 'simple';

  $('simple-view').classList.toggle('hidden', !isSimple);
  $('advanced-view').classList.toggle('hidden', isSimple);
  $('advanced-stepper').classList.toggle('hidden', isSimple);

  $('btn-mode-simple').classList.toggle('is-active', isSimple);
  $('btn-mode-simple').setAttribute('aria-pressed', String(isSimple));
  $('btn-mode-advanced').classList.toggle('is-active', !isSimple);
  $('btn-mode-advanced').setAttribute('aria-pressed', String(!isSimple));

  if (persist) {
    try {
      localStorage.setItem(VIEW_MODE_KEY, state.viewMode);
    } catch {
      // ignore
    }
  }

  announce(isSimple ? 'Vista simple activada.' : 'Vista avanzada activada.');
}

function syncEngineSimpleToAdvanced() {
  $('primary-engine').value = $('simple-engine').value;
  $('primary-api-key').value = $('simple-api-key').value;
  $('primary-api-id').value = $('simple-api-id').value;
  updateCredentialVisibility('primary');
  updateSimpleCredentialVisibility();
}

function syncEngineAdvancedToSimple() {
  $('simple-engine').value = $('primary-engine').value;
  $('simple-api-key').value = $('primary-api-key').value;
  $('simple-api-id').value = $('primary-api-id').value;
  updateSimpleCredentialVisibility();
  updateCredentialVisibility('primary');
}

function updateSimpleCredentialVisibility() {
  const engine = $('simple-engine').value;
  const needsAuth = engine !== 'free' && engine !== 'demo';
  $('simple-api-key-wrap').classList.toggle('hidden', !needsAuth);
  $('simple-api-id-wrap').classList.toggle('hidden', engine !== 'elia');
}

function updateCredentialVisibility(prefix) {
  const engine = $(`${prefix}-engine`).value;
  const wrap = $(`${prefix}-credentials`);
  const needsAuth = engine !== 'free' && engine !== 'demo' && engine !== 'none';
  wrap.classList.toggle('hidden', !needsAuth);
  $(`${prefix}-api-id-wrap`).classList.toggle('hidden', engine !== 'elia');
  const isLlm = engine === 'openai' || engine === 'gemini' || engine === 'anthropic';
  $(`${prefix}-model-wrap`).classList.toggle('hidden', !isLlm);
}

async function refreshHealth() {
  try {
    const data = await state.backend.getHealth();
    const modeLabel = state.backend.mode === 'browser' ? 'En navegador' : 'Local';
    $('cache-badge').textContent = `${modeLabel} · Caché: ${data.cacheEntries}`;
  } catch {
    $('cache-badge').textContent = 'Error de inicio';
  }
}

async function loadReferenceGlossaries() {
  try {
    const data = await state.backend.getGlossaries();
    $('edit-glosario-md').value = data.glosarioMd || '';
    $('edit-robotika-md').value = data.robotikaMd || '';
  } catch {
    // non-fatal
  }
}

function restoreLocalKeys() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    $('chk-remember-keys').checked = true;
    for (const field of [
      'primary-engine', 'primary-api-id', 'primary-api-key', 'primary-model', 'primary-endpoint',
      'contrast-engine', 'contrast-api-id', 'contrast-api-key', 'contrast-model', 'contrast-endpoint'
    ]) {
      if (saved[field] !== undefined && $(field)) {
        $(field).value = saved[field];
      }
    }
    syncEngineAdvancedToSimple();
  } catch {
    // ignore
  }
}

function persistLocalKeysIfAllowed() {
  if (!$('chk-remember-keys').checked) {
    localStorage.removeItem(STORAGE_KEY);
    return;
  }
  const payload = {};
  for (const field of [
    'primary-engine', 'primary-api-id', 'primary-api-key', 'primary-model', 'primary-endpoint',
    'contrast-engine', 'contrast-api-id', 'contrast-api-key', 'contrast-model', 'contrast-endpoint'
  ]) {
    payload[field] = $(field).value;
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
}

function renderPageTreeHtml(nodes) {
  if (!nodes || !nodes.length) return '<p>Sin páginas detectadas.</p>';
  const items = nodes
    .map((n) => {
      const types = n.idevices?.map((i) => i.ideviceType).join(', ') || 'sin iDevices';
      const childrenHtml = n.children?.length ? renderPageTreeHtml(n.children) : '';
      return `<li><strong>${escapeHtml(n.pageName)}</strong> <span class="help-text">(${n.idevices?.length || 0} iDevices: ${escapeHtml(types)})</span>${childrenHtml}</li>`;
    })
    .join('');
  return `<ul>${items}</ul>`;
}

function renderProjectInspection(project) {
  state.project = project;
  state.lastExport = null;

  // Enable buttons in both views
  $('btn-simple-go').disabled = false;
  $('btn-start-translate').disabled = false;
  $('btn-export').disabled = false;

  // Update Simple view loaded pill
  const idevTotal = Object.values(project.ideviceCounts).reduce((a, b) => a + b, 0);
  $('simple-empty-state').classList.add('hidden');
  $('simple-file-loaded').classList.remove('hidden');
  $('simple-file-name').textContent = project.filename;
  $('simple-file-meta').textContent =
    `${project.pages.length} páginas · ${idevTotal} iDevices · ${project.totalSegments} textos · eXeLearning ${project.exeLearningVersion}`;
  $('simple-result-box').classList.add('hidden');
  $('simple-progress-wrap').classList.add('hidden');

  // Update Advanced view inspection card
  $('inspection-panel').classList.remove('hidden');
  const fs = project.filesSummary;
  $('inspection-metrics').innerHTML = `
    <div class="metric-card"><span class="metric-val">${escapeHtml(project.exeLearningVersion)}</span><span class="metric-label">eXeLearning (ODE ${escapeHtml(project.odeVersion)})</span></div>
    <div class="metric-card"><span class="metric-val">${project.pages.length}</span><span class="metric-label">Páginas en jerarquía</span></div>
    <div class="metric-card"><span class="metric-val">${idevTotal}</span><span class="metric-label">iDevices totales</span></div>
    <div class="metric-card"><span class="metric-val">${project.totalSegments}</span><span class="metric-label">Segmentos traducibles</span></div>
    <div class="metric-card"><span class="metric-val">${fs.binaryResources.length + fs.styleAndScriptFiles.length}</span><span class="metric-label">Recursos/CSS intactos</span></div>
  `;

  $('page-tree-view').innerHTML = renderPageTreeHtml(project.pageTree);

  const idevList = Object.entries(project.ideviceCounts)
    .map(([k, v]) => `<code>${escapeHtml(k)}</code> (${v})`)
    .join(' · ');

  $('files-summary-view').innerHTML = `
    <p><strong>Archivo:</strong> <code>${escapeHtml(project.filename)}</code></p>
    <p><strong>Título:</strong> ${escapeHtml(project.properties.pp_title || '(sin título)')}</p>
    <p><strong>Idioma origen (<code>pp_lang</code>):</strong> <code>${escapeHtml(project.sourceLang)}</code> → se actualizará a <code>eu</code></p>
    <p><strong>iDevices:</strong> ${idevList || 'Ninguno'}</p>
    <p><strong>Traducibles:</strong> ${fs.translatableFiles.map((f) => `<code>${escapeHtml(f)}</code>`).join(', ')}</p>
    <p><strong>Binarios sin tocar (${fs.binaryResources.length}):</strong> ${fs.binaryResources.map((f) => `<code>${escapeHtml(f)}</code>`).join(', ') || 'ninguno'}</p>
    <p><strong>Temas / CSS / JS sin tocar (${fs.styleAndScriptFiles.length}):</strong> ${fs.styleAndScriptFiles.map((f) => `<code>${escapeHtml(f)}</code>`).join(', ') || 'ninguno'}</p>
  `;

  if (project.sourceLang && ['es', 'en', 'fr', 'ca', 'gl'].includes(project.sourceLang.slice(0, 2))) {
    $('source-lang').value = project.sourceLang.slice(0, 2);
  }

  renderProgress(project.progress);
  $('export-results').classList.add('hidden');
  setActiveStep(2);
  announce(`Archivo ${project.filename} listo: ${project.pages.length} páginas y ${project.totalSegments} textos.`);
}

async function handleElpxUpload(file) {
  if (!file) return;
  clearAlert();
  try {
    const data = await state.backend.uploadElpx(file, {
      translateAuthor: $('chk-translate-author').checked
    });
    renderProjectInspection(data);
    await loadSegments();
  } catch (err) {
    showAlert(err.message, 'error');
  }
}

async function handleLoadSample() {
  clearAlert();
  try {
    const data = await state.backend.loadSampleElpx();
    renderProjectInspection(data);
    await loadSegments();
    if (state.viewMode === 'advanced') {
      showAlert('Proyecto de muestra robotika-demo.elpx cargado. Pulsa "Traducir proyecto al euskara batua" en el paso 3.', 'success');
    }
  } catch (err) {
    showAlert(err.message, 'error');
  }
}

function renderProgress(progress) {
  if (!progress) return;
  const pct = progress.total ? Math.round((progress.completed / progress.total) * 100) : 0;

  // Simple progress bar
  $('simple-progress-label').textContent = `Traduciendo… (${progress.completed} / ${progress.total} textos)`;
  $('simple-progress-pct').textContent = `${pct}%`;
  $('simple-progressbar').setAttribute('aria-valuenow', String(pct));
  $('simple-progressbar-fill').style.width = `${pct}%`;

  // Advanced progress bars
  $('progress-label').textContent = `Progreso global: ${progress.completed} / ${progress.total} segmentos`;
  $('progress-pct').textContent = `${pct}%`;
  $('global-progressbar').setAttribute('aria-valuenow', String(pct));
  $('global-progressbar-fill').style.width = `${pct}%`;

  const pages = Object.values(progress.pages || {});
  $('page-progress-list').innerHTML = pages
    .map((p) => {
      const ppct = p.total ? Math.round((p.completed / p.total) * 100) : 0;
      return `
        <div class="page-prog-card">
          <div class="page-prog-head">
            <span>${escapeHtml(p.pageName)}</span>
            <span>${p.completed}/${p.total} (${ppct}%)</span>
          </div>
          <div class="page-prog-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${ppct}" aria-label="Progreso en ${escapeHtml(p.pageName)}">
            <div class="page-prog-fill" style="width:${ppct}%"></div>
          </div>
        </div>
      `;
    })
    .join('');
}

function buildTranslatePayload({ simpleMode = false } = {}) {
  if (simpleMode) {
    syncEngineSimpleToAdvanced();
  }
  return {
    primaryEngine: $('primary-engine').value,
    primaryApiKey: $('primary-api-key').value.trim(),
    primaryApiId: $('primary-api-id').value.trim(),
    primaryModel: $('primary-model').value.trim(),
    primaryEndpoint: $('primary-endpoint').value.trim(),
    contrastEngine: simpleMode ? 'none' : $('contrast-engine').value,
    contrastApiKey: $('contrast-api-key').value.trim(),
    contrastApiId: $('contrast-api-id').value.trim(),
    contrastModel: $('contrast-model').value.trim(),
    contrastEndpoint: $('contrast-endpoint').value.trim(),
    sourceLang: $('source-lang').value,
    register: $('register-select').value,
    useCache: $('chk-use-cache').checked
  };
}

function applyExportToBothViews(data) {
  state.lastExport = data;

  // Simple view result card
  $('simple-result-box').classList.remove('hidden');
  if (data.validation.valid) {
    $('simple-result-title').textContent = `✅ ¡${data.outputFilename} listo y verificado!`;
    $('simple-result-summary').textContent =
      `Páginas, estilo, imágenes y código 100% intactos (${(data.sizeBytes / 1024).toFixed(1)} KB). La descarga se ha iniciado automáticamente.`;
  } else {
    $('simple-result-title').textContent = `⚠️ ${data.outputFilename} generado con avisos`;
    $('simple-result-summary').textContent = data.validation.errors.join(' · ');
  }
  $('simple-dl-elpx').href = data.downloadUrls.elpx;
  $('simple-dl-elpx').setAttribute('download', data.outputFilename);
  $('simple-dl-translation').href = data.downloadUrls.translationReport;
  $('simple-dl-translation').setAttribute('download', 'informe-traduccion.md');
  $('simple-dl-integrity').href = data.downloadUrls.integrityReport;
  $('simple-dl-integrity').setAttribute('download', 'informe-integridad.md');

  // Advanced view export card
  $('export-results').classList.remove('hidden');
  const banner = $('validation-banner');
  if (data.validation.valid) {
    banner.className = 'alert alert-success';
    banner.textContent = `✅ Paquete ${data.outputFilename} (${data.sizeBytes} bytes) validado sin errores: árbol de páginas, iDevices, HTML/JSON y hashes SHA-256 de recursos 100% intactos.`;
  } else {
    banner.className = 'alert alert-error';
    banner.textContent = `❌ Se detectaron incidencias de integridad: ${data.validation.errors.join(' | ')}`;
  }

  $('dl-elpx').href = data.downloadUrls.elpx;
  $('dl-elpx').setAttribute('download', data.outputFilename);
  $('dl-report-translation').href = data.downloadUrls.translationReport;
  $('dl-report-translation').setAttribute('download', 'informe-traduccion.md');
  $('dl-report-integrity').href = data.downloadUrls.integrityReport;
  $('dl-report-integrity').setAttribute('download', 'informe-integridad.md');

  $('integrity-report-preview').textContent = data.integrityReportMd;
  $('translation-report-preview').textContent = data.translationReportMd;
}

function triggerDownload(url, filename) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * Simple mode 1-click flow: Translate -> Validate -> Auto-download .elpx
 */
async function runSimpleOneClickFlow() {
  if (!state.project) return;
  clearAlert();
  persistLocalKeysIfAllowed();

  const btn = $('btn-simple-go');
  btn.disabled = true;
  btn.textContent = 'Traduciendo al euskara batua…';
  $('simple-result-box').classList.add('hidden');
  $('simple-progress-wrap').classList.remove('hidden');

  try {
    const payload = buildTranslatePayload({ simpleMode: true });
    const result = await state.backend.translate(payload, (progress) => {
      renderProgress(progress);
    });
    if (result.progress) renderProgress(result.progress);

    $('simple-progress-label').textContent = 'Validando integridad y generando .elpx…';
    await loadSegments();
    await refreshHealth();

    const exportData = await state.backend.exportProject();
    applyExportToBothViews(exportData);

    // Automatically download the translated .elpx right away!
    triggerDownload(exportData.downloadUrls.elpx, exportData.outputFilename);
    announce(`Traducción completada. Descargando ${exportData.outputFilename}.`);
  } catch (err) {
    showAlert(`No se pudo completar la traducción: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Traducir al euskera y descargar .elpx';
  }
}

async function startAdvancedTranslation() {
  if (!state.project) return;
  clearAlert();
  persistLocalKeysIfAllowed();

  const btn = $('btn-start-translate');
  btn.disabled = true;
  setActiveStep(3);

  try {
    const payload = buildTranslatePayload({ simpleMode: false });
    const result = await state.backend.translate(payload, (progress) => {
      renderProgress(progress);
    });
    if (result.progress) renderProgress(result.progress);
    await loadSegments();
    await refreshHealth();
    setActiveStep(4);
    showAlert(
      `Traducción completada (${result.stats?.completed ?? 0} segmentos; caché: ${result.stats?.cacheHits ?? 0}, memoria del proyecto: ${result.stats?.tmHits ?? 0}). Revisa o edita los segmentos en el paso 4 y exporta en el paso 5.`,
      'success'
    );
  } catch (err) {
    showAlert(`Error durante la traducción: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
  }
}

async function loadSegments() {
  if (!state.project) return;
  const data = await state.backend.getSegments();
  state.segments = data.segments || [];
  renderPreviewSidebar();
  renderSegmentsList();
}

function renderPreviewSidebar() {
  const ul = $('preview-page-list');
  if (!state.segments.length) {
    ul.innerHTML = '<li class="empty-msg">Sin segmentos.</li>';
    return;
  }

  const counts = new Map();
  const reviewCounts = new Map();
  const names = new Map();

  for (const s of state.segments) {
    const pid = s.pageId || '__meta__';
    counts.set(pid, (counts.get(pid) || 0) + 1);
    if (s.qa?.needsReview) reviewCounts.set(pid, (reviewCounts.get(pid) || 0) + 1);
    names.set(pid, s.pageName || pid);
  }

  const totalReview = state.segments.filter((s) => s.qa?.needsReview).length;
  const rows = [
    `<li>
      <button type="button" class="page-nav-btn ${state.selectedPageId === 'all' ? 'is-active' : ''}" data-page="all">
        <span>Todas las páginas</span>
        <span class="badge ${totalReview ? 'badge-warn' : 'badge-neutral'}">${state.segments.length}</span>
      </button>
    </li>`
  ];

  for (const [pid, count] of counts.entries()) {
    const rev = reviewCounts.get(pid) || 0;
    rows.push(`
      <li>
        <button type="button" class="page-nav-btn ${state.selectedPageId === pid ? 'is-active' : ''}" data-page="${escapeHtml(pid)}">
          <span>${escapeHtml(names.get(pid))}</span>
          <span class="badge ${rev ? 'badge-warn' : 'badge-neutral'}" title="${rev} para revisión">${count}${rev ? ` · ⚠${rev}` : ''}</span>
        </button>
      </li>
    `);
  }

  ul.innerHTML = rows.join('');
  ul.querySelectorAll('.page-nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedPageId = btn.dataset.page;
      renderPreviewSidebar();
      renderSegmentsList();
    });
  });
}

function renderQaBadges(qa) {
  if (!qa) return '<span class="badge badge-neutral">Pendiente de traducir</span>';
  const map = [
    ['fluidez', '1. Fluidez'],
    ['normativa', '2. Normativa'],
    ['orden_sintaxis', '3. SOV'],
    ['coherencia_terminologica', '4. Terminología'],
    ['integridad_estructural', '5. Estructura'],
    ['confianza_revision', `6. Confianza (${qa.confidence})`]
  ];
  return map
    .map(([key, label]) => {
      const ok = qa.checks?.[key] !== false;
      return `<span class="badge ${ok ? 'badge-ok' : 'badge-warn'}">${ok ? '✓' : '⚠'} ${label}</span>`;
    })
    .join('');
}

function renderSegmentsList() {
  const container = $('segments-container');
  const q = state.searchQuery.trim().toLowerCase();

  const filtered = state.segments.filter((s) => {
    if (state.selectedPageId !== 'all' && s.pageId !== state.selectedPageId) return false;
    if (state.filterMode === 'review' && !s.qa?.needsReview) return false;
    if (state.filterMode === 'discrepancy' && !s.discrepancy?.significant) return false;
    if (state.filterMode === 'edited' && !s.manuallyEdited) return false;
    if (q) {
      const hay = `${s.sourceText} ${s.translatedText || ''} ${s.location}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (!filtered.length) {
    container.innerHTML = '<p class="empty-msg">No hay segmentos que coincidan con el filtro seleccionado.</p>';
    return;
  }

  container.innerHTML = filtered
    .map((seg) => {
      const reviewClass = seg.qa?.needsReview ? 'needs-review' : '';
      const discHtml = seg.discrepancy?.significant
        ? `<div class="discrepancy-box">
            <strong>Discrepancia detectada (similitud ${seg.discrepancy.similarity}):</strong><br/>
            Borrador (${escapeHtml(seg.discrepancy.primaryEngine)}): ${escapeHtml(seg.discrepancy.primaryText)}<br/>
            Contraste (${escapeHtml(seg.discrepancy.contrastEngine)}): ${escapeHtml(seg.discrepancy.contrastText)}<br/>
            <em>${escapeHtml(seg.discrepancy.decision)}</em>
          </div>`
        : '';

      const issuesHtml =
        seg.qa?.issues?.length
          ? `<p class="help-text"><strong>Avisos QA:</strong> ${seg.qa.issues.map((i) => escapeHtml(i.message)).join(' · ')}</p>`
          : '';

      const termsHtml =
        seg.meta?.matchedTerms?.length
          ? `<span class="badge badge-neutral">Glosario: ${escapeHtml(seg.meta.matchedTerms.join(' | '))}</span>`
          : '';

      return `
        <article class="segment-card ${reviewClass}" data-seg-id="${escapeHtml(seg.id)}">
          <div class="segment-meta">
            <span><strong>${escapeHtml(seg.pageName)}</strong> · <code>${escapeHtml(seg.ideviceType)}</code> · <code>${escapeHtml(seg.location)}</code></span>
            <span>${seg.manuallyEdited ? '<span class="badge badge-ok">Editado manualmente</span>' : ''} ${termsHtml}</span>
          </div>
          <div class="segment-grid">
            <div>
              <span class="help-text">Original (${escapeHtml(state.project?.sourceLang || 'es')})</span>
              <div class="source-box">${escapeHtml(seg.sourceText)}</div>
            </div>
            <div>
              <label for="ta-${escapeHtml(seg.id)}" class="help-text">Euskara batua (editable)</label>
              <textarea id="ta-${escapeHtml(seg.id)}" rows="3">${escapeHtml(seg.translatedText ?? '')}</textarea>
            </div>
          </div>
          <div class="qa-strip">${renderQaBadges(seg.qa)}</div>
          ${issuesHtml}
          ${discHtml}
          <div class="seg-actions">
            <span class="help-text seg-save-status" aria-live="polite"></span>
            <button type="button" class="btn btn-small btn-secondary btn-save-seg" data-seg-id="${escapeHtml(seg.id)}">
              Guardar edición
            </button>
          </div>
        </article>
      `;
    })
    .join('');

  container.querySelectorAll('.btn-save-seg').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const segId = btn.dataset.segId;
      const card = btn.closest('.segment-card');
      const textarea = card.querySelector('textarea');
      const statusEl = card.querySelector('.seg-save-status');

      try {
        const data = await state.backend.editSegment(segId, textarea.value);
        const idx = state.segments.findIndex((s) => s.id === segId);
        if (idx >= 0) state.segments[idx] = data.segment;

        statusEl.textContent = data.segment.qa.checks.integridad_estructural
          ? 'Guardado y validado correctamente.'
          : 'Guardado con aviso: revisa los marcadores [[T#]] / [[V#]].';
        renderPreviewSidebar();
        renderSegmentsList();
      } catch (err) {
        statusEl.textContent = err.message;
      }
    });
  });
}

async function handleExport() {
  if (!state.project) return;
  clearAlert();
  const btn = $('btn-export');
  btn.disabled = true;
  setActiveStep(5);

  try {
    const data = await state.backend.exportProject();
    applyExportToBothViews(data);
    announce(`Exportación completada: ${data.outputFilename}.`);
  } catch (err) {
    showAlert(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

function wireDropzone(dropzoneEl, inputEl) {
  inputEl.addEventListener('change', () => {
    if (inputEl.files?.[0]) handleElpxUpload(inputEl.files[0]);
  });
  dropzoneEl.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzoneEl.classList.add('is-dragover');
  });
  dropzoneEl.addEventListener('dragleave', () => dropzoneEl.classList.remove('is-dragover'));
  dropzoneEl.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzoneEl.classList.remove('is-dragover');
    if (e.dataTransfer?.files?.[0]) handleElpxUpload(e.dataTransfer.files[0]);
  });
  dropzoneEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      inputEl.click();
    }
  });
}

function wireEvents() {
  // Mode toggle
  $('btn-mode-simple').addEventListener('click', () => setViewMode('simple'));
  $('btn-mode-advanced').addEventListener('click', () => setViewMode('advanced'));
  $('btn-switch-to-advanced-link').addEventListener('click', () => setViewMode('advanced'));
  $('btn-open-advanced-review').addEventListener('click', () => {
    setViewMode('advanced');
    setActiveStep(4);
    $('paso-4').scrollIntoView({ behavior: 'smooth' });
  });

  // Dropzones (Simple & Advanced)
  wireDropzone($('simple-dropzone'), $('simple-file-input'));
  wireDropzone($('dropzone'), $('elpx-file-input'));

  // Sample loaders
  $('btn-simple-sample').addEventListener('click', handleLoadSample);
  $('btn-load-sample').addEventListener('click', handleLoadSample);

  // Sync Simple <-> Advanced engine fields
  $('simple-engine').addEventListener('change', syncEngineSimpleToAdvanced);
  $('simple-api-key').addEventListener('input', syncEngineSimpleToAdvanced);
  $('simple-api-id').addEventListener('input', syncEngineSimpleToAdvanced);

  $('primary-engine').addEventListener('change', syncEngineAdvancedToSimple);
  $('primary-api-key').addEventListener('input', syncEngineAdvancedToSimple);
  $('primary-api-id').addEventListener('input', syncEngineAdvancedToSimple);
  $('contrast-engine').addEventListener('change', () => updateCredentialVisibility('contrast'));

  // Simple 1-click button
  $('btn-simple-go').addEventListener('click', runSimpleOneClickFlow);

  document.querySelectorAll('.toggle-secret').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = $(btn.dataset.target);
      const showing = target.type === 'text';
      target.type = showing ? 'password' : 'text';
      btn.setAttribute('aria-pressed', String(!showing));
      btn.textContent = showing ? 'Mostrar' : 'Ocultar';
    });
  });

  $('btn-clear-keys').addEventListener('click', () => {
    localStorage.removeItem(STORAGE_KEY);
    $('chk-remember-keys').checked = false;
    $('simple-api-key').value = '';
    $('simple-api-id').value = '';
    $('primary-api-key').value = '';
    $('primary-api-id').value = '';
    $('contrast-api-key').value = '';
    $('contrast-api-id').value = '';
    showAlert('Claves API borradas del almacenamiento local del navegador.', 'success');
  });

  $('custom-glossary-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file || !state.project) {
      if (file && !state.project) {
        showAlert('Primero sube un proyecto .elpx antes de adjuntar un glosario adicional.', 'warn');
      }
      return;
    }
    try {
      const data = await state.backend.attachCustomGlossary(file);
      $('custom-glossary-status').textContent = `Glosario "${data.filename}" cargado (${data.totalTerms} términos activos en total).`;
    } catch (err) {
      showAlert(err.message, 'error');
    }
  });

  $('btn-save-glossaries').addEventListener('click', async () => {
    try {
      const data = await state.backend.saveGlossaries({
        glosarioMd: $('edit-glosario-md').value,
        robotikaMd: $('edit-robotika-md').value
      });
      $('glossary-save-msg').textContent = `Glosarios guardados (${data.entryCount} términos activos).`;
    } catch (err) {
      $('glossary-save-msg').textContent = err.message;
    }
  });

  $('btn-clear-cache').addEventListener('click', async () => {
    await state.backend.clearCache();
    await refreshHealth();
    showAlert('Caché local de traducciones vaciada.', 'success');
  });

  $('btn-start-translate').addEventListener('click', startAdvancedTranslation);

  $('segment-filter').addEventListener('change', (e) => {
    state.filterMode = e.target.value;
    renderSegmentsList();
  });

  $('segment-search').addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderSegmentsList();
  });

  $('btn-export').addEventListener('click', handleExport);

  const tabs = [
    { btn: $('tab-integrity'), panel: $('panel-integrity') },
    { btn: $('tab-translation'), panel: $('panel-translation') }
  ];
  tabs.forEach(({ btn, panel }, idx) => {
    btn.addEventListener('click', () => {
      tabs.forEach((t, i) => {
        const active = i === idx;
        t.btn.classList.toggle('is-active', active);
        t.btn.setAttribute('aria-selected', String(active));
        t.panel.classList.toggle('hidden', !active);
      });
    });
  });
}

(async function bootstrap() {
  const savedMode = (() => {
    try {
      return localStorage.getItem(VIEW_MODE_KEY) || 'simple';
    } catch {
      return 'simple';
    }
  })();
  setViewMode(savedMode, { persist: false });

  restoreLocalKeys();
  updateSimpleCredentialVisibility();
  updateCredentialVisibility('primary');
  updateCredentialVisibility('contrast');
  wireEvents();

  await initBackend();
  await refreshHealth();
  await loadReferenceGlossaries();
})();
