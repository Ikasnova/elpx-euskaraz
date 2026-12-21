import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import path from 'node:path';
export { ProjectTranslationMemory } from './tm.js';

/**
 * Persistent local translation cache for resuming jobs and avoiding duplicate API calls.
 * NEVER stores API keys or credentials.
 */
export class TranslationCache {
  constructor(cacheFilePath) {
    this.cacheFilePath = cacheFilePath;
    this.entries = new Map();
    this.loaded = false;
    this.dirty = false;
  }

  async load() {
    if (this.loaded) return;
    try {
      const raw = await fs.readFile(this.cacheFilePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          this.entries.set(k, v);
        }
      }
    } catch {
      // Fresh cache
    }
    this.loaded = true;
  }

  makeKey({ text, sourceLang, targetLang, primaryEngine, contrastEngine, register, glossaryHash }) {
    const payload = JSON.stringify({
      text,
      sourceLang: sourceLang || 'es',
      targetLang: targetLang || 'eu',
      primaryEngine: primaryEngine || 'demo',
      contrastEngine: contrastEngine || 'none',
      register: register || 'educativo',
      glossaryHash: glossaryHash || 'default'
    });
    return crypto.createHash('sha256').update(payload).digest('hex');
  }

  get(params) {
    return this.entries.get(this.makeKey(params)) || null;
  }

  set(params, value) {
    const key = this.makeKey(params);
    this.entries.set(key, {
      ...value,
      cachedAt: new Date().toISOString()
    });
    this.dirty = true;
  }

  async flush() {
    if (!this.dirty) return;
    await fs.mkdir(path.dirname(this.cacheFilePath), { recursive: true });
    const obj = Object.fromEntries(this.entries.entries());
    await fs.writeFile(this.cacheFilePath, JSON.stringify(obj, null, 2), 'utf8');
    this.dirty = false;
  }

  async clear() {
    this.entries.clear();
    this.dirty = true;
    await this.flush();
  }

  size() {
    return this.entries.size;
  }
}
