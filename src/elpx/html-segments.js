import * as cheerio from 'cheerio';

const NON_TRANSLATABLE_TAGS = new Set([
  'script',
  'style',
  'code',
  'pre',
  'kbd',
  'samp',
  'var',
  'math',
  'svg',
  'noscript',
  'iframe',
  'object',
  'embed',
  'canvas',
  'template'
]);

const INLINE_PAIRED_TAGS = new Set([
  'a',
  'b',
  'strong',
  'em',
  'i',
  'u',
  'span',
  'sub',
  'sup',
  'mark',
  'small',
  'abbr',
  'cite',
  'q',
  'del',
  'ins',
  's',
  'bdi',
  'bdo',
  'time',
  'data',
  'dfn'
]);

const OPAQUE_INLINE_TAGS = new Set([
  'br',
  'hr',
  'img',
  'wbr',
  'input',
  'code',
  'kbd',
  'samp',
  'var',
  'math',
  'svg',
  'audio',
  'video',
  'source',
  'track',
  'iframe',
  'canvas'
]);

const ACCESSIBLE_ATTRS = ['alt', 'title', 'aria-label', 'placeholder'];

// Protect inline LaTeX formulas ($$...$$, $...$, \(...\), \[...\]) and bare URLs
const OPAQUE_TEXT_PATTERN = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?!\s)[^$\n]+?(?<!\s)\$|https?:\/\/[^\s<>"')]+)/g;

function hasDirectTranslatableContent($, node) {
  const children = node.children || [];
  for (const ch of children) {
    if (ch.type === 'text' && ch.data && ch.data.trim().length > 0) {
      return true;
    }
    if (ch.type === 'tag' && INLINE_PAIRED_TAGS.has(ch.name.toLowerCase())) {
      if (hasDirectTranslatableContent($, ch)) return true;
    }
  }
  return false;
}

function hasBlockChild(node) {
  const children = node.children || [];
  for (const ch of children) {
    if (ch.type === 'tag') {
      const name = ch.name.toLowerCase();
      if (!INLINE_PAIRED_TAGS.has(name) && !OPAQUE_INLINE_TAGS.has(name)) {
        return true;
      }
    }
  }
  return false;
}

function escapeXmlAttr(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function serializeOpenTag(node) {
  const attrs = node.attribs || {};
  const attrStr = Object.entries(attrs)
    .map(([k, v]) => (v === '' ? ` ${k}=""` : ` ${k}="${escapeXmlAttr(v)}"`))
    .join('');
  return `<${node.name}${attrStr}>`;
}

/**
 * Extract translatable block & accessible attribute segments from an HTML fragment or document,
 * returning a mutator handle that can reconstruct the HTML with 100% DOM fidelity.
 */
export function parseHtmlForTranslation(html, { isFullDocument = false, context = {} } = {}) {
  const $ = cheerio.load(html, {
    xml: false,
    decodeEntities: false
  }, isFullDocument);

  const segments = [];
  const blockBindings = [];
  const attrBindings = [];

  const rootNodes = isFullDocument ? $.root().children().toArray() : $.root().children().toArray();

  function walkForAttributes(node) {
    if (!node) return;
    if (node.type === 'tag') {
      const tagName = node.name.toLowerCase();
      if (NON_TRANSLATABLE_TAGS.has(tagName) && tagName !== 'svg') {
        return;
      }
      const attrs = node.attribs || {};
      for (const attr of ACCESSIBLE_ATTRS) {
        const val = attrs[attr];
        if (val && val.trim().length > 0) {
          const segId = `${context.prefix || 'html'}_attr_${segments.length}`;
          segments.push({
            id: segId,
            kind: 'html-attr',
            attrName: attr,
            tagName,
            sourceText: val,
            translatedText: null,
            ...context
          });
          attrBindings.push({ segId, node, attr });
        }
      }
      for (const ch of node.children || []) {
        walkForAttributes(ch);
      }
    }
  }

  function encodeInlineChildren(children, tokenState) {
    let out = '';
    for (const ch of children) {
      if (ch.type === 'text') {
        const raw = ch.data || '';
        const replaced = raw.replace(OPAQUE_TEXT_PATTERN, (match) => {
          const idx = tokenState.nextIndex++;
          const key = `[[V${idx}]]`;
          tokenState.voidTokens.set(key, match);
          return key;
        });
        out += replaced;
      } else if (ch.type === 'comment') {
        const idx = tokenState.nextIndex++;
        const key = `[[V${idx}]]`;
        tokenState.voidTokens.set(key, `<!--${ch.data}-->`);
        out += key;
      } else if (ch.type === 'tag') {
        const tagName = ch.name.toLowerCase();
        if (OPAQUE_INLINE_TAGS.has(tagName) || NON_TRANSLATABLE_TAGS.has(tagName)) {
          const idx = tokenState.nextIndex++;
          const key = `[[V${idx}]]`;
          // Note: attributes on opaque inline elements (like <img alt="...">) are updated BEFORE serialization
          tokenState.voidNodes.set(key, ch);
          out += key;
        } else if (INLINE_PAIRED_TAGS.has(tagName)) {
          const idx = tokenState.nextIndex++;
          const openKey = `[[T${idx}]]`;
          const closeKey = `[[/T${idx}]]`;
          tokenState.pairedNodes.set(idx, ch);
          const inner = encodeInlineChildren(ch.children || [], tokenState);
          out += `${openKey}${inner}${closeKey}`;
        } else {
          // Unexpected nested non-inline tag inside a mixed container: keep opaque
          const idx = tokenState.nextIndex++;
          const key = `[[V${idx}]]`;
          tokenState.voidNodes.set(key, ch);
          out += key;
        }
      }
    }
    return out;
  }

  function extractLeafTextNodes(children) {
    // Fallback mode for mixed containers that have both block children and stray direct text
    for (const ch of children) {
      if (ch.type === 'text' && ch.data && ch.data.trim().length > 0) {
        const tokenState = { nextIndex: 0, pairedNodes: new Map(), voidNodes: new Map(), voidTokens: new Map() };
        const encoded = ch.data.replace(OPAQUE_TEXT_PATTERN, (match) => {
          const idx = tokenState.nextIndex++;
          const key = `[[V${idx}]]`;
          tokenState.voidTokens.set(key, match);
          return key;
        });
        const segId = `${context.prefix || 'html'}_txt_${segments.length}`;
        segments.push({
          id: segId,
          kind: 'html-text-node',
          sourceText: encoded,
          translatedText: null,
          ...context
        });
        blockBindings.push({ segId, mode: 'text-node', node: ch, tokenState });
      } else if (ch.type === 'tag') {
        walkBlocks(ch);
      }
    }
  }

  function walkBlocks(node) {
    if (!node) return;
    if (node.type === 'text') {
      if (node.data && node.data.trim().length > 0) {
        const tokenState = { nextIndex: 0, pairedNodes: new Map(), voidNodes: new Map(), voidTokens: new Map() };
        const encoded = node.data.replace(OPAQUE_TEXT_PATTERN, (match) => {
          const idx = tokenState.nextIndex++;
          const key = `[[V${idx}]]`;
          tokenState.voidTokens.set(key, match);
          return key;
        });
        const segId = `${context.prefix || 'html'}_txt_${segments.length}`;
        segments.push({
          id: segId,
          kind: 'html-text-node',
          sourceText: encoded,
          translatedText: null,
          ...context
        });
        blockBindings.push({ segId, mode: 'text-node', node, tokenState });
      }
      return;
    }

    if (node.type !== 'tag') return;
    const tagName = node.name.toLowerCase();
    if (NON_TRANSLATABLE_TAGS.has(tagName)) return;

    if (hasBlockChild(node)) {
      extractLeafTextNodes(node.children || []);
      return;
    }

    if (hasDirectTranslatableContent($, node)) {
      const tokenState = { nextIndex: 0, pairedNodes: new Map(), voidNodes: new Map(), voidTokens: new Map() };
      const encoded = encodeInlineChildren(node.children || [], tokenState);
      if (encoded.replace(/\[\[(?:\/?T\d+|V\d+)\]\]/g, '').trim().length > 0) {
        const segId = `${context.prefix || 'html'}_blk_${segments.length}`;
        segments.push({
          id: segId,
          kind: 'html-block',
          tagName,
          sourceText: encoded,
          translatedText: null,
          ...context
        });
        blockBindings.push({ segId, mode: 'block', node, tokenState });
      }
    }
  }

  // First collect accessible attributes across the whole tree
  for (const r of rootNodes) {
    walkForAttributes(r);
  }
  // Then collect translatable block / text segments
  for (const r of rootNodes) {
    walkBlocks(r);
  }

  function applyTranslations(translatedById, { setHtmlLangEu = false } = {}) {
    // 1. Apply attribute translations first (so serialized opaque/inline tags reflect translated alt/title/aria-label)
    for (const binding of attrBindings) {
      const val = translatedById.get(binding.segId);
      if (typeof val === 'string') {
        binding.node.attribs[binding.attr] = val;
      }
    }

    // 2. Apply block / text node translations
    for (const binding of blockBindings) {
      const translated = translatedById.get(binding.segId);
      if (typeof translated !== 'string') continue;

      if (binding.mode === 'text-node') {
        let restored = translated;
        for (const [key, raw] of binding.tokenState.voidTokens.entries()) {
          restored = restored.replaceAll(key, raw);
        }
        binding.node.data = restored;
        continue;
      }

      // Block reconstruction with strict placeholder validation
      const reconstructed = reconstructInlineHtml($, translated, binding.tokenState);
      if (reconstructed.ok) {
        $(binding.node).html(reconstructed.html);
      } else {
        // Safe lossless fallback: never lose or break HTML tags!
        // Keep exact original DOM tags and substitute only leaf text safely if markers were corrupted.
        const plainTranslated = translated.replace(/\[\[(?:\/?T\d+|V\d+)\]\]/g, '');
        const textLeaves = [];
        const collectLeaves = (n) => {
          for (const c of n.children || []) {
            if (c.type === 'text' && c.data.trim()) textLeaves.push(c);
            else if (c.type === 'tag' && INLINE_PAIRED_TAGS.has(c.name.toLowerCase())) collectLeaves(c);
          }
        };
        collectLeaves(binding.node);
        if (textLeaves.length === 1) {
          textLeaves[0].data = plainTranslated;
        }
        // If multiple inline tags existed and markers broke, preserve original DOM rather than corrupting HTML
      }
    }

    if (isFullDocument && setHtmlLangEu) {
      const htmlEl = $('html');
      if (htmlEl.length && htmlEl.attr('lang')) {
        htmlEl.attr('lang', 'eu');
      }
    }

    return isFullDocument ? $.html() : $.root().html();
  }

  return { segments, applyTranslations };
}

function reconstructInlineHtml($, translatedText, tokenState) {
  // Verify all expected placeholders are present once
  for (const idx of tokenState.pairedNodes.keys()) {
    const open = `[[T${idx}]]`;
    const close = `[[/T${idx}]]`;
    const openPos = translatedText.indexOf(open);
    const closePos = translatedText.indexOf(close);
    if (openPos === -1 || closePos === -1 || closePos < openPos) {
      return { ok: false, html: null };
    }
  }
  for (const key of tokenState.voidNodes.keys()) {
    if (!translatedText.includes(key)) return { ok: false, html: null };
  }
  for (const key of tokenState.voidTokens.keys()) {
    if (!translatedText.includes(key)) return { ok: false, html: null };
  }

  // Verify proper nesting stack for [[T#]] ... [[/T#]]
  const stack = [];
  const tagEvents = translatedText.match(/\[\[\/?T\d+\]\]/g) || [];
  for (const ev of tagEvents) {
    if (ev.startsWith('[[/')) {
      const id = ev.slice(3, -2);
      if (stack.pop() !== id) return { ok: false, html: null };
    } else {
      const id = ev.slice(2, -2);
      stack.push(id);
    }
  }
  if (stack.length !== 0) return { ok: false, html: null };

  // Escape raw text segments outside placeholders so '<' or '&' in text never breaks HTML
  const parts = translatedText.split(/(\[\[(?:\/?T\d+|V\d+)\]\])/g);
  let html = '';
  for (const part of parts) {
    if (!part) continue;
    const openMatch = part.match(/^\[\[T(\d+)\]\]$/);
    if (openMatch) {
      const node = tokenState.pairedNodes.get(Number(openMatch[1]));
      html += serializeOpenTag(node);
      continue;
    }
    const closeMatch = part.match(/^\[\[\/T(\d+)\]\]$/);
    if (closeMatch) {
      const node = tokenState.pairedNodes.get(Number(closeMatch[1]));
      html += `</${node.name}>`;
      continue;
    }
    if (/^\[\[V\d+\]\]$/.test(part)) {
      if (tokenState.voidTokens.has(part)) {
        html += tokenState.voidTokens.get(part);
      } else if (tokenState.voidNodes.has(part)) {
        html += $.html(tokenState.voidNodes.get(part));
      }
      continue;
    }
    // Preserve valid HTML entities while escaping stray angle brackets
    html += part.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  return { ok: true, html };
}

/**
 * Extract structural DOM fingerprint for before/after integrity verification
 */
export function extractHtmlStructureMetrics(html, isFullDocument = false) {
  const $ = cheerio.load(html || '', { xml: false, decodeEntities: false }, isFullDocument);
  const tagCounts = {};
  const links = [];
  const images = [];
  const skeleton = [];

  function walk(node) {
    if (node.type === 'tag') {
      const name = node.name.toLowerCase();
      tagCounts[name] = (tagCounts[name] || 0) + 1;
      const attrs = node.attribs || {};
      const keyAttrs = [];
      if (attrs.id) keyAttrs.push(`id=${attrs.id}`);
      if (attrs.class) keyAttrs.push(`class=${attrs.class}`);
      if (attrs.href) {
        keyAttrs.push(`href=${attrs.href}`);
        links.push(attrs.href);
      }
      if (attrs.src) {
        keyAttrs.push(`src=${attrs.src}`);
        if (name === 'img') images.push(attrs.src);
      }
      skeleton.push(`${name}(${keyAttrs.join('|')})`);
      for (const ch of node.children || []) {
        walk(ch);
      }
    }
  }

  for (const r of $.root().children().toArray()) {
    walk(r);
  }

  return {
    tagCounts,
    paragraphs: tagCounts.p || 0,
    lists: (tagCounts.ul || 0) + (tagCounts.ol || 0),
    listItems: tagCounts.li || 0,
    tables: tagCounts.table || 0,
    headings:
      (tagCounts.h1 || 0) +
      (tagCounts.h2 || 0) +
      (tagCounts.h3 || 0) +
      (tagCounts.h4 || 0) +
      (tagCounts.h5 || 0) +
      (tagCounts.h6 || 0),
    links,
    images,
    skeleton
  };
}
