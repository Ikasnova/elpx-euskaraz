import { sha256HexSync } from '../utils/bytes.js';

export const DEFAULT_PROTECTED_BRANDS = [
  'Scratch',
  'Arduino',
  'LEGO',
  'micro:bit',
  'Bee-Bot',
  'MakeCode',
  'mBot',
  'Raspberry Pi',
  'Python',
  'eXeLearning',
  'Adimengunea',
  'Digigunea',
  'IkasLab',
  'Euskalterm',
  'Itzuli',
  'Elia'
];

export const OFFICIAL_ACRONYMS = {
  IA: { eu: 'AA', meaning: 'Adimen Artifiziala', source: 'Euskalterm / Adimengunea' },
  UE: { eu: 'EB', meaning: 'Europar Batasuna', source: 'Euskaltzaindia / IVAP' },
  ESO: { eu: 'DBH', meaning: 'Derrigorrezko Bigarren Hezkuntza', source: 'Hezkuntza Saila' },
  FP: { eu: 'LH', meaning: 'Lanbide Heziketa', source: 'Hezkuntza Saila' }
};

export function parseMarkdownGlossary(markdown, originLabel = 'glosario') {
  const entries = [];
  const protectedBrands = new Set();
  const acronyms = {};
  const lines = String(markdown || '').split(/\r?\n/);

  let inProtectedSection = false;
  let inAcronymSection = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (/^###?\s+.*marcas.*protegidas/i.test(line)) {
      inProtectedSection = true;
      inAcronymSection = false;
      continue;
    }
    if (/^###?\s+.*siglas/i.test(line)) {
      inAcronymSection = true;
      inProtectedSection = false;
      continue;
    }
    if (/^##\s+/.test(line)) {
      inProtectedSection = false;
      inAcronymSection = false;
      continue;
    }

    if (inProtectedSection && line.startsWith('- ')) {
      const brand = line.slice(2).trim().replace(/^`|`$/g, '');
      if (brand) protectedBrands.add(brand);
      continue;
    }

    if (inAcronymSection && line.startsWith('- ')) {
      const m = line.match(/`?([A-Z]{2,6})`?\s*(?:→|->)\s*`?([A-Z]{2,6})`?\s*(?:\(([^)]+)\))?/);
      if (m) {
        acronyms[m[1]] = { eu: m[2], meaning: m[3] || '', source: originLabel };
      }
      continue;
    }

    if (!line.startsWith('|') || !line.endsWith('|')) continue;
    const cells = line
      .slice(1, -1)
      .split('|')
      .map((c) => c.trim());

    if (cells.length < 2) continue;
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
    if (/^castellano$/i.test(cells[0]) || /^origen$/i.test(cells[0]) || /^t[eé]rmino$/i.test(cells[0])) continue;

    const sourceTerm = cells[0].replace(/\*\*/g, '').trim();
    const targetTerm = cells[1].replace(/\*\*/g, '').trim();
    if (!sourceTerm || !targetTerm) continue;

    if (cells.length >= 5) {
      entries.push({
        source: sourceTerm,
        target: targetTerm,
        variants: cells[2] === '—' ? '' : cells[2],
        sourceRef: cells[3] || originLabel,
        notes: cells[4] || '',
        origin: originLabel
      });
    } else {
      entries.push({
        source: sourceTerm,
        target: targetTerm,
        variants: '',
        sourceRef: cells[2] || originLabel,
        notes: cells[3] || '',
        origin: originLabel
      });
    }
  }

  return { entries, protectedBrands: Array.from(protectedBrands), acronyms };
}

export function parseCustomGlossary(content, filename = 'custom.md') {
  const dotIdx = filename.lastIndexOf('.');
  const ext = dotIdx >= 0 ? filename.slice(dotIdx).toLowerCase() : '.md';

  if (ext === '.json') {
    const parsed = JSON.parse(content);
    const items = Array.isArray(parsed)
      ? parsed
      : Object.entries(parsed).map(([source, target]) => ({ source, target }));
    return {
      entries: items
        .filter((i) => i && i.source && i.target)
        .map((i) => ({
          source: String(i.source).trim(),
          target: String(i.target).trim(),
          variants: '',
          sourceRef: i.sourceRef || 'Glosario personalizado',
          notes: i.notes || '',
          origin: 'custom'
        })),
      protectedBrands: [],
      acronyms: {}
    };
  }

  if (ext === '.csv' || ext === '.tsv') {
    const sep = ext === '.tsv' ? '\t' : ',';
    const lines = String(content || '').split(/\r?\n/).filter((l) => l.trim());
    const entries = [];
    for (let i = 0; i < lines.length; i++) {
      const cols = lines[i].split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
      if (cols.length < 2) continue;
      if (i === 0 && /^(es|castellano|source|origen)$/i.test(cols[0])) continue;
      if (cols[0] && cols[1]) {
        entries.push({
          source: cols[0],
          target: cols[1],
          variants: '',
          sourceRef: cols[2] || 'Glosario personalizado',
          notes: cols[3] || '',
          origin: 'custom'
        });
      }
    }
    return { entries, protectedBrands: [], acronyms: {} };
  }

  return parseMarkdownGlossary(content, 'custom');
}

export function buildMergedGlossary(glosarioMd = '', robotikaMd = '', customGlossary = null) {
  const g1 = parseMarkdownGlossary(glosarioMd, 'references/glosario.md');
  const g2 = parseMarkdownGlossary(robotikaMd, 'references/estudio-comparativo-robotika.md');
  const gCustom = customGlossary?.content
    ? parseCustomGlossary(customGlossary.content, customGlossary.filename)
    : { entries: [], protectedBrands: [], acronyms: {} };

  const map = new Map();
  for (const item of [...g1.entries, ...g2.entries, ...gCustom.entries]) {
    map.set(item.source.toLowerCase(), item);
  }

  const entries = Array.from(map.values()).sort((a, b) => b.source.length - a.source.length);
  const protectedBrands = Array.from(
    new Set([...DEFAULT_PROTECTED_BRANDS, ...g1.protectedBrands, ...g2.protectedBrands, ...gCustom.protectedBrands])
  ).sort((a, b) => b.length - a.length);

  const acronyms = { ...OFFICIAL_ACRONYMS, ...g1.acronyms, ...g2.acronyms, ...gCustom.acronyms };
  const hash = sha256HexSync(JSON.stringify({ entries, protectedBrands, acronyms })).slice(0, 16);

  return {
    entries,
    protectedBrands,
    acronyms,
    hash,
    raw: { glosarioMd, robotikaMd }
  };
}

export function findMatchingGlossaryTerms(text, glossary) {
  if (!text || !glossary?.entries?.length) return [];
  const lower = text.toLowerCase();
  const matches = [];
  for (const entry of glossary.entries) {
    const escaped = entry.source.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, 'iu');
    if (regex.test(lower)) {
      matches.push(entry);
    }
  }
  return matches;
}
