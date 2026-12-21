/**
 * Per-project Translation Memory guaranteeing 1 unique Basque equivalent per concept/segment.
 * Pure JS (works identically in Node.js and browser).
 */
export class ProjectTranslationMemory {
  constructor() {
    this.exactMap = new Map();
    this.termMap = new Map();
  }

  normalize(text) {
    return String(text || '').trim().replace(/\s+/g, ' ');
  }

  getExact(sourceText) {
    return this.exactMap.get(this.normalize(sourceText)) || null;
  }

  rememberExact(sourceText, translatedText) {
    const norm = this.normalize(sourceText);
    if (norm && translatedText) {
      this.exactMap.set(norm, translatedText);
    }
  }

  rememberTerm(sourceTerm, chosenEuTerm) {
    const key = sourceTerm.toLowerCase().trim();
    if (!this.termMap.has(key)) {
      this.termMap.set(key, chosenEuTerm);
    }
  }

  getTerm(sourceTerm) {
    return this.termMap.get(sourceTerm.toLowerCase().trim()) || null;
  }
}
