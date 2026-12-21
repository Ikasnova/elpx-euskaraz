import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import multer from 'multer';

import { unpackElpx, repackElpx } from './elpx/zip-handler.js';
import { inspectAndParseElpx } from './elpx/xml-parser.js';
import { validateElpxIntegrity } from './elpx/validator.js';
import { loadProjectGlossaries, findMatchingGlossaryTerms } from './translation/glossary-loader.js';
import { TranslationCache } from './translation/cache.js';
import { translateSegmentsPipeline } from './translation/pipeline.js';
import { evaluateQualitySixPoints } from './translation/qa-engine.js';
import { generateTranslationReport } from './reports/translation-report.js';
import { generateIntegrityReport } from './reports/integrity-report.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB || 100);

export function createApp({ rootDir = ROOT_DIR, cachePath = path.join(ROOT_DIR, 'data', 'cache.json') } = {}) {
  const app = express();
  const cache = new TranslationCache(cachePath);
  const projects = new Map();

  app.use(express.json({ limit: '10mb' }));
  app.use(express.static(PUBLIC_DIR));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024 }
  });

  async function initProjectFromBuffer(buffer, filename, { translateAuthor = false } = {}) {
    const unpacked = await unpackElpx(buffer);
    const parsed = inspectAndParseElpx(unpacked, { translateAuthor });
    const id = crypto.randomUUID();
    const project = {
      id,
      filename,
      createdAt: new Date().toISOString(),
      originalBuffer: buffer,
      unpacked,
      parsed,
      segments: parsed.segments,
      customGlossary: null,
      translateAuthor,
      translationConfig: null,
      pipelineStats: null,
      status: 'uploaded', // uploaded | translating | translated | error
      error: null,
      progress: {
        completed: 0,
        total: parsed.segments.length,
        pages: {}
      },
      sseClients: new Set(),
      exported: null
    };

    // Initialize per-page progress buckets
    for (const seg of project.segments) {
      const pid = seg.pageId || '__meta__';
      if (!project.progress.pages[pid]) {
        project.progress.pages[pid] = {
          pageId: pid,
          pageName: seg.pageName,
          completed: 0,
          total: 0
        };
      }
      project.progress.pages[pid].total++;
    }

    projects.set(id, project);
    return project;
  }

  function projectSummary(project) {
    return {
      id: project.id,
      filename: project.filename,
      status: project.status,
      error: project.error,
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

  function broadcastProgress(project, payload) {
    const data = `data: ${JSON.stringify(payload)}\n\n`;
    for (const res of project.sseClients) {
      try {
        res.write(data);
      } catch {
        project.sseClients.delete(res);
      }
    }
  }

  // Health & cache stats
  app.get('/api/health', async (_req, res) => {
    await cache.load();
    res.json({
      ok: true,
      skill: 'euskaraz v2.0',
      maxUploadMb: MAX_UPLOAD_MB,
      cacheEntries: cache.size()
    });
  });

  // Read editable reference glossaries
  app.get('/api/glossaries', async (_req, res) => {
    const gloss = await loadProjectGlossaries(rootDir);
    res.json({
      entryCount: gloss.entries.length,
      protectedBrands: gloss.protectedBrands,
      acronyms: gloss.acronyms,
      glosarioMd: gloss.raw.glosarioMd,
      robotikaMd: gloss.raw.robotikaMd
    });
  });

  // Save edits to reference glossaries locally
  app.put('/api/glossaries', async (req, res) => {
    try {
      const { glosarioMd, robotikaMd } = req.body || {};
      if (typeof glosarioMd === 'string') {
        await fs.writeFile(path.join(rootDir, 'references', 'glosario.md'), glosarioMd, 'utf8');
      }
      if (typeof robotikaMd === 'string') {
        await fs.writeFile(path.join(rootDir, 'references', 'estudio-comparativo-robotika.md'), robotikaMd, 'utf8');
      }
      const updated = await loadProjectGlossaries(rootDir);
      res.json({ ok: true, entryCount: updated.entries.length, hash: updated.hash });
    } catch (err) {
      res.status(500).json({ error: `No se pudieron guardar los glosarios: ${err.message}` });
    }
  });

  // Upload .elpx
  app.post('/api/projects/upload', upload.single('file'), async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: 'Debes seleccionar un archivo .elpx.' });
      }
      const originalName = req.file.originalname || 'proyecto.elpx';
      if (!originalName.toLowerCase().endsWith('.elpx')) {
        return res.status(400).json({
          error: 'Extensión no válida. Solo se admiten archivos .elpx de eXeLearning 4.0 o superior.'
        });
      }
      const translateAuthor = req.body?.translateAuthor === 'true';
      const project = await initProjectFromBuffer(req.file.buffer, originalName, { translateAuthor });
      res.json(projectSummary(project));
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Load built-in sample .elpx
  app.post('/api/projects/load-sample', async (_req, res) => {
    try {
      const samplePath = path.join(rootDir, 'samples', 'robotika-demo.elpx');
      const buffer = await fs.readFile(samplePath);
      const project = await initProjectFromBuffer(buffer, 'robotika-demo.elpx');
      res.json(projectSummary(project));
    } catch (err) {
      res.status(500).json({ error: `No se pudo cargar el .elpx de ejemplo: ${err.message}` });
    }
  });

  // Attach optional custom glossary (.md, .csv, .tsv, .json)
  app.post('/api/projects/:id/glossary', upload.single('glossary'), async (req, res) => {
    const project = projects.get(req.params.id);
    if (!project) return res.status(404).json({ error: 'Proyecto no encontrado.' });
    if (!req.file) return res.status(400).json({ error: 'No se recibió ningún archivo de glosario.' });
    try {
      const content = req.file.buffer.toString('utf8');
      project.customGlossary = { filename: req.file.originalname, content };
      const merged = await loadProjectGlossaries(rootDir, project.customGlossary);
      res.json({ ok: true, filename: req.file.originalname, totalTerms: merged.entries.length });
    } catch (err) {
      res.status(400).json({ error: `Glosario no válido: ${err.message}` });
    }
  });

  // Start translation job (API keys kept strictly in memory for this run, NEVER logged or saved)
  app.post('/api/projects/:id/translate', async (req, res) => {
    const project = projects.get(req.params.id);
    if (!project) return res.status(404).json({ error: 'Proyecto no encontrado.' });
    if (project.status === 'translating') {
      return res.status(409).json({ error: 'Ya hay una traducción en curso para este proyecto.' });
    }

    const body = req.body || {};
    const primaryEngine = body.primaryEngine || 'demo';
    const contrastEngine = body.contrastEngine || 'none';
    const register = body.register || 'educativo';
    const sourceLang = body.sourceLang || project.parsed.sourceLang || 'es';
    const useCache = body.useCache !== false;

    // Store ONLY non-secret config for reports
    project.translationConfig = {
      primaryEngine,
      contrastEngine,
      register,
      sourceLang,
      useCache
    };

    // Ephemeral in-memory credentials (cleared immediately after pipeline finishes)
    const primaryConfig = {
      apiKey: body.primaryApiKey || '',
      apiId: body.primaryApiId || '',
      model: body.primaryModel || '',
      endpoint: body.primaryEndpoint || '',
      contactEmail: body.contactEmail || ''
    };
    const contrastConfig = {
      apiKey: body.contrastApiKey || '',
      apiId: body.contrastApiId || '',
      model: body.contrastModel || '',
      endpoint: body.contrastEndpoint || '',
      contactEmail: body.contactEmail || ''
    };

    project.status = 'translating';
    project.error = null;
    project.exported = null;
    project.progress.completed = 0;
    for (const p of Object.values(project.progress.pages)) {
      p.completed = 0;
    }

    // Run synchronously if requested (helpful for tests) or asynchronously with SSE updates
    const runSync = body.sync === true;

    const executeJob = async () => {
      try {
        await cache.load();
        const glossary = await loadProjectGlossaries(rootDir, project.customGlossary);
        const stats = await translateSegmentsPipeline({
          segments: project.segments,
          glossary,
          cache,
          config: {
            sourceLang,
            register,
            primaryEngine,
            primaryConfig,
            contrastEngine,
            contrastConfig,
            useCache
          },
          onProgress: (ev) => {
            project.progress.completed = ev.completed;
            project.progress.total = ev.total;
            if (project.progress.pages[ev.pageId]) {
              project.progress.pages[ev.pageId].completed = ev.pageCompleted;
              project.progress.pages[ev.pageId].total = ev.pageTotal;
            }
            broadcastProgress(project, { type: 'progress', progress: project.progress });
          }
        });
        project.pipelineStats = stats;
        project.status = 'translated';
        broadcastProgress(project, { type: 'done', stats, progress: project.progress });
      } catch (err) {
        project.status = 'error';
        project.error = err.message;
        broadcastProgress(project, { type: 'error', error: err.message });
      } finally {
        // Explicitly wipe credentials from memory
        primaryConfig.apiKey = '';
        primaryConfig.apiId = '';
        contrastConfig.apiKey = '';
        contrastConfig.apiId = '';
      }
    };

    if (runSync) {
      await executeJob();
      if (project.status === 'error') {
        return res.status(500).json({ error: project.error });
      }
      return res.json({
        status: project.status,
        stats: project.pipelineStats,
        progress: project.progress
      });
    }

    res.json({ status: 'translating', progress: project.progress });
    setImmediate(executeJob);
  });

  // Real-time SSE progress stream
  app.get('/api/projects/:id/progress', (req, res) => {
    const project = projects.get(req.params.id);
    if (!project) return res.status(404).json({ error: 'Proyecto no encontrado.' });

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    project.sseClients.add(res);
    res.write(
      `data: ${JSON.stringify({
        type: project.status === 'translated' ? 'done' : project.status === 'error' ? 'error' : 'progress',
        status: project.status,
        error: project.error,
        stats: project.pipelineStats,
        progress: project.progress
      })}\n\n`
    );

    req.on('close', () => {
      project.sseClients.delete(res);
    });
  });

  // Polling status endpoint
  app.get('/api/projects/:id/status', (req, res) => {
    const project = projects.get(req.params.id);
    if (!project) return res.status(404).json({ error: 'Proyecto no encontrado.' });
    res.json({
      status: project.status,
      error: project.error,
      stats: project.pipelineStats,
      progress: project.progress
    });
  });

  // Get segments for side-by-side preview & manual editing
  app.get('/api/projects/:id/segments', (req, res) => {
    const project = projects.get(req.params.id);
    if (!project) return res.status(404).json({ error: 'Proyecto no encontrado.' });
    const pageFilter = req.query.pageId;
    const onlyReview = req.query.review === 'true';

    let list = project.segments;
    if (pageFilter && pageFilter !== 'all') {
      list = list.filter((s) => s.pageId === pageFilter);
    }
    if (onlyReview) {
      list = list.filter((s) => s.qa?.needsReview);
    }
    res.json({ segments: list });
  });

  // Manual edit of any segment before exporting
  app.patch('/api/projects/:id/segments/:segId', async (req, res) => {
    const project = projects.get(req.params.id);
    if (!project) return res.status(404).json({ error: 'Proyecto no encontrado.' });

    const seg = project.segments.find((s) => s.id === req.params.segId);
    if (!seg) return res.status(404).json({ error: 'Segmento no encontrado.' });

    const newText = req.body?.translatedText;
    if (typeof newText !== 'string') {
      return res.status(400).json({ error: 'El campo translatedText es obligatorio.' });
    }

    const glossary = await loadProjectGlossaries(rootDir, project.customGlossary);
    const matchedTerms = findMatchingGlossaryTerms(seg.sourceText, glossary);
    seg.translatedText = newText;
    seg.manuallyEdited = true;
    seg.qa = evaluateQualitySixPoints({
      sourceText: seg.sourceText,
      translatedText: newText,
      matchedTerms,
      protectedBrands: glossary.protectedBrands,
      engineConfidence: 0.98,
      discrepancy: null,
      isFallback: false
    });
    project.exported = null; // Invalidate previous export so changes are reflected

    res.json({ segment: seg });
  });

  // Build final .elpx, validate integrity before/after, and generate both reports
  app.post('/api/projects/:id/export', async (req, res) => {
    const project = projects.get(req.params.id);
    if (!project) return res.status(404).json({ error: 'Proyecto no encontrado.' });

    try {
      const modifiedFiles = project.parsed.buildModifiedFilesMap(project.segments);
      const translatedBuffer = await repackElpx(project.unpacked, modifiedFiles);
      const validation = await validateElpxIntegrity(project.originalBuffer, translatedBuffer);

      const base = project.filename.replace(/\.elpx$/i, '');
      const outputFilename = `${base}-eu.elpx`;

      const translationReportMd = generateTranslationReport({
        filename: project.filename,
        sourceLang: project.translationConfig?.sourceLang || project.parsed.sourceLang,
        register: project.translationConfig?.register || 'educativo',
        primaryEngine: project.translationConfig?.primaryEngine || 'demo',
        contrastEngine: project.translationConfig?.contrastEngine || 'none',
        segments: project.segments,
        pipelineStats: project.pipelineStats || {}
      });

      const integrityReportMd = generateIntegrityReport({
        filename: project.filename,
        outputFilename,
        validation
      });

      project.exported = {
        outputFilename,
        buffer: translatedBuffer,
        validation,
        translationReportMd,
        integrityReportMd
      };

      res.json({
        ok: true,
        outputFilename,
        sizeBytes: translatedBuffer.length,
        validation,
        translationReportMd,
        integrityReportMd
      });
    } catch (err) {
      res.status(500).json({ error: `Error al generar el paquete .elpx traducido: ${err.message}` });
    }
  });

  app.get('/api/projects/:id/download/elpx', (req, res) => {
    const project = projects.get(req.params.id);
    if (!project?.exported) return res.status(404).json({ error: 'Primero genera la exportación del proyecto.' });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${project.exported.outputFilename}"`);
    res.send(project.exported.buffer);
  });

  app.get('/api/projects/:id/download/informe-traduccion', (req, res) => {
    const project = projects.get(req.params.id);
    if (!project?.exported) return res.status(404).json({ error: 'Primero genera la exportación del proyecto.' });
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="informe-traduccion.md"');
    res.send(project.exported.translationReportMd);
  });

  app.get('/api/projects/:id/download/informe-integridad', (req, res) => {
    const project = projects.get(req.params.id);
    if (!project?.exported) return res.status(404).json({ error: 'Primero genera la exportación del proyecto.' });
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="informe-integridad.md"');
    res.send(project.exported.integrityReportMd);
  });

  app.delete('/api/cache', async (_req, res) => {
    await cache.load();
    await cache.clear();
    res.json({ ok: true, cacheEntries: 0 });
  });

  // Multer & global error handler
  app.use((err, _req, res, _next) => {
    if (err?.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({
        error: `El archivo supera el límite máximo permitido (${MAX_UPLOAD_MB} MB).`
      });
    }
    res.status(500).json({ error: err?.message || 'Error interno del servidor.' });
  });

  return app;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '127.0.0.1';
  const app = createApp();
  app.listen(port, host, () => {
    console.log(`eXeLearning .elpx → Euskara Batua (skill euskaraz v2.0) ejecutándose en http://${host}:${port}`);
  });
}
