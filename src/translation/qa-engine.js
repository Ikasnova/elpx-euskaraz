/**
 * Skill euskaraz v2.0 Quality Assurance (6-point control), post-editing,
 * structural placeholder verification, and discrepancy analysis.
 */

const CALQUE_PATTERNS = [
  {
    regex: /\baktuadore(a|ak|en|ek)?\b/gi,
    suggestion: 'eragingailu',
    reason: 'Préstamo innecesario (*aktuadore*); Euskalterm y Elhuyar ZT recomiendan *eragingailu*.'
  },
  {
    regex: /\bmikrokontroladore(a|ak|en|ek)?\b/gi,
    suggestion: 'mikrokontrolagailu',
    reason: 'Forma no normalizada (*mikrokontroladore*); usar *mikrokontrolagailu* (Euskalterm).'
  },
  {
    regex: /\bservomotor(ra|rak|ren|rek)?\b/gi,
    suggestion: 'serbomotor',
    reason: 'Adaptación ortográfica según Hiztegi Batua: *serbomotor* (con b).'
  },
  {
    regex: /\brobotika hezitzaile(a|ak|aren)?\b/gi,
    suggestion: 'hezkuntza-robotika',
    reason: 'Variante no preferente frente al estándar institucional *hezkuntza-robotika* (Adimengunea / Euskalterm).'
  },
  {
    regex: /\bikaskuntzako ingurune(a|an)?\b/gi,
    suggestion: 'ikaskuntza-ingurune',
    reason: 'Calco compuesto "X de Y"; en euskera corresponde composición *ikaskuntza-ingurunea*.'
  },
  {
    regex: /\bdirekzional(a|ak)?\b/gi,
    suggestion: 'norabide-',
    reason: 'Calco del castellano (*direkzional*); preferir composición *norabide-botoi*.'
  }
];

const PLACEHOLDER_REGEX = /\[\[(?:\/?T\d+|V\d+|CODE_\d+|MATH_\d+|URL_\d+)\]\]/g;

export function extractPlaceholders(text) {
  return String(text || '').match(PLACEHOLDER_REGEX) || [];
}

/**
 * Normalize tokens for similarity comparison between primary and contrast engines
 */
export function computeTokenSimilarity(a, b) {
  const norm = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(PLACEHOLDER_REGEX, ' ')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter(Boolean);

  const tokensA = norm(a);
  const tokensB = norm(b);
  if (!tokensA.length && !tokensB.length) return 1;
  if (!tokensA.length || !tokensB.length) return 0;

  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection++;
  }
  return intersection / (setA.size + setB.size - intersection);
}

/**
 * Deterministic post-editing enforcing skill euskaraz v2.0 rules:
 * - Official Basque acronyms (IA -> AA, UE -> EB) when present in source
 * - Exact brand casing restoration (Scratch, Arduino, LEGO, micro:bit, Bee-Bot...)
 * - Fixes known robotics/edtech barbarisms according to comparative study
 */
