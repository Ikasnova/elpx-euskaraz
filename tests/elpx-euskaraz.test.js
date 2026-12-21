import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

import { createSampleElpxBuffer } from '../scripts/create-sample-elpx.js';
import { unpackElpx, repackElpx } from '../src/elpx/zip-handler.js';
import { inspectAndParseElpx } from '../src/elpx/xml-parser.js';
import { validateElpxIntegrity } from '../src/elpx/validator.js';
import { loadProjectGlossaries } from '../src/translation/glossary-loader.js';
import { TranslationCache } from '../src/translation/cache.js';
import { translateSegmentsPipeline } from '../src/translation/pipeline.js';
import { generateTranslationReport } from '../src/reports/translation-report.js';
import { generateIntegrityReport } from '../src/reports/integrity-report.js';
import { createApp } from '../src/server.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

test('1. Validación de versión y rechazo claro de formatos incompatibles (.elp 2.x, eXe < 4.0, ZIP inválido)', async () => {
  // Invalid ZIP
  await assert.rejects(
    () => unpackElpx(Buffer.from('no-soy-un-zip')),
    /ZIP\/\.elpx válido/i
  );

  // Legacy eXeLearning 2.x .elp (contentv3.xml)
  const legacyZip = new JSZip();
  legacyZip.file('contentv3.xml', '<instance></instance>');
  const legacyBuf = await legacyZip.generateAsync({ type: 'nodebuffer' });
  const unpackedLegacy = await unpackElpx(legacyBuf);
  assert.throws(
    () => inspectAndParseElpx(unpackedLegacy),
    /eXeLearning 2\.x.*4\.0 o superior/i
  );

  // eXeLearning 3.x ODE package (pp_exelearning_version < 4)
  const v3Zip = new JSZip();
  v3Zip.file(
    'content.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
    <ode xmlns="http://www.intef.es/xsd/ode" version="2.0">
      <odeProperties><odeProperty><key>pp_exelearning_version</key><value>3.2.0</value></odeProperty></odeProperties>
      <odeNavStructures></odeNavStructures>
    </ode>`
  );
  const v3Buf = await v3Zip.generateAsync({ type: 'nodebuffer' });
  const unpackedV3 = await unpackElpx(v3Buf);
  assert.throws(
    () => inspectAndParseElpx(unpackedV3),
    /Versión de eXeLearning no soportada.*4\.0 o superior/i
  );
});

test('2. Traducción completa .elpx 4.0+: hashes idénticos de imágenes/CSS/JS, árbol de páginas idéntico y XML/HTML/JSON válidos', async () => {
  const sampleBuffer = await createSampleElpxBuffer();
  const unpacked = await unpackElpx(sampleBuffer);
  const parsed = inspectAndParseElpx(unpacked);

  assert.equal(parsed.pages.length, 4, 'Debe detectar exactamente 4 páginas');
  assert.equal(parsed.sourceLang, 'es');
  assert.ok(parsed.segments.length > 40, 'Debe extraer segmentos de metadatos, páginas, htmlView y jsonProperties');

  const glossary = await loadProjectGlossaries(ROOT_DIR);
  assert.ok(glossary.entries.length >= 40, 'Debe cargar glosario.md y estudio-comparativo-robotika.md');

  const tmpCache = path.join(os.tmpdir(), `elpx-cache-${Date.now()}.json`);
  const cache = new TranslationCache(tmpCache);
  await cache.load();

  const stats = await translateSegmentsPipeline({
    segments: parsed.segments,
    glossary,
    cache,
    config: {
      sourceLang: 'es',
      register: 'educativo',
      primaryEngine: 'demo',
      contrastEngine: 'demo', // triggers discrepancy detection on hezkuntza-robotika vs robotika hezitzailea
      useCache: true
    }
  });

  assert.equal(stats.completed, parsed.segments.length);

  // Repack losslessly
  const modifiedFiles = parsed.buildModifiedFilesMap(parsed.segments);
  const translatedBuffer = await repackElpx(unpacked, modifiedFiles);

  // Full integrity validation BEFORE vs AFTER
  const validation = await validateElpxIntegrity(sampleBuffer, translatedBuffer);
  assert.equal(validation.valid, true, `Errores de integridad inesperados: ${validation.errors.join(' | ')}`);
  assert.deepEqual(validation.modifiedFiles, ['content.xml'], 'Solo content.xml debe modificarse');

  // Verify exact SHA-256 hashes of images, PDF, CSS, JS, DTD, theme config
  const mustBeIdentical = [
    'content.dtd',
    'screenshot.png',
    'content/resources/robot.png',
    'content/resources/guia.pdf',
    'theme/config.xml',
    'theme/style.css',
    'libs/exe_effects.js'
  ];
  for (const filePath of mustBeIdentical) {
    const check = validation.hashChecks.find((h) => h.path === filePath);
    assert.ok(check, `Falta comprobación SHA-256 para ${filePath}`);
    assert.equal(check.identical, true, `El hash SHA-256 de ${filePath} cambió`);
    assert.equal(check.beforeHash, check.afterHash);
  }

  // Verify ZIP compression preserved (STORE for PNG, DEFLATE for XML/CSS)
  const pngCheck = validation.hashChecks.find((h) => h.path === 'content/resources/robot.png');
  assert.equal(pngCheck.compression, 'STORE');

  // Verify XML opens cleanly and contains expected Basque translations, preserved brands/code/formula/URLs, and pp_lang="eu"
  const afterUnpacked = await unpackElpx(translatedBuffer);
  const afterXml = afterUnpacked.fileMap.get('content.xml').buffer.toString('utf8');

  assert.match(afterXml, /<key>pp_lang<\/key>\s*<value>eu<\/value>/, 'pp_lang debe actualizarse a eu');
  assert.match(afterXml, /Hezkuntza-robotika eta pentsamendu konputazionala/, 'Título traducido al euskera');
  assert.match(afterXml, /Ane Etxebarria/, 'El autor personal se mantiene intacto por defecto');
  assert.match(afterXml, /adimen artifiziala \(AA\)/, 'Sigla oficial IA -> AA aplicada');
  assert.match(afterXml, /<strong>Arduino<\/strong>/, 'Marca Arduino y etiqueta <strong> intactas');
  assert.match(afterXml, /<strong>micro:bit<\/strong>/, 'Marca micro:bit intacta');
  assert.match(afterXml, /<strong>Scratch<\/strong>/, 'Marca Scratch intacta');
  assert.match(afterXml, /<strong>LEGO<\/strong>/, 'Marca LEGO intacta');
  assert.match(afterXml, /<strong>Bee-Bot<\/strong>/, 'Marca Bee-Bot intacta');
  assert.match(afterXml, /<code>digitalWrite\(LED_BUILTIN, HIGH\)<\/code>/, 'Código intacto');
  assert.match(afterXml, /\$\$v = \\frac\{d\}\{t\}\$\$/, 'Fórmula LaTeX intacta');
  assert.match(afterXml, /href="https:\/\/adimengunea\.hezkuntza\.net"/, 'URL intacta');
  assert.match(afterXml, /alt="Lauki-sareko alfonbra baten gaineko hezkuntza-robot programagarria"/, 'Atributo alt traducido');
  assert.match(afterXml, /placeholder="Idatzi sentsore edo eragingailu baten izena"/, 'Atributo placeholder traducido');
  assert.match(afterXml, /aria-label="Sentsoreen eta eragingailuen zerrenda iragazi"/, 'Atributo aria-label traducido');
  assert.ok(!afterXml.includes('informe-traduccion') && !afterXml.includes('Discrepancia detectada'), 'Nunca se inyectan notas en el .elpx');

  // Verify separate reports
  const transReport = generateTranslationReport({
    filename: 'robotika-demo.elpx',
    primaryEngine: 'demo',
    contrastEngine: 'demo',
    segments: parsed.segments,
    pipelineStats: stats
  });
  const integReport = generateIntegrityReport({
    filename: 'robotika-demo.elpx',
    outputFilename: 'robotika-demo-eu.elpx',
    validation
  });

  assert.match(transReport, /Control de calidad \(6 puntos/);
  assert.match(transReport, /Discrepancias entre fuentes \/ motores/);
  assert.match(transReport, /hezkuntza-robotika/);
  assert.match(integReport, /VÁLIDO — Integridad 100% preservada/);
  assert.match(integReport, /content\/resources\/robot\.png/);

  // Verify local cache reuse on second run (zero re-translations)
  const parsed2 = inspectAndParseElpx(unpacked);
  const stats2 = await translateSegmentsPipeline({
    segments: parsed2.segments,
    glossary,
    cache,
    config: {
      sourceLang: 'es',
      register: 'educativo',
      primaryEngine: 'demo',
      contrastEngine: 'demo',
      useCache: true
    }
  });
  assert.ok(stats2.cacheHits + stats2.tmHits >= parsed2.segments.length - 5, 'La segunda ejecución debe reutilizar la caché local');

  await fs.rm(tmpCache, { force: true });
});

test('3. Flujo API completo: carga, traducción, edición manual, exportación y descarga de .elpx e informes', async () => {
  const tmpCache = path.join(os.tmpdir(), `elpx-api-cache-${Date.now()}.json`);
  const app = createApp({ rootDir: ROOT_DIR, cachePath: tmpCache });

  const server = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Load sample .elpx
    const loadRes = await fetch(`${base}/api/projects/load-sample`, { method: 'POST' });
    assert.equal(loadRes.status, 200);
    const project = await loadRes.json();
    assert.equal(project.pages.length, 4);

    // 2. Translate synchronously
    const trRes = await fetch(`${base}/api/projects/${project.id}/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ primaryEngine: 'demo', contrastEngine: 'none', register: 'educativo', sync: true })
    });
    assert.equal(trRes.status, 200);

    // 3. Edit one segment manually
    const segRes = await fetch(`${base}/api/projects/${project.id}/segments`);
    const { segments } = await segRes.json();
    const titleSeg = segments.find((s) => s.id === 'meta_pp_title');
    assert.ok(titleSeg);

    const patchRes = await fetch(`${base}/api/projects/${project.id}/segments/${titleSeg.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ translatedText: 'Hezkuntza-robotika eta pentsamendu konputazionala (edizio manuala)' })
    });
    assert.equal(patchRes.status, 200);

    // 4. Export & validate
    const expRes = await fetch(`${base}/api/projects/${project.id}/export`, { method: 'POST' });
    assert.equal(expRes.status, 200);
    const expData = await expRes.json();
    assert.equal(expData.validation.valid, true);

    // 5. Download translated .elpx and verify manual edit + valid ZIP
    const dlElpx = await fetch(`${base}/api/projects/${project.id}/download/elpx`);
    assert.equal(dlElpx.status, 200);
    const outBuf = Buffer.from(await dlElpx.arrayBuffer());
    const unpackedOut = await unpackElpx(outBuf);
    const xmlOut = unpackedOut.fileMap.get('content.xml').buffer.toString('utf8');
    assert.match(xmlOut, /edizio manuala/);

    // 6. Download both separate reports
    const dlRep1 = await fetch(`${base}/api/projects/${project.id}/download/informe-traduccion`);
    const dlRep2 = await fetch(`${base}/api/projects/${project.id}/download/informe-integridad`);
    assert.equal(dlRep1.status, 200);
    assert.equal(dlRep2.status, 200);
    assert.match(await dlRep1.text(), /Informe de traducción/);
    assert.match(await dlRep2.text(), /Informe de integridad/);

    // 7. Verify frontend assets served cleanly (WCAG 2.1 AA HTML/CSS/JS)
    const htmlRes = await fetch(`${base}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /lang="es"/);
    assert.match(html, /Saltar al contenido principal/);
    assert.match(html, /role="progressbar"/);
  } finally {
    server.close();
    await fs.rm(tmpCache, { force: true });
  }
});

