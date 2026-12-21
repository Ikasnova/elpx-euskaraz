import { unpackElpx, repackElpx } from '../elpx/zip-handler.js';
import { inspectAndParseElpx } from '../elpx/xml-parser.js';
import { validateElpxIntegrity } from '../elpx/validator.js';
import { buildMergedGlossary, findMatchingGlossaryTerms } from '../translation/glossary-core.js';
import { translateSegmentsPipeline } from '../translation/pipeline.js';
import { evaluateQualitySixPoints } from '../translation/qa-engine.js';
import { generateTranslationReport } from '../reports/translation-report.js';
import { generateIntegrityReport } from '../reports/integrity-report.js';
import { sha256HexSync, toUint8Array } from '../utils/bytes.js';

const CACHE_STORAGE_KEY = 'elpx_euskaraz_browser_cache_v1';
const GLOSSARY_STORAGE_KEY = 'elpx_euskaraz_browser_glossaries_v1';
const MAX_UPLOAD_MB = 100;

class BrowserTranslationCache {
  constructor() {
    this.entries = new Map();
    this.loaded = false;
  }

  async load() {
    if (this.loaded) return;
    try {
      const raw = localStorage.getItem(CACHE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        for (const [k, v] of Object.entries(parsed)) {
          this.entries.set(k, v);
        }
      }
    } catch {
      // ignore storage errors
    }
    this.loaded = true;
  }

  makeKey(params) {
    return sha256HexSync(
      JSON.stringify({
        text: params.text,
        sourceLang: params.sourceLang || 'es',
        targetLang: params.targetLang || 'eu',
        primaryEngine: params.primaryEngine || 'demo',
        contrastEngine: params.contrastEngine || 'none',
        register: params.register || 'educativo',
        glossaryHash: params.glossaryHash || 'default'
      })
    );
  }

  get(params) {
    return this.entries.get(this.makeKey(params)) || null;
  }

  set(params, value) {
    this.entries.set(this.makeKey(params), {
      ...value,
      cachedAt: new Date().toISOString()
    });
  }

