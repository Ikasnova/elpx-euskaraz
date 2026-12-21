import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { decodeUtf8, encodeUtf8 } from '../utils/bytes.js';
import { parseHtmlForTranslation } from './html-segments.js';
import { parseJsonPropertiesForTranslation } from './json-segments.js';

const TRANSLATABLE_ODE_PROPERTIES = new Set([
  'pp_title',
  'pp_subtitle',
  'pp_description',
  'pp_footer',
  'pp_keywords'
]);

const TRANSLATABLE_NAV_PROPERTIES = new Set(['titlePage', 'pp_title', 'description']);
const TRANSLATABLE_COMP_PROPERTIES = new Set(['title', 'description', 'label', 'alt']);

export function parseXmlStrict(xmlString) {
  const errors = [];
  const doc = new DOMParser({
    onError: (level, msg) => {
      if (level === 'error' || level === 'fatalError') {
        errors.push(`${level}: ${msg}`);
      }
    }
  }).parseFromString(xmlString, 'text/xml');

  if (errors.length > 0 || !doc || !doc.documentElement) {
    throw new Error(`XML mal formado en content.xml: ${errors.join('; ') || 'sin elemento raíz'}`);
  }
  return doc;
}

function getDirectChildrenByTag(parent, tagName) {
  const result = [];
  for (let child = parent.firstChild; child; child = child.nextSibling) {
    if (child.nodeType === 1 && (child.localName === tagName || child.tagName === tagName)) {
      result.push(child);
    }
  }
  return result;
}

function getFirstDirectChild(parent, tagName) {
  return getDirectChildrenByTag(parent, tagName)[0] || null;
}

function setElementTextPreservingCdata(doc, element, newValue) {
  let hasCdata = false;
  for (let child = element.firstChild; child; child = child.nextSibling) {
    if (child.nodeType === 4) {
      hasCdata = true;
      break;
    }
  }
  while (element.firstChild) {
    element.removeChild(element.firstChild);
  }
  if (hasCdata) {
    // Safeguard against ']]>' inside CDATA
    const safeParts = String(newValue).split(']]>');
    for (let i = 0; i < safeParts.length; i++) {
      if (i > 0) {
        element.appendChild(doc.createCDATASection(']]'));
        element.appendChild(doc.createTextNode('>'));
      }
      element.appendChild(doc.createCDATASection(safeParts[i]));
    }
  } else {
    element.appendChild(doc.createTextNode(String(newValue)));
  }
}

/**
 * Inspect and validate an unpacked .elpx archive for eXeLearning 4.0+ compatibility.
 * Rejects legacy .elp (< 4.0) or unrecognized formats with clear Spanish error messages.
 */