test('4. Protección de etiquetas inline ante marcadores dañados, glosario personalizado CSV y HTML externo', async () => {
  const { parseHtmlForTranslation, extractHtmlStructureMetrics } = await import('../src/elpx/html-segments.js');
  const { parseCustomGlossary } = await import('../src/translation/glossary-loader.js');
  const { evaluateQualitySixPoints } = await import('../src/translation/qa-engine.js');

  // Damaged marker must be caught by QA and must never corrupt HTML tags on reconstruction
  const origHtml = '<p>Usa <b>Arduino</b> y <a href="https://arduino.cc" class="ext">la guía</a>.</p>';
  const parsed = parseHtmlForTranslation(origHtml, { context: { prefix: 't' } });
  const blkSeg = parsed.segments.find((s) => s.kind === 'html-block');
  assert.ok(blkSeg.sourceText.includes('[[T0]]Arduino[[/T0]]'));

  const qaBad = evaluateQualitySixPoints({
    sourceText: blkSeg.sourceText,
    translatedText: 'Erabili Arduino eta gida.', // missing [[T0]] and [[T1]]
    protectedBrands: ['Arduino']
  });
  assert.equal(qaBad.checks.integridad_estructural, false);
  assert.equal(qaBad.needsReview, true);

  const rebuilt = parsed.applyTranslations(new Map([[blkSeg.id, 'Erabili Arduino eta gida.']]));
  assert.deepEqual(
    extractHtmlStructureMetrics(origHtml).skeleton,
    extractHtmlStructureMetrics(rebuilt).skeleton,
    'El DOM HTML debe mantenerse intacto aunque un motor corrompa los marcadores'
  );

  // Custom CSV glossary parsing
  const csvGloss = parseCustomGlossary('castellano,euskera,fuente\nplaca base,oinarrizko plaka,Euskalterm\n', 'mi-glosario.csv');
  assert.equal(csvGloss.entries.length, 1);
  assert.equal(csvGloss.entries[0].target, 'oinarrizko plaka');
});