export function applyEuskarazPostEdit(sourceText, translatedText, glossary) {
  let out = String(translatedText || '');
  const appliedFixes = [];

  // 1. Apply official acronym replacements if source contained the Spanish acronym
  for (const [esAcronym, info] of Object.entries(glossary?.acronyms || {})) {
    const srcRx = new RegExp(`(?<![\\p{L}\\p{N}])${esAcronym}(?![\\p{L}\\p{N}])`, 'u');
    if (srcRx.test(sourceText)) {
      const targetRx = new RegExp(`(?<![\\p{L}\\p{N}])${esAcronym}(?![\\p{L}\\p{N}])`, 'gu');
      if (targetRx.test(out)) {
        out = out.replace(targetRx, info.eu);
        appliedFixes.push(`Sigla oficial aplicada: ${esAcronym} → ${info.eu} (${info.source})`);
      }
    }
  }

  // 2. Restore exact brand casing if present in source
  for (const brand of glossary?.protectedBrands || []) {
    const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const srcRx = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'u');
    if (srcRx.test(sourceText)) {
      const ciRx = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'giu');
      out = out.replace(ciRx, brand);
    }
  }

  // 3. Auto-fix obvious non-standard robotics variants if comparative study defines an adopted form
  if (/\bservomotor(ra|rak|ren|rek)?\b/i.test(out)) {
    out = out.replace(/\bservomotor(ra|rak|ren|rek)?\b/gi, (_, suffix = '') => `serbomotor${suffix}`);
    appliedFixes.push('Corrección normativa: servomotor → serbomotor (Hiztegi Batua).');
  }
  if (/\baktuadore(a|ak|en|ek)?\b/i.test(out)) {
    out = out.replace(/\baktuadore(a|ak|en|ek)?\b/gi, (_, suffix = '') => `eragingailu${suffix}`);
    appliedFixes.push('Corrección terminológica: aktuadore → eragingailu (Euskalterm).');
  }
  if (/\bmikrokontroladore(a|ak|en|ek)?\b/i.test(out)) {
    out = out.replace(/\bmikrokontroladore(a|ak|en|ek)?\b/gi, (_, suffix = '') => `mikrokontrolagailu${suffix}`);
    appliedFixes.push('Corrección terminológica: mikrokontroladore → mikrokontrolagailu (Euskalterm).');
  }
  if (/\brobotika hezitzaile(a|ak|aren)?\b/i.test(out)) {
    out = out.replace(/\brobotika hezitzaile(a|ak|aren)?\b/gi, (_, suffix = '') => `hezkuntza-robotik${suffix || 'a'}`);
    appliedFixes.push('Unificación estudio comparativo: robotika hezitzaile → hezkuntza-robotika (Adimengunea).');
  }
  if (/\brobot hezitzaile(a|ak|aren)?\b/i.test(out)) {
    out = out.replace(/\brobot hezitzaile(a|ak|aren)?\b/gi, (_, suffix = '') => `hezkuntza-robot${suffix || 'a'}`);
    appliedFixes.push('Unificación estudio comparativo: robot hezitzaile → hezkuntza-robot (Adimengunea).');
  }

  return { text: out, appliedFixes };
}

/**
 * Evaluate all 6 quality control points from Section 6 of SKILL.md:
 * 1. Fluidez y naturalidad
 * 2. Normativa (Hiztegi Batua, EGLU)
 * 3. Orden de palabras sin calcos
 * 4. Coherencia terminológica
 * 5. Integridad estructural
 * 6. Confianza / revisión manual
 */