export function inspectAndParseElpx(unpacked, { translateAuthor = false } = {}) {
  const hasContentXml = unpacked.fileMap.has('content.xml');
  const hasLegacyContentV3 = unpacked.fileMap.has('contentv3.xml') || unpacked.fileMap.has('content.data');

  if (!hasContentXml) {
    if (hasLegacyContentV3) {
      throw new Error(
        'Formato no compatible: el archivo corresponde a un proyecto antiguo de eXeLearning 2.x (.elp con contentv3.xml/content.data). Esta aplicación requiere un archivo .elpx de eXeLearning 4.0 o superior.'
      );
    }
    throw new Error(
      'Estructura .elpx no reconocida: no se encontró el archivo obligatorio content.xml en la raíz del paquete.'
    );
  }

  const contentXmlRecord = unpacked.fileMap.get('content.xml');
  const contentXmlString = decodeUtf8(contentXmlRecord.buffer);
  const doc = parseXmlStrict(contentXmlString);
  const root = doc.documentElement;

  if (root.localName !== 'ode' && root.tagName !== 'ode') {
    throw new Error(
      `Estructura XML no reconocida en content.xml: se esperaba el elemento raíz <ode> (ODE 2.0 de eXeLearning 4.0+), pero se encontró <${root.tagName}>.`
    );
  }

  const odeVersion = root.getAttribute('version') || '';
  const odeVersionNum = Number.parseFloat(odeVersion);
  if (odeVersion && Number.isFinite(odeVersionNum) && odeVersionNum < 2.0) {
    throw new Error(
      `Versión de esquema ODE no soportada (version="${odeVersion}"). Se requiere formato ODE 2.0 correspondiente a eXeLearning 4.0 o superior.`
    );
  }

  // Read project metadata from <odeProperties>
  const odePropertiesEl = getFirstDirectChild(root, 'odeProperties');
  const properties = {};
  const propertyNodes = new Map();
  if (odePropertiesEl) {
    const propItems = getDirectChildrenByTag(odePropertiesEl, 'odeProperty');
    for (const propEl of propItems) {
      const keyEl = getFirstDirectChild(propEl, 'key');
      const valEl = getFirstDirectChild(propEl, 'value');
      const key = keyEl?.textContent?.trim();
      if (key && valEl) {
        properties[key] = valEl.textContent || '';
        propertyNodes.set(key, valEl);
      }
    }
    // Also support <property name="..."> variant if encountered
    const altItems = getDirectChildrenByTag(odePropertiesEl, 'property');
    for (const propEl of altItems) {
      const key = propEl.getAttribute('name')?.trim();
      if (key) {
        properties[key] = propEl.textContent || '';
        propertyNodes.set(key, propEl);
      }
    }
  }

  // Enforce eXeLearning 4.0+ version check if version metadata is declared
  const exeVersionStr =
    properties.pp_exelearning_version ||
    properties.exelearning_version ||
    properties.pp_version ||
    '';
  if (exeVersionStr) {
    const majorMatch = exeVersionStr.match(/^(\d+)/);
    if (majorMatch && Number(majorMatch[1]) < 4) {
      throw new Error(
        `Versión de eXeLearning no soportada (${exeVersionStr}). Esta herramienta solo acepta proyectos .elpx de eXeLearning 4.0 o superior.`
      );
    }
  }

  const navStructuresEl = getFirstDirectChild(root, 'odeNavStructures');
  if (!navStructuresEl) {
    throw new Error(
      'Estructura .elpx incompleta: falta la sección <odeNavStructures> con el árbol de páginas.'
    );
  }

  const segments = [];
  const xmlBindings = [];
  const htmlBindings = [];
  const jsonBindings = [];
  const pages = [];
  const ideviceCounts = {};

  // 1. Project metadata segments
  const metaKeys = new Set(TRANSLATABLE_ODE_PROPERTIES);
  if (translateAuthor) metaKeys.add('pp_author');

  for (const [key, valEl] of propertyNodes.entries()) {
    if (metaKeys.has(key)) {
      const text = valEl.textContent || '';
      if (text.trim()) {
        const segId = `meta_${key}`;
        segments.push({
          id: segId,
          kind: 'metadata',
          pageId: '__meta__',
          pageName: 'Metadatos del proyecto',
          ideviceType: 'metadata',
          location: `odeProperties.${key}`,
          sourceText: text,
          translatedText: null
        });
        xmlBindings.push({ segId, element: valEl });
      }
    }
  }

  // 2. Pages, blocks, and iDevices
  const navNodes = getDirectChildrenByTag(navStructuresEl, 'odeNavStructure');
  for (let pIdx = 0; pIdx < navNodes.length; pIdx++) {
    const navEl = navNodes[pIdx];
    const pageId = getFirstDirectChild(navEl, 'odePageId')?.textContent?.trim() || `page_${pIdx}`;
    const parentPageId = getFirstDirectChild(navEl, 'odeParentPageId')?.textContent?.trim() || '';
    const pageNameEl = getFirstDirectChild(navEl, 'pageName');
    const pageName = pageNameEl?.textContent || `Página ${pIdx + 1}`;
    const order = getFirstDirectChild(navEl, 'odeNavStructureOrder')?.textContent?.trim() || String(pIdx);

    const pageInfo = {
      pageId,
      parentPageId,
      pageName,
      order: Number(order),
      blocks: [],
      idevices: []
    };

    if (pageNameEl && pageName.trim()) {
      const segId = `page_${pageId}_name`;
      segments.push({
        id: segId,
        kind: 'page-title',
        pageId,
        pageName,
        ideviceType: 'page',
        location: `odeNavStructure[${pIdx}].pageName`,
        sourceText: pageName,
        translatedText: null
      });
      xmlBindings.push({ segId, element: pageNameEl });
    }

    // Page-level properties (e.g., titlePage)
    const navPropsEl = getFirstDirectChild(navEl, 'odeNavStructureProperties');
    if (navPropsEl) {
      const navProps = getDirectChildrenByTag(navPropsEl, 'odeNavStructureProperty');
      for (const np of navProps) {
        const k = getFirstDirectChild(np, 'key')?.textContent?.trim();
        const vEl = getFirstDirectChild(np, 'value');
        if (k && TRANSLATABLE_NAV_PROPERTIES.has(k) && vEl && vEl.textContent?.trim()) {
          const segId = `page_${pageId}_prop_${k}`;
          segments.push({
            id: segId,
            kind: 'page-property',
            pageId,
            pageName,
            ideviceType: 'page',
            location: `odeNavStructureProperties.${k}`,
            sourceText: vEl.textContent,
            translatedText: null
          });
          xmlBindings.push({ segId, element: vEl });
        }
      }
    }

    // Blocks (<odePagStructures>/<odePagStructure>)
    const pagStructuresEl = getFirstDirectChild(navEl, 'odePagStructures');
    const pagNodes = pagStructuresEl ? getDirectChildrenByTag(pagStructuresEl, 'odePagStructure') : [];

    for (let bIdx = 0; bIdx < pagNodes.length; bIdx++) {
      const blkEl = pagNodes[bIdx];
      const blockId = getFirstDirectChild(blkEl, 'odeBlockId')?.textContent?.trim() || `blk_${bIdx}`;
      const blockNameEl = getFirstDirectChild(blkEl, 'blockName');
      const blockName = blockNameEl?.textContent || '';

      pageInfo.blocks.push({ blockId, blockName });

      if (blockNameEl && blockName.trim()) {
        const segId = `block_${blockId}_name`;
        segments.push({
          id: segId,
          kind: 'block-title',
          pageId,
          pageName,
          blockId,
          ideviceType: 'block',
          location: `odePagStructure[${bIdx}].blockName`,
          sourceText: blockName,
          translatedText: null
        });
        xmlBindings.push({ segId, element: blockNameEl });
      }

      // Components / iDevices (<odeComponents>/<odeComponent>)
      const compsContainer = getFirstDirectChild(blkEl, 'odeComponents');
      const compNodes = compsContainer ? getDirectChildrenByTag(compsContainer, 'odeComponent') : [];

      for (let cIdx = 0; cIdx < compNodes.length; cIdx++) {
        const compEl = compNodes[cIdx];
        const ideviceId =
          getFirstDirectChild(compEl, 'odeIdeviceId')?.textContent?.trim() ||
          getFirstDirectChild(compEl, 'odeComponentId')?.textContent?.trim() ||
          `comp_${pIdx}_${bIdx}_${cIdx}`;
        const ideviceType =
          getFirstDirectChild(compEl, 'odeIdeviceTypeName')?.textContent?.trim() ||
          getFirstDirectChild(compEl, 'odeComponentType')?.textContent?.trim() ||
          'unknown';

        ideviceCounts[ideviceType] = (ideviceCounts[ideviceType] || 0) + 1;
        pageInfo.idevices.push({ ideviceId, ideviceType, blockId });

        const htmlViewEl =
          getFirstDirectChild(compEl, 'htmlView') ||
          getFirstDirectChild(compEl, 'odeComponentContent');
        if (htmlViewEl && htmlViewEl.textContent?.trim()) {
          const parsedHtml = parseHtmlForTranslation(htmlViewEl.textContent, {
            isFullDocument: false,
            context: {
              prefix: `comp_${ideviceId}_html`,
              pageId,
              pageName,
              blockId,
              ideviceId,
              ideviceType,
              location: `odeComponent(${ideviceType}).htmlView`
            }
          });
          segments.push(...parsedHtml.segments);
          htmlBindings.push({ element: htmlViewEl, parsedHtml });
        }

        const jsonPropsEl = getFirstDirectChild(compEl, 'jsonProperties');
        if (jsonPropsEl && jsonPropsEl.textContent?.trim()) {
          const parsedJson = parseJsonPropertiesForTranslation(jsonPropsEl.textContent, {
            prefix: `comp_${ideviceId}_json`,
            pageId,
            pageName,
            blockId,
            ideviceId,
            ideviceType
          });
          if (parsedJson.valid && !parsedJson.empty) {
            segments.push(...parsedJson.segments);
            jsonBindings.push({ element: jsonPropsEl, parsedJson });
          }
        }

        const compPropsEl = getFirstDirectChild(compEl, 'odeComponentProperties');
        if (compPropsEl) {
          const compProps = getDirectChildrenByTag(compPropsEl, 'odeComponentProperty');
          for (const cp of compProps) {
            const k = getFirstDirectChild(cp, 'key')?.textContent?.trim();
            const vEl = getFirstDirectChild(cp, 'value');
            if (k && TRANSLATABLE_COMP_PROPERTIES.has(k) && vEl && vEl.textContent?.trim()) {
              const segId = `comp_${ideviceId}_prop_${k}`;
              segments.push({
                id: segId,
                kind: 'component-property',
                pageId,
                pageName,
                blockId,
                ideviceId,
                ideviceType,
                location: `odeComponentProperties.${k}`,
                sourceText: vEl.textContent,
                translatedText: null
              });
              xmlBindings.push({ segId, element: vEl });
            }
          }
        }
      }
    }

    pages.push(pageInfo);
  }

  // 3. Detect any standalone exported HTML pages outside theme/ and libs/
  const standaloneHtmlBindings = [];
  for (const entry of unpacked.entries) {
    if (entry.dir) continue;
    const p = entry.path.toLowerCase();
    if (
      p.endsWith('.html') &&
      !p.startsWith('theme/') &&
      !p.startsWith('libs/') &&
      !p.startsWith('idevices/') &&
      !p.startsWith('content/resources/')
    ) {
      const htmlStr = decodeUtf8(entry.buffer);
      const parsedHtml = parseHtmlForTranslation(htmlStr, {
        isFullDocument: true,
        context: {
          prefix: `file_${entry.path.replace(/[^a-z0-9]/gi, '_')}`,
          pageId: `__file_${entry.path}`,
          pageName: `HTML externo: ${entry.path}`,
          ideviceType: 'standalone-html',
          location: entry.path
        }
      });
      if (parsedHtml.segments.length > 0) {
        segments.push(...parsedHtml.segments);
        standaloneHtmlBindings.push({ path: entry.path, parsedHtml });
      }
    }
  }

  // Build hierarchical tree representation for UI & reports
  const pageTree = buildPageTree(pages);

  // Classify ZIP entries into resources, styles/code, and translatable files
  const filesSummary = classifyZipEntries(unpacked.entries, standaloneHtmlBindings.map((b) => b.path));

  /**
   * Apply translated segments back into content.xml (and standalone HTML if any),
   * setting pp_lang="eu" ONLY if pp_lang exists in metadata.
   */
  function buildModifiedFilesMap(segmentList) {
    const translatedById = new Map();
    for (const seg of segmentList) {
      if (typeof seg.translatedText === 'string') {
        translatedById.set(seg.id, seg.translatedText);
      }
    }

    // Re-run surgical binding on a clean parse so multiple exports never double-mutate state
    const fresh = inspectAndParseElpx(unpacked, { translateAuthor });
    return fresh._applyToOwnDom(translatedById);
  }

  function _applyToOwnDom(translatedById) {
    for (const b of xmlBindings) {
      const val = translatedById.get(b.segId);
      if (typeof val === 'string') {
        setElementTextPreservingCdata(doc, b.element, val);
      }
    }

    for (const b of htmlBindings) {
      const newHtml = b.parsedHtml.applyTranslations(translatedById);
      setElementTextPreservingCdata(doc, b.element, newHtml);
    }

    for (const b of jsonBindings) {
      const newJson = b.parsedJson.applyTranslations(translatedById);
      setElementTextPreservingCdata(doc, b.element, newJson);
    }

    // Set project language to 'eu' ONLY if the metadata field already exists
    if (propertyNodes.has('pp_lang')) {
      setElementTextPreservingCdata(doc, propertyNodes.get('pp_lang'), 'eu');
    }

    const serializedXml = new XMLSerializer().serializeToString(doc);
    const modifiedFiles = new Map();
    modifiedFiles.set('content.xml', encodeUtf8(serializedXml));

    for (const sb of standaloneHtmlBindings) {
      const newDocHtml = sb.parsedHtml.applyTranslations(translatedById, { setHtmlLangEu: true });
      modifiedFiles.set(sb.path, encodeUtf8(newDocHtml));
    }

    return modifiedFiles;
  }

  return {
    odeVersion: odeVersion || '2.0',
    exeLearningVersion: exeVersionStr || '4.0+',
    sourceLang: properties.pp_lang || 'es',
    hasPpLang: propertyNodes.has('pp_lang'),
    properties,
    pages,
    pageTree,
    ideviceCounts,
    filesSummary,
    segments,
    buildModifiedFilesMap,
    _applyToOwnDom
  };
}

