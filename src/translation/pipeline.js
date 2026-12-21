import { findMatchingGlossaryTerms } from './glossary-loader.js';
import { ProjectTranslationMemory } from './cache.js';
import { runProviderTranslation, isLlmProvider } from './providers.js';
import {
  applyEuskarazPostEdit,
  computeTokenSimilarity,
  evaluateQualitySixPoints
} from './qa-engine.js';

/**
 * Executes the 5-step skill "euskaraz" v2.0 translation pipeline over extracted segments:
 * 1. Primary draft (Itzuli or configured provider)
 * 2. Contrast with secondary engine (Elia or LLM) if enabled
 * 3. Mandatory glossary + robotics comparative study enforcement
 * 4. Morphosyntactic correction (SOV, auxiliaries, ergative, calques)
 * 5. 6-point Quality Assurance control
 */
export async function translateSegmentsPipeline({
  segments,
  glossary,
  cache,
  config,
  onProgress
}) {
  const {
    sourceLang = 'es',
    register = 'educativo',
    primaryEngine = 'demo',
    primaryConfig = {},
    contrastEngine = 'none',
    contrastConfig = {},
    useCache = true
  } = config;

  const tm = new ProjectTranslationMemory();
  const total = segments.length;

  // Group segments by pageId to emit accurate per-page progress
  const pageTotals = new Map();
  const pageDone = new Map();
  for (const seg of segments) {
    const pid = seg.pageId || '__meta__';
    pageTotals.set(pid, (pageTotals.get(pid) || 0) + 1);
    pageDone.set(pid, 0);
  }

  let completed = 0;
  let cacheHits = 0;
  let tmHits = 0;

  for (const seg of segments) {
    const pid = seg.pageId || '__meta__';
    const sourceText = seg.sourceText;

    // Skip empty or purely punctuation/placeholder strings
    const stripped = sourceText.replace(/\[\[(?:\/?T\d+|V\d+|CODE_\d+|MATH_\d+|URL_\d+)\]\]/g, '').trim();
    if (!stripped || /^[\d\s.,;:!?()[\]{}\-–—/+*=<>%$€#@&]+$/.test(stripped)) {
      seg.translatedText = sourceText;
      seg.qa = evaluateQualitySixPoints({
        sourceText,
        translatedText: sourceText,
        protectedBrands: glossary.protectedBrands,
        engineConfidence: 1.0
      });
      seg.meta = { source: 'untouched', cached: false };
      completed++;
      pageDone.set(pid, (pageDone.get(pid) || 0) + 1);
      onProgress?.({ completed, total, pageId: pid, pageName: seg.pageName, pageCompleted: pageDone.get(pid), pageTotal: pageTotals.get(pid) });
      continue;
    }

    const matchedTerms = findMatchingGlossaryTerms(sourceText, glossary);

    // 0a. Per-project Translation Memory (ensures 1 unique equivalent per repeated concept/sentence)
    const tmResult = tm.getExact(sourceText);
    if (tmResult) {
      tmHits++;
      seg.translatedText = preservePadding(sourceText, tmResult);
      seg.qa = evaluateQualitySixPoints({
        sourceText,
        translatedText: seg.translatedText,
        matchedTerms,
        protectedBrands: glossary.protectedBrands,
        engineConfidence: 0.95
      });
      seg.meta = { source: 'project-tm', cached: true, matchedTerms: matchedTerms.map((t) => `${t.source} → ${t.target}`) };
      completed++;
      pageDone.set(pid, (pageDone.get(pid) || 0) + 1);
      onProgress?.({ completed, total, pageId: pid, pageName: seg.pageName, pageCompleted: pageDone.get(pid), pageTotal: pageTotals.get(pid) });
      continue;
    }

    // 0b. Persistent local cache check
    const cacheKey = {
      text: sourceText,
      sourceLang,
      targetLang: 'eu',
      primaryEngine,
      contrastEngine,
      register,
      glossaryHash: glossary.hash
    };

    if (useCache && cache) {
      const cached = cache.get(cacheKey);
      if (cached && cached.translatedText) {
        cacheHits++;
        seg.translatedText = cached.translatedText;
        seg.draftText = cached.draftText;
        seg.contrastText = cached.contrastText;
        seg.discrepancy = cached.discrepancy || null;
        seg.qa = cached.qa;
        seg.meta = { ...(cached.meta || {}), cached: true };
        tm.rememberExact(sourceText, seg.translatedText);
        completed++;
        pageDone.set(pid, (pageDone.get(pid) || 0) + 1);
        onProgress?.({ completed, total, pageId: pid, pageName: seg.pageName, pageCompleted: pageDone.get(pid), pageTotal: pageTotals.get(pid) });
        continue;
      }
    }

    const promptCtx = {
      register,
      matchedTerms,
      protectedBrands: glossary.protectedBrands,
      glossary,
      context: {
        pageName: seg.pageName,
        ideviceType: seg.ideviceType,
        location: seg.location
      }
    };

    // STEP 1: Primary draft (Itzuli or configured primary provider)
    const primaryRes = await runProviderTranslation(
      primaryEngine,
      sourceText,
      { ...primaryConfig, sourceLang, variant: 'primary' },
      promptCtx
    );

    let chosenText = primaryRes.text;
    let engineConfidence = primaryRes.confidence ?? 0.85;
    let contrastText = null;
    let discrepancy = null;

    // STEP 2: Contrast with second engine (Elia or configured contrast provider)
    if (contrastEngine && contrastEngine !== 'none') {
      try {
        const contrastRes = await runProviderTranslation(
          contrastEngine,
          sourceText,
          { ...contrastConfig, sourceLang, variant: 'contrast' },
          promptCtx
        );
        contrastText = contrastRes.text;
        const similarity = computeTokenSimilarity(primaryRes.text, contrastText);
        const significant = similarity < 0.85 && primaryRes.text.trim() !== contrastText.trim();

        if (significant) {
          let decision = `Se mantiene borrador de ${primaryEngine} tras aplicar glosarios oficiales (Euskalterm/Adimengunea).`;

          // If either engine is an LLM, ask it to arbitrate strictly following SKILL.md v2.0
          const arbEngine = isLlmProvider(contrastEngine)
            ? { name: contrastEngine, cfg: contrastConfig }
            : isLlmProvider(primaryEngine)
              ? { name: primaryEngine, cfg: primaryConfig }
              : null;

          if (arbEngine) {
            const arbPrompt = [
              `Texto original (${sourceLang}): ${sourceText}`,
              `Opción A (${primaryEngine}): ${primaryRes.text}`,
              `Opción B (${contrastEngine}): ${contrastText}`,
              'Elige o combina la mejor traducción al euskara batua siguiendo estrictamente Euskalterm, el glosario obligatorio, orden SOV, ergativo y conservación EXACTA de los marcadores [[...]]. Devuelve SOLO la traducción final.'
            ].join('\n');
            const arbRes = await runProviderTranslation(
              arbEngine.name,
              sourceText,
              { ...arbEngine.cfg, sourceLang },
              { ...promptCtx, userPrompt: arbPrompt }
            );
            chosenText = arbRes.text;
            decision = `Arbitraje automático (${arbEngine.name}) entre ${primaryEngine} y ${contrastEngine} según jerarquía Euskalterm/Euskaltzaindia.`;
          } else {
            // Heuristic arbitration: prefer candidate matching more glossary entries without calques
            const scoreCandidate = (cand) => {
              let s = 0;
              const low = cand.toLowerCase();
              for (const t of matchedTerms) {
                if (low.includes(t.target.toLowerCase().slice(0, Math.max(4, t.target.length - 2)))) s += 2;
              }
              if (/aktuadore|mikrokontroladore|servomotor|robotika hezitzaile/i.test(cand)) s -= 3;
              return s;
            };
            if (scoreCandidate(contrastText) > scoreCandidate(primaryRes.text)) {
              chosenText = contrastText;
              decision = `Se selecciona contraste (${contrastEngine}) por mayor concordancia con el glosario oficial.`;
            }
          }

          discrepancy = {
            primaryEngine,
            contrastEngine,
            primaryText: primaryRes.text,
            contrastText,
            similarity: Number(similarity.toFixed(2)),
            significant: true,
            decision
          };
        }
      } catch (contrastErr) {
        discrepancy = {
          primaryEngine,
          contrastEngine,
          primaryText: primaryRes.text,
          contrastText: null,
          similarity: 1,
          significant: false,
          decision: `Contraste con ${contrastEngine} omitido por error: ${contrastErr.message}`
        };
      }
    }

    // STEP 3 & 4: Mandatory glossary & morphosyntactic post-editing
    const postEdited = applyEuskarazPostEdit(sourceText, chosenText, glossary);
    const finalText = preservePadding(sourceText, postEdited.text);

    // STEP 5: 6-point Quality Assurance control (Section 6 of SKILL.md)
    const qa = evaluateQualitySixPoints({
      sourceText,
      translatedText: finalText,
      matchedTerms,
      protectedBrands: glossary.protectedBrands,
      engineConfidence,
      discrepancy,
      isFallback: Boolean(primaryRes.isFallback)
    });

    seg.draftText = primaryRes.text;
    seg.contrastText = contrastText;
    seg.translatedText = finalText;
    seg.discrepancy = discrepancy;
    seg.qa = qa;
    seg.meta = {
      source: primaryEngine,
      contrastEngine: contrastEngine !== 'none' ? contrastEngine : null,
      cached: false,
      appliedFixes: postEdited.appliedFixes,
      matchedTerms: matchedTerms.map((t) => `${t.source} → ${t.target}`)
    };

    tm.rememberExact(sourceText, finalText);

    if (useCache && cache) {
      cache.set(cacheKey, {
        translatedText: finalText,
        draftText: seg.draftText,
        contrastText: seg.contrastText,
        discrepancy: seg.discrepancy,
        qa: seg.qa,
        meta: seg.meta
      });
    }

    completed++;
    pageDone.set(pid, (pageDone.get(pid) || 0) + 1);
    onProgress?.({
      completed,
      total,
      pageId: pid,
      pageName: seg.pageName,
      pageCompleted: pageDone.get(pid),
      pageTotal: pageTotals.get(pid)
    });
  }

  if (useCache && cache) {
    await cache.flush();
  }

  return {
    total,
    completed,
    cacheHits,
    tmHits
  };
}

function preservePadding(source, translated) {
  const lead = source.match(/^\s*/)?.[0] || '';
  const trail = source.match(/\s*$/)?.[0] || '';
  return `${lead}${String(translated || '').trim()}${trail}`;
}
