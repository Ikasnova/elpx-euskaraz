import { parseHtmlForTranslation } from './html-segments.js';

const TECHNICAL_KEYS_DENYLIST = new Set([
  'id',
  'ideviceid',
  'pageid',
  'blockid',
  'type',
  'idevicetype',
  'odeidevicetypename',
  'icon',
  'iconname',
  'class',
  'classname',
  'css',
  'style',
  'color',
  'bgcolor',
  'backgroundcolor',
  'src',
  'url',
  'href',
  'image',
  'img',
  'audio',
  'video',
  'file',
  'filepath',
  'filename',
  'path',
  'ext',
  'lang',
  'language',
  'theme',
  'version',
  'date',
  'order',
  'mode',
  'layout',
  'align',
  'width',
  'height',
  'points',
  'score',
  'maxscore',
  'iscorrect',
  'correct',
  'answer',
  'visibility',
  'evaluationid',
  'idmode',
  'license',
  'target',
  'rel'
]);

const TRANSLATABLE_KEY_PATTERNS = [
  /^text/i,
  /^title/i,
  /^subtitle/i,
  /^desc/i,
  /^instruction/i,
  /^question/i,
  /^statement/i,
  /^feedback/i,
  /^hint/i,
  /^explanation/i,
  /^label/i,
  /^caption/i,
  /^alt$/i,
  /^front$/i,
  /^back$/i,
  /^term$/i,
  /^definition$/i,
  /^header$/i,
  /^footer$/i,
  /^placeholder$/i,
  /^msg/i,
  /^message/i,
  /^summary$/i,
  /^content$/i,
  /^body$/i,
  /^criterion$/i,
  /^level$/i,
  /^option/i,
  /^clue$/i,
  /^word$/i,
  /^exeidevicetext/i
];

function looksLikeTechnicalValue(val) {
  const s = String(val || '').trim();
  if (!s) return true;
  if (/^(true|false|null|undefined)$/i.test(s)) return true;
  if (/^-?\d+(\.\d+)?$/.test(s)) return true;
  if (/^#[0-9a-f]{3,8}$/i.test(s)) return true;
  if (/^(https?:\/\/|mailto:|tel:|data:)/i.test(s)) return true;
  if (/\{\{context_path\}\}/i.test(s) && !/<[a-z][\s\S]*>/i.test(s)) return true;
  if (/^[0-9]{14}[A-Z0-9]{4,10}$/.test(s)) return true; // ODE ID format
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return true;
  if (/^[a-z0-9_./-]+\.(png|jpe?g|gif|svg|webp|mp3|mp4|wav|ogg|pdf|css|js|xml|json)$/i.test(s)) return true;
  return false;
}

function isKeyTranslatable(key, parentKey = '') {
  if (!key) return false;
  const low = key.toLowerCase();
  if (TECHNICAL_KEYS_DENYLIST.has(low)) return false;
  if (parentKey.toLowerCase() === 'msgs') return true;
  return TRANSLATABLE_KEY_PATTERNS.some((rx) => rx.test(key));
}

function looksLikeHtml(str) {
  return /<\/?[a-z][a-z0-9]*(\s[^>]*)?>/i.test(str);
}

/**
 * Parse iDevice jsonProperties, extract all translatable strings (including HTML embedded in JSON strings),
 * and return an applier that reconstructs valid JSON preserving every non-translatable key/value intact.
 */
export function parseJsonPropertiesForTranslation(jsonString, context = {}) {
  if (!jsonString || !jsonString.trim()) {
    return { valid: true, empty: true, segments: [], applyTranslations: () => jsonString };
  }

  let parsed;
  try {
    parsed = JSON.parse(jsonString);
  } catch (err) {
    return {
      valid: false,
      error: `jsonProperties no es JSON válido: ${err.message}`,
      segments: [],
      applyTranslations: () => jsonString
    };
  }

  const segments = [];
  const bindings = [];

  function walk(node, pathParts, parentKey) {
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        const item = node[i];
        if (typeof item === 'string') {
          if (isKeyTranslatable(parentKey, '') && !looksLikeTechnicalValue(item)) {
            bindString(node, i, item, [...pathParts, `[${i}]`]);
          }
        } else if (item && typeof item === 'object') {
          walk(item, [...pathParts, `[${i}]`], parentKey);
        }
      }
      return;
    }

    if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node)) {
        const nextPath = [...pathParts, k];
        if (typeof v === 'string') {
          if (isKeyTranslatable(k, parentKey) && !looksLikeTechnicalValue(v)) {
            bindString(node, k, v, nextPath);
          }
        } else if (v && typeof v === 'object') {
          walk(v, nextPath, k);
        }
      }
    }
  }

  function bindString(container, keyOrIdx, value, pathParts) {
    const jsonPath = pathParts.join('.');
    if (looksLikeHtml(value)) {
      const htmlParsed = parseHtmlForTranslation(value, {
        isFullDocument: false,
        context: {
          ...context,
          prefix: `${context.prefix || 'json'}_${bindings.length}`,
          location: `jsonProperties.${jsonPath}`
        }
      });
      if (htmlParsed.segments.length > 0) {
        segments.push(...htmlParsed.segments);
        bindings.push({ mode: 'html', container, keyOrIdx, htmlParsed });
      }
    } else {
      const segId = `${context.prefix || 'json'}_str_${segments.length}`;
      segments.push({
        id: segId,
        kind: 'json-string',
        location: `jsonProperties.${jsonPath}`,
        sourceText: value,
        translatedText: null,
        ...context
      });
      bindings.push({ mode: 'string', container, keyOrIdx, segId });
    }
  }

  walk(parsed, [], '');

  function applyTranslations(translatedById) {
    for (const b of bindings) {
      if (b.mode === 'html') {
        b.container[b.keyOrIdx] = b.htmlParsed.applyTranslations(translatedById);
      } else {
        const val = translatedById.get(b.segId);
        if (typeof val === 'string') {
          b.container[b.keyOrIdx] = val;
        }
      }
    }
    return JSON.stringify(parsed);
  }

  return { valid: true, empty: false, segments, applyTranslations };
}

/**
 * Extract structural schema fingerprint of a JSON object for before/after verification
 */
export function extractJsonSchemaFingerprint(jsonString) {
  if (!jsonString || !jsonString.trim()) return { valid: true, fingerprint: 'empty' };
  try {
    const obj = JSON.parse(jsonString);
    const walk = (v) => {
      if (Array.isArray(v)) return ['array', v.length, ...v.map(walk)];
      if (v && typeof v === 'object') {
        const keys = Object.keys(v);
        return ['object', keys, keys.map((k) => walk(v[k]))];
      }
      return typeof v;
    };
    return { valid: true, fingerprint: JSON.stringify(walk(obj)) };
  } catch (err) {
    return { valid: false, error: err.message, fingerprint: null };
  }
}