export function evaluateQualitySixPoints({
  sourceText,
  translatedText,
  matchedTerms = [],
  protectedBrands = [],
  engineConfidence = 0.85,
  discrepancy = null,
  isFallback = false
}) {
  const issues = [];
  const doubts = [];
  const ownProposals = [];

  const srcPlaceholders = extractPlaceholders(sourceText);
  const dstPlaceholders = extractPlaceholders(translatedText);

  // 5. Integridad estructural (placeholders & brands)
  let structuralOk = srcPlaceholders.length === dstPlaceholders.length;
  if (structuralOk) {
    const srcSorted = [...srcPlaceholders].sort();
    const dstSorted = [...dstPlaceholders].sort();
    structuralOk = srcSorted.every((p, idx) => p === dstSorted[idx]);
  }
  if (!structuralOk) {
    issues.push({
      point: 'integridad_estructural',
      severity: 'high',
      message: `Marcadores inline alterados (esperados: ${srcPlaceholders.join(', ') || 'ninguno'}; obtenidos: ${dstPlaceholders.join(', ') || 'ninguno'}).`
    });
  }

  for (const brand of protectedBrands) {
    const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rx = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'u');
    if (rx.test(sourceText) && !rx.test(translatedText)) {
      structuralOk = false;
      issues.push({
        point: 'integridad_estructural',
        severity: 'high',
        message: `La marca protegida "${brand}" falta o fue modificada en la traducción.`
      });
    }
  }

  // 2 & 3. Normativa + Orden de palabras / calcos
  let normativeOk = true;
  let syntaxOk = true;
  for (const rule of CALQUE_PATTERNS) {
    if (rule.regex.test(translatedText)) {
      if (rule.reason.includes('Calco')) {
        syntaxOk = false;
        issues.push({ point: 'orden_sintaxis', severity: 'medium', message: rule.reason });
      } else {
        normativeOk = false;
        issues.push({ point: 'normativa', severity: 'medium', message: rule.reason });
      }
    }
  }

  // Detect obvious Spanish-order negation calque ("ez da ... joan" vs missing auxiliary or untranslated Spanish stop words)
  const cleanSrc = sourceText.replace(PLACEHOLDER_REGEX, '').trim();
  const cleanDst = translatedText.replace(PLACEHOLDER_REGEX, '').trim();
  const spanishStopwordHits = (cleanDst.match(/\b(los|las|para|mediante|sobre|mientras|siguiente|siguientes|correcto|incorrecto|verdadero|falso)\b/gi) || []).length;

  let fluencyOk = true;
  if (cleanSrc.length > 18 && cleanSrc.toLowerCase() === cleanDst.toLowerCase()) {
    fluencyOk = false;
    issues.push({
      point: 'fluidez',
      severity: 'high',
      message: 'El segmento parece permanecer sin traducir al euskera.'
    });
  } else if (spanishStopwordHits >= 2 || isFallback) {
    fluencyOk = false;
    issues.push({
      point: 'fluidez',
      severity: 'medium',
      message: 'Posibles restos léxicos del castellano o traducción parcial; revisar naturalidad en euskara batua.'
    });
  }

  // 4. Coherencia terminológica (verify glossary root appears in target)
  let terminologyOk = true;
  for (const term of matchedTerms) {
    // Compare root stem (first 65% of target words) to allow Basque declensions (-a, -ak, -en, -ekin, -ko...)
    const keyParts = term.target
      .toLowerCase()
      .split(/[\s-]+/)
      .filter((w) => w.length >= 4);

    if (keyParts.length > 0) {
      const dstLower = cleanDst.toLowerCase();
      const allPresent = keyParts.every((part) => {
        const stem = part.length > 5 ? part.slice(0, part.length - 2) : part.slice(0, Math.max(3, part.length - 1));
        return dstLower.includes(stem);
      });
      if (!allPresent) {
        terminologyOk = false;
        doubts.push({
          sourceTerm: term.source,
          expectedEu: term.target,
          sourceRef: term.sourceRef,
          reason: `El término del glosario "${term.source}" → "${term.target}" (${term.sourceRef}) podría no haberse aplicado con exactitud.`
        });
      }
    }

    if (term.variants) {
      // Informative record if comparative study documents competing Basque portal variants
      doubts.push({
        sourceTerm: term.source,
        expectedEu: term.target,
        sourceRef: term.sourceRef,
        reason: `Unificado según estudio comparativo (${term.sourceRef}); variantes descartadas: ${term.variants}.`,
        severity: 'info'
      });
    }
  }

  // Flag potential own proposal when technical terms in fallback mode have no glossary match
  if (isFallback && matchedTerms.length === 0 && cleanSrc.split(/\s+/).length >= 3) {
    ownProposals.push({
      source: cleanSrc.slice(0, 120),
      proposedEu: cleanDst.slice(0, 120),
      reason: 'Segmento sin cobertura directa en glosarios oficiales (propuesta automática de baja confianza).'
    });
  }

  // 6. Confianza y decisión de revisión manual
  let confidence = engineConfidence;
  if (!structuralOk) confidence = Math.min(confidence, 0.4);
  if (!fluencyOk) confidence = Math.min(confidence, 0.55);
  if (!normativeOk || !syntaxOk) confidence = Math.min(confidence, 0.72);
  if (!terminologyOk) confidence = Math.min(confidence, 0.74);
  if (discrepancy && discrepancy.similarity < 0.7) {
    confidence = Math.min(confidence, 0.75);
  }
  confidence = Math.max(0, Math.min(1, Number(confidence.toFixed(2))));

  const needsReview =
    confidence < 0.78 ||
    !structuralOk ||
    !fluencyOk ||
    !normativeOk ||
    !syntaxOk ||
    !terminologyOk ||
    Boolean(discrepancy && discrepancy.significant);

  return {
    confidence,
    needsReview,
    checks: {
      fluidez: fluencyOk,
      normativa: normativeOk,
      orden_sintaxis: syntaxOk,
      coherencia_terminologica: terminologyOk,
      integridad_estructural: structuralOk,
      confianza_revision: !needsReview
    },
    issues,
    doubts,
    ownProposals
  };
}