  async flush() {
    try {
      localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(Object.fromEntries(this.entries.entries())));
    } catch {
      // quota exceeded: non-fatal
    }
  }

  async clear() {
    this.entries.clear();
    try {
      localStorage.removeItem(CACHE_STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  size() {
    return this.entries.size;
  }
}

export function createBrowserClient() {
  const cache = new BrowserTranslationCache();
  let defaultGlossariesPromise = null;
  let currentProject = null;
  let objectUrls = [];

  function revokeOldDownloads() {
    for (const u of objectUrls) {
      try {
        URL.revokeObjectURL(u);
      } catch {
        // ignore
      }
    }
    objectUrls = [];
  }

  async function loadBaseGlossaries() {
    try {
      const saved = localStorage.getItem(GLOSSARY_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed.glosarioMd === 'string' && typeof parsed.robotikaMd === 'string') {
          return parsed;
        }
      }
    } catch {
      // ignore
    }
    if (!defaultGlossariesPromise) {
      defaultGlossariesPromise = Promise.all([
        fetch('./references/glosario.md').then((r) => (r.ok ? r.text() : '')),
        fetch('./references/estudio-comparativo-robotika.md').then((r) => (r.ok ? r.text() : ''))
      ]).then(([glosarioMd, robotikaMd]) => ({ glosarioMd, robotikaMd }));
    }
    return defaultGlossariesPromise;
  }

  function makeProjectSummary(project) {
    return {
      id: project.id,
      filename: project.filename,
      status: project.status,
      odeVersion: project.parsed.odeVersion,
      exeLearningVersion: project.parsed.exeLearningVersion,
      sourceLang: project.parsed.sourceLang,
      hasPpLang: project.parsed.hasPpLang,
      properties: project.parsed.properties,
      pages: project.parsed.pages,
      pageTree: project.parsed.pageTree,
      ideviceCounts: project.parsed.ideviceCounts,
      filesSummary: project.parsed.filesSummary,
      totalSegments: project.segments.length,
      customGlossaryName: project.customGlossary?.filename || null,
      progress: project.progress
    };
  }

  async function initProject(bytes, filename, { translateAuthor = false } = {}) {
    if (bytes.byteLength > MAX_UPLOAD_MB * 1024 * 1024) {
      throw new Error(`El archivo supera el límite máximo permitido (${MAX_UPLOAD_MB} MB).`);
    }
    const unpacked = await unpackElpx(bytes);
    const parsed = inspectAndParseElpx(unpacked, { translateAuthor });
    const progress = { completed: 0, total: parsed.segments.length, pages: {} };
    for (const seg of parsed.segments) {
      const pid = seg.pageId || '__meta__';
      if (!progress.pages[pid]) {
        progress.pages[pid] = { pageId: pid, pageName: seg.pageName, completed: 0, total: 0 };
      }
      progress.pages[pid].total++;
    }
    revokeOldDownloads();
    currentProject = {
      id: `local-${Date.now()}`,
      filename,
      originalBytes: toUint8Array(bytes),
      unpacked,
      parsed,
      segments: parsed.segments,
      customGlossary: null,
      translationConfig: null,
      pipelineStats: null,
      status: 'uploaded',
      progress,
      exported: null
    };
    return makeProjectSummary(currentProject);
  }

  return {
    mode: 'browser',

    async getHealth() {
      await cache.load();
      return {
        ok: true,
        mode: 'browser',
        skill: 'euskaraz v2.0',
        maxUploadMb: MAX_UPLOAD_MB,
        cacheEntries: cache.size()
      };
    },

    async getGlossaries() {
      const base = await loadBaseGlossaries();
      const merged = buildMergedGlossary(base.glosarioMd, base.robotikaMd, currentProject?.customGlossary);
      return {
        entryCount: merged.entries.length,
        protectedBrands: merged.protectedBrands,
        acronyms: merged.acronyms,
        glosarioMd: base.glosarioMd,
        robotikaMd: base.robotikaMd
      };
    },

    async saveGlossaries({ glosarioMd, robotikaMd }) {
      const base = await loadBaseGlossaries();
      const updated = {
        glosarioMd: typeof glosarioMd === 'string' ? glosarioMd : base.glosarioMd,
        robotikaMd: typeof robotikaMd === 'string' ? robotikaMd : base.robotikaMd
      };
      try {
        localStorage.setItem(GLOSSARY_STORAGE_KEY, JSON.stringify(updated));
      } catch {
        // ignore
      }
      const merged = buildMergedGlossary(updated.glosarioMd, updated.robotikaMd, currentProject?.customGlossary);
      return { ok: true, entryCount: merged.entries.length, hash: merged.hash };
    },

    async uploadElpx(file, { translateAuthor = false } = {}) {
      if (!file.name.toLowerCase().endsWith('.elpx')) {
        throw new Error('Extensión no válida. Solo se admiten archivos .elpx de eXeLearning 4.0 o superior.');
      }
      const buf = await file.arrayBuffer();
      return initProject(new Uint8Array(buf), file.name, { translateAuthor });
    },

    async loadSampleElpx() {
      const res = await fetch('./samples/robotika-demo.elpx');
      if (!res.ok) throw new Error('No se pudo descargar el archivo de muestra robotika-demo.elpx.');
      const buf = await res.arrayBuffer();
      return initProject(new Uint8Array(buf), 'robotika-demo.elpx');
    },

    async attachCustomGlossary(file) {
      if (!currentProject) throw new Error('Primero sube un proyecto .elpx.');
      const content = await file.text();
      const base = await loadBaseGlossaries();
      const custom = { filename: file.name, content };
      const merged = buildMergedGlossary(base.glosarioMd, base.robotikaMd, custom);
      currentProject.customGlossary = custom;
      return { ok: true, filename: file.name, totalTerms: merged.entries.length };
    },

    async translate(payload, onProgress) {
      if (!currentProject) throw new Error('Primero sube un proyecto .elpx.');
      await cache.load();
      const base = await loadBaseGlossaries();
      const glossary = buildMergedGlossary(base.glosarioMd, base.robotikaMd, currentProject.customGlossary);

      currentProject.translationConfig = {
        primaryEngine: payload.primaryEngine || 'demo',
        contrastEngine: payload.contrastEngine || 'none',
        register: payload.register || 'educativo',
        sourceLang: payload.sourceLang || currentProject.parsed.sourceLang || 'es',
        useCache: payload.useCache !== false
      };

      currentProject.progress.completed = 0;
      for (const p of Object.values(currentProject.progress.pages)) {
        p.completed = 0;
      }

      const stats = await translateSegmentsPipeline({
        segments: currentProject.segments,
        glossary,
        cache,
        config: {
          sourceLang: currentProject.translationConfig.sourceLang,
          register: currentProject.translationConfig.register,
          primaryEngine: currentProject.translationConfig.primaryEngine,
          primaryConfig: {
            apiKey: payload.primaryApiKey || '',
            apiId: payload.primaryApiId || '',
            model: payload.primaryModel || '',
            endpoint: payload.primaryEndpoint || '',
            contactEmail: payload.contactEmail || ''
          },
          contrastEngine: currentProject.translationConfig.contrastEngine,
          contrastConfig: {
            apiKey: payload.contrastApiKey || '',
            apiId: payload.contrastApiId || '',
            model: payload.contrastModel || '',
            endpoint: payload.contrastEndpoint || '',
            contactEmail: payload.contactEmail || ''
          },
          useCache: currentProject.translationConfig.useCache
        },
        onProgress: (ev) => {
          currentProject.progress.completed = ev.completed;
          currentProject.progress.total = ev.total;
          if (currentProject.progress.pages[ev.pageId]) {
            currentProject.progress.pages[ev.pageId].completed = ev.pageCompleted;
            currentProject.progress.pages[ev.pageId].total = ev.pageTotal;
          }
          onProgress?.(currentProject.progress);
        }
      });

      currentProject.pipelineStats = stats;
      currentProject.status = 'translated';
      currentProject.exported = null;
      return { stats, progress: currentProject.progress };
    },

    async getSegments() {
      return { segments: currentProject?.segments || [] };
    },

    async editSegment(segId, translatedText) {
      if (!currentProject) throw new Error('Proyecto no encontrado.');
      const seg = currentProject.segments.find((s) => s.id === segId);
      if (!seg) throw new Error('Segmento no encontrado.');

      const base = await loadBaseGlossaries();
      const glossary = buildMergedGlossary(base.glosarioMd, base.robotikaMd, currentProject.customGlossary);
      const matchedTerms = findMatchingGlossaryTerms(seg.sourceText, glossary);

      seg.translatedText = translatedText;
      seg.manuallyEdited = true;
      seg.qa = evaluateQualitySixPoints({
        sourceText: seg.sourceText,
        translatedText,
        matchedTerms,
        protectedBrands: glossary.protectedBrands,
        engineConfidence: 0.98,
        discrepancy: null,
        isFallback: false
      });
      currentProject.exported = null;
      return { segment: seg };
    },

    async exportProject() {
      if (!currentProject) throw new Error('Proyecto no encontrado.');
      const modifiedFiles = currentProject.parsed.buildModifiedFilesMap(currentProject.segments);
      const translatedBytes = await repackElpx(currentProject.unpacked, modifiedFiles);
      const validation = await validateElpxIntegrity(currentProject.originalBytes, translatedBytes);

      const baseName = currentProject.filename.replace(/\.elpx$/i, '');
      const outputFilename = `${baseName}-eu.elpx`;

      const translationReportMd = generateTranslationReport({
        filename: currentProject.filename,
        sourceLang: currentProject.translationConfig?.sourceLang || currentProject.parsed.sourceLang,
        register: currentProject.translationConfig?.register || 'educativo',
        primaryEngine: currentProject.translationConfig?.primaryEngine || 'demo',
        contrastEngine: currentProject.translationConfig?.contrastEngine || 'none',
        segments: currentProject.segments,
        pipelineStats: currentProject.pipelineStats || {}
      });

      const integrityReportMd = generateIntegrityReport({
        filename: currentProject.filename,
        outputFilename,
        validation
      });

      revokeOldDownloads();
      const elpxUrl = URL.createObjectURL(new Blob([translatedBytes], { type: 'application/zip' }));
      const transReportUrl = URL.createObjectURL(new Blob([translationReportMd], { type: 'text/markdown;charset=utf-8' }));
      const integReportUrl = URL.createObjectURL(new Blob([integrityReportMd], { type: 'text/markdown;charset=utf-8' }));
      objectUrls.push(elpxUrl, transReportUrl, integReportUrl);

      currentProject.exported = { outputFilename };
      return {
        ok: true,
        outputFilename,
        sizeBytes: translatedBytes.byteLength,
        validation,
        translationReportMd,
        integrityReportMd,
        downloadUrls: {
          elpx: elpxUrl,
          translationReport: transReportUrl,
          integrityReport: integReportUrl
        }
      };
    },

    async clearCache() {
      await cache.load();
      await cache.clear();
      return { ok: true, cacheEntries: 0 };
    }
  };
}