test('5. Motor estático cliente (GitHub Pages): flujo completo sin servidor backend', async () => {
  const { createBrowserClient } = await import('../src/browser/browser-api.js');
  const sampleBuf = await createSampleElpxBuffer();
  const glosarioMd = await fs.readFile(path.join(ROOT_DIR, 'references', 'glosario.md'), 'utf8');
  const robotikaMd = await fs.readFile(path.join(ROOT_DIR, 'references', 'estudio-comparativo-robotika.md'), 'utf8');

  // Minimal in-memory localStorage + static-file fetch shim for browser-mode verification
  const memStore = new Map();
  const prevStorage = globalThis.localStorage;
  const prevFetch = globalThis.fetch;

  globalThis.localStorage = {
    getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
    setItem: (k, v) => memStore.set(k, String(v)),
    removeItem: (k) => memStore.delete(k)
  };
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.endsWith('glosario.md')) return new Response(glosarioMd, { status: 200 });
    if (u.endsWith('estudio-comparativo-robotika.md')) return new Response(robotikaMd, { status: 200 });
    if (u.endsWith('robotika-demo.elpx')) return new Response(sampleBuf, { status: 200 });
    return new Response('Not Found', { status: 404 });
  };

  try {
    const client = createBrowserClient();
    const health = await client.getHealth();
    assert.equal(health.mode, 'browser');

    const proj = await client.loadSampleElpx();
    assert.equal(proj.pages.length, 4);

    const tr = await client.translate({ primaryEngine: 'demo', contrastEngine: 'none', register: 'educativo' });
    assert.equal(tr.stats.completed, proj.totalSegments);

    const exp = await client.exportProject();
    assert.equal(exp.validation.valid, true);
    assert.ok(exp.downloadUrls.elpx.startsWith('blob:'));
    assert.match(exp.integrityReportMd, /VÁLIDO — Integridad 100% preservada/);
  } finally {
    globalThis.localStorage = prevStorage;
    globalThis.fetch = prevFetch;
  }
});

