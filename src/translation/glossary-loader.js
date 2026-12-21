import fs from 'node:fs/promises';
import path from 'node:path';
import {
  DEFAULT_PROTECTED_BRANDS,
  OFFICIAL_ACRONYMS,
  parseMarkdownGlossary,
  parseCustomGlossary,
  buildMergedGlossary,
  findMatchingGlossaryTerms
} from './glossary-core.js';

export {
  DEFAULT_PROTECTED_BRANDS,
  OFFICIAL_ACRONYMS,
  parseMarkdownGlossary,
  parseCustomGlossary,
  buildMergedGlossary,
  findMatchingGlossaryTerms
};

export async function loadProjectGlossaries(rootDir, customGlossary = null) {
  const glosarioPath = path.join(rootDir, 'references', 'glosario.md');
  const robotikaPath = path.join(rootDir, 'references', 'estudio-comparativo-robotika.md');

  const [glosarioMd, robotikaMd] = await Promise.all([
    fs.readFile(glosarioPath, 'utf8').catch(() => ''),
    fs.readFile(robotikaPath, 'utf8').catch(() => '')
  ]);

  return buildMergedGlossary(glosarioMd, robotikaMd, customGlossary);
}