function buildPageTree(pages) {
  const byId = new Map();
  const roots = [];
  for (const p of pages) {
    byId.set(p.pageId, { ...p, children: [] });
  }
  for (const p of pages) {
    const node = byId.get(p.pageId);
    if (p.parentPageId && byId.has(p.parentPageId)) {
      byId.get(p.parentPageId).children.push(node);
    } else {
      roots.push(node);
    }
  }
  return roots;
}

function classifyZipEntries(entries, standaloneHtmlPaths = []) {
  const translatable = new Set(['content.xml', ...standaloneHtmlPaths]);
  const summary = {
    totalFiles: 0,
    translatableFiles: [],
    binaryResources: [],
    styleAndScriptFiles: [],
    otherUntouchedFiles: []
  };

  for (const e of entries) {
    if (e.dir) continue;
    summary.totalFiles++;
    const lower = e.path.toLowerCase();
    if (translatable.has(e.path)) {
      summary.translatableFiles.push(e.path);
    } else if (
      lower.startsWith('theme/') ||
      lower.startsWith('libs/') ||
      lower.endsWith('.css') ||
      lower.endsWith('.js')
    ) {
      summary.styleAndScriptFiles.push(e.path);
    } else if (
      lower.startsWith('content/resources/') ||
      /\.(png|jpe?g|gif|webp|svg|ico|mp3|wav|ogg|mp4|webm|pdf|zip|woff2?|ttf|eot)$/i.test(lower)
    ) {
      summary.binaryResources.push(e.path);
    } else {
      summary.otherUntouchedFiles.push(e.path);
    }
  }
  return summary;
}