test('6. Motor gratuito sin API (MyMemory): mapeo de marcadores inline <b#>/<v#/> y post-edición euskaraz', async () => {
  const { runProviderTranslation } = await import('../src/translation/providers.js');
  const { applyEuskarazPostEdit } = await import('../src/translation/qa-engine.js');
  const glossary = await loadProjectGlossaries(ROOT_DIR);

  const prevFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const q = new URL(String(url)).searchParams.get('q');
    assert.equal(q, 'En este <b0>entorno de aprendizaje</b0> usamos <b1>Arduino</b1>.<v2/>');
    return new Response(
      JSON.stringify({
        responseStatus: 200,
        quotaFinished: false,
        responseData: {
          translatedText: '<b0>Ikaskuntza-ingurune</b0> honetan <b1>Arduino</b1> eta robot hezitzailea erabiltzen ditugu.<v2/>',
          match: 0.88
        }
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  try {
    const res = await runProviderTranslation(
      'free',
      'En este [[T0]]entorno de aprendizaje[[/T0]] usamos [[T1]]Arduino[[/T1]].[[V2]]',
      { sourceLang: 'es' },
      { glossary, protectedBrands: glossary.protectedBrands }
    );
    assert.equal(
      res.text,
      '[[T0]]Ikaskuntza-ingurune[[/T0]] honetan [[T1]]Arduino[[/T1]] eta robot hezitzailea erabiltzen ditugu.[[V2]]'
    );
    const post = applyEuskarazPostEdit('robot educativo', res.text, glossary);
    assert.match(post.text, /hezkuntza-robota/);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

