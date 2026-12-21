/**
 * Generates informe-traduccion.md (ALWAYS delivered separately, NEVER embedded inside the .elpx).
 * Covers:
 * - 6-point QA summary (skill euskaraz v2.0, section 6)
 * - Dudas terminológicas
 * - Propuestas propias
 * - Discrepancias entre fuentes / motores
 * - Fragmentos de baja confianza para revisión manual
 */
export function generateTranslationReport({
  filename,
  sourceLang = 'es',
  register = 'educativo',
  primaryEngine = 'demo',
  contrastEngine = 'none',
  segments = [],
  pipelineStats = {}
}) {
  const now = new Date().toISOString();
  const total = segments.length;
  const translated = segments.filter((s) => typeof s.translatedText === 'string').length;
  const manuallyEdited = segments.filter((s) => s.manuallyEdited).length;
  const lowConfidence = segments.filter((s) => s.qa?.needsReview);
  const discrepancies = segments.filter((s) => s.discrepancy?.significant);

  const avgConfidence =
    total > 0
      ? (segments.reduce((acc, s) => acc + (s.qa?.confidence ?? 1), 0) / total).toFixed(2)
      : '1.00';

  const qaCounts = {
    fluidez: 0,
    normativa: 0,
    orden_sintaxis: 0,
    coherencia_terminologica: 0,
    integridad_estructural: 0,
    confianza_revision: 0
  };
  for (const seg of segments) {
    const c = seg.qa?.checks || {};
    for (const k of Object.keys(qaCounts)) {
      if (c[k] !== false) qaCounts[k]++;
    }
  }

  const doubts = [];
  const ownProposals = [];
  for (const seg of segments) {
    for (const d of seg.qa?.doubts || []) {
      doubts.push({
        pageName: seg.pageName,
        ideviceType: seg.ideviceType,
        location: seg.location,
        ...d
      });
    }
    for (const p of seg.qa?.ownProposals || []) {
      ownProposals.push({
        pageName: seg.pageName,
        ideviceType: seg.ideviceType,
        location: seg.location,
        ...p
      });
    }
  }

  const lines = [
    '# Informe de traducción al euskara batua (`skill: euskaraz v2.0`)',
    '',
    '> **Nota de integridad**: Este informe se entrega siempre aparte. Ninguna nota, duda ni comentario se incluye dentro del archivo `.elpx` final.',
    '',
    '## 1. Resumen general',
    `- **Archivo origen**: \`${filename}\``,
    `- **Fecha de generación**: ${now}`,
    `- **Idioma de origen → destino**: \`${sourceLang}\` → \`eu\` (euskara batua)`,
    `- **Registro aplicado**: \`${register}\``,
    `- **Motor principal (borrador)**: \`${primaryEngine}\``,
    `- **Motor de contraste**: \`${contrastEngine}\``,
    `- **Segmentos totales**: ${total} (traducidos: ${translated}, editados manualmente: ${manuallyEdited})`,
    `- **Aciertos de caché local / memoria del proyecto**: ${pipelineStats.cacheHits ?? 0} caché / ${pipelineStats.tmHits ?? 0} memoria de traducción`,
    `- **Confianza media**: ${avgConfidence} / 1.00`,
    `- **Segmentos marcados para revisión manual**: ${lowConfidence.length}`,
    '',
    '## 2. Control de calidad (6 puntos de la sección 6 de `SKILL.md`)',
    '| Criterio | Segmentos conformes | Porcentaje |',
    '|---|---|---|',
    `| 1. Fluidez y naturalidad | ${qaCounts.fluidez} / ${total} | ${pct(qaCounts.fluidez, total)} |`,
    `| 2. Normativa (Hiztegi Batua, EGLU) | ${qaCounts.normativa} / ${total} | ${pct(qaCounts.normativa, total)} |`,
    `| 3. Orden de palabras sin calcos (SOV) | ${qaCounts.orden_sintaxis} / ${total} | ${pct(qaCounts.orden_sintaxis, total)} |`,
    `| 4. Coherencia terminológica | ${qaCounts.coherencia_terminologica} / ${total} | ${pct(qaCounts.coherencia_terminologica, total)} |`,
    `| 5. Integridad estructural (marcadores/marcas) | ${qaCounts.integridad_estructural} / ${total} | ${pct(qaCounts.integridad_estructural, total)} |`,
    `| 6. Alta confianza (sin revisión pendiente) | ${qaCounts.confianza_revision} / ${total} | ${pct(qaCounts.confianza_revision, total)} |`,
    '',
    '## 3. Dudas terminológicas y decisiones de unificación',
    ''
  ];

  if (doubts.length === 0) {
    lines.push('No se han detectado dudas terminológicas pendientes.');
  } else {
    lines.push('| Página | Término origen | Forma adoptada (eu) | Fuente | Observación |');
    lines.push('|---|---|---|---|---|');
    const seen = new Set();
    for (const d of doubts) {
      const dedupKey = `${d.pageName}|${d.sourceTerm}|${d.reason}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      lines.push(
        `| ${esc(d.pageName)} | ${esc(d.sourceTerm)} | **${esc(d.expectedEu)}** | ${esc(d.sourceRef)} | ${esc(d.reason)} |`
      );
    }
  }

  lines.push('', '## 4. Propuestas propias', '');
  if (ownProposals.length === 0) {
    lines.push('No se han requerido propuestas propias fuera de Euskalterm, glosarios sectoriales o diccionarios de referencia.');
  } else {
    lines.push('| Página | Ubicación | Origen | Propuesta | Motivo |');
    lines.push('|---|---|---|---|---|');
    for (const p of ownProposals) {
      lines.push(`| ${esc(p.pageName)} | \`${esc(p.location)}\` | ${esc(p.source)} | ${esc(p.proposedEu)} | ${esc(p.reason)} |`);
    }
  }

  lines.push('', '## 5. Discrepancias entre fuentes / motores', '');
  if (discrepancies.length === 0) {
    lines.push('No se han registrado discrepancias significativas entre motores.');
  } else {
    for (const seg of discrepancies) {
      const d = seg.discrepancy;
      lines.push(
        `### ${seg.pageName} — \`${seg.location}\` (similitud: ${d.similarity})`,
        `- **Original**: ${seg.sourceText}`,
        `- **Borrador (${d.primaryEngine})**: ${d.primaryText}`,
        `- **Contraste (${d.contrastEngine})**: ${d.contrastText}`,
        `- **Traducción final aplicada**: ${seg.translatedText}`,
        `- **Decisión**: ${d.decision}`,
        ''
      );
    }
  }

  lines.push('', '## 6. Fragmentos de baja confianza para revisión manual', '');
  if (lowConfidence.length === 0) {
    lines.push('Todos los segmentos han superado el umbral de confianza sin incidencias pendientes.');
  } else {
    for (const seg of lowConfidence) {
      const reasons = (seg.qa?.issues || []).map((i) => `[${i.point}] ${i.message}`).join(' · ');
      lines.push(
        `### ${seg.pageName} (\`${seg.ideviceType}\` — \`${seg.location}\`)`,
        `- **Confianza**: ${seg.qa?.confidence ?? 'N/A'}${seg.manuallyEdited ? ' *(editado manualmente)*' : ''}`,
        `- **Original**: ${seg.sourceText}`,
        `- **Traducción actual**: ${seg.translatedText}`,
        `- **Motivos de revisión**: ${reasons || 'Confianza por debajo del umbral o discrepancia entre motores.'}`,
        ''
      );
    }
  }

  return lines.join('\n') + '\n';
}

function pct(part, total) {
  if (!total) return '100.0%';
  return `${((part / total) * 100).toFixed(1)}%`;
}

function esc(val) {
  return String(val || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}
