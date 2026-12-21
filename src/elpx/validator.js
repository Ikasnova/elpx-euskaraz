import { unpackElpx } from './zip-handler.js';
import { decodeUtf8 } from '../utils/bytes.js';
import { parseXmlStrict } from './xml-parser.js';
import { extractHtmlStructureMetrics } from './html-segments.js';
import { extractJsonSchemaFingerprint } from './json-segments.js';

function getDirectChildren(parent, tagName) {
  const out = [];
  for (let c = parent.firstChild; c; c = c.nextSibling) {
    if (c.nodeType === 1 && (c.localName === tagName || c.tagName === tagName)) {
      out.push(c);
    }
  }
  return out;
}

function getFirstDirect(parent, tagName) {
  return getDirectChildren(parent, tagName)[0] || null;
}

function extractXmlSnapshot(xmlString) {
  const doc = parseXmlStrict(xmlString);
  const root = doc.documentElement;

  const props = {};
  const odeProps = getFirstDirect(root, 'odeProperties');
  if (odeProps) {
    for (const p of getDirectChildren(odeProps, 'odeProperty')) {
      const k = getFirstDirect(p, 'key')?.textContent?.trim();
      const v = getFirstDirect(p, 'value')?.textContent?.trim();
      if (k) props[k] = v;
    }
  }

  const navEl = getFirstDirect(root, 'odeNavStructures');
  const navNodes = navEl ? getDirectChildren(navEl, 'odeNavStructure') : [];

  const pages = [];
  const totals = {
    pages: navNodes.length,
    blocks: 0,
    idevices: 0,
    paragraphs: 0,
    lists: 0,
    listItems: 0,
    tables: 0,
    headings: 0,
    images: 0,
    links: 0
  };
  const ideviceBreakdown = {};
  const allLinks = [];
  const allImages = [];
  const componentChecks = [];

  for (const nav of navNodes) {
    const pageId = getFirstDirect(nav, 'odePageId')?.textContent?.trim() || '';
    const parentId = getFirstDirect(nav, 'odeParentPageId')?.textContent?.trim() || '';
    const order = getFirstDirect(nav, 'odeNavStructureOrder')?.textContent?.trim() || '';
    const pageName = getFirstDirect(nav, 'pageName')?.textContent?.trim() || '';

    const pagEl = getFirstDirect(nav, 'odePagStructures');
    const blocks = pagEl ? getDirectChildren(pagEl, 'odePagStructure') : [];
    totals.blocks += blocks.length;

    const blockSummaries = [];
    for (const blk of blocks) {
      const blockId = getFirstDirect(blk, 'odeBlockId')?.textContent?.trim() || '';
      const compsEl = getFirstDirect(blk, 'odeComponents');
      const comps = compsEl ? getDirectChildren(compsEl, 'odeComponent') : [];
      totals.idevices += comps.length;

      const compSummaries = [];
      for (const comp of comps) {
        const ideviceId =
          getFirstDirect(comp, 'odeIdeviceId')?.textContent?.trim() ||
          getFirstDirect(comp, 'odeComponentId')?.textContent?.trim() ||
          '';
        const ideviceType =
          getFirstDirect(comp, 'odeIdeviceTypeName')?.textContent?.trim() ||
          getFirstDirect(comp, 'odeComponentType')?.textContent?.trim() ||
          'unknown';

        ideviceBreakdown[ideviceType] = (ideviceBreakdown[ideviceType] || 0) + 1;

        const htmlView =
          getFirstDirect(comp, 'htmlView')?.textContent ||
          getFirstDirect(comp, 'odeComponentContent')?.textContent ||
          '';
        const jsonProps = getFirstDirect(comp, 'jsonProperties')?.textContent || '';

        const htmlMetrics = extractHtmlStructureMetrics(htmlView, false);
        const jsonFp = extractJsonSchemaFingerprint(jsonProps);

        totals.paragraphs += htmlMetrics.paragraphs;
        totals.lists += htmlMetrics.lists;
        totals.listItems += htmlMetrics.listItems;
        totals.tables += htmlMetrics.tables;
        totals.headings += htmlMetrics.headings;
        totals.images += htmlMetrics.images.length;
        totals.links += htmlMetrics.links.length;
        allImages.push(...htmlMetrics.images);
        allLinks.push(...htmlMetrics.links);

        compSummaries.push({ ideviceId, ideviceType });
        componentChecks.push({
          pageId,
          blockId,
          ideviceId,
          ideviceType,
          htmlMetrics,
          jsonFp
        });
      }
      blockSummaries.push({ blockId, components: compSummaries });
    }

    pages.push({ pageId, parentId, order, pageName, blocks: blockSummaries });
  }

  // XML structural tag skeleton (ignoring text nodes)
  const xmlSkeleton = [];
  const walkXml = (n) => {
    if (n.nodeType === 1) {
      xmlSkeleton.push(n.tagName);
      for (let c = n.firstChild; c; c = c.nextSibling) {
        walkXml(c);
      }
    }
  };
  walkXml(root);

  return {
    rootTag: root.tagName,
    odeVersion: root.getAttribute('version') || '',
    props,
    pages,
    totals,
    ideviceBreakdown,
    allLinks,
    allImages,
    componentChecks,
    xmlSkeleton
  };
}

/**
 * Full before/after validation comparing original .elpx buffer and translated .elpx buffer.
 */
export async function validateElpxIntegrity(originalBuffer, translatedBuffer) {
  const beforeZip = await unpackElpx(originalBuffer);
  const afterZip = await unpackElpx(translatedBuffer);

  const errors = [];
  const warnings = [];

  // 1. ZIP entry order & compression method check
  const beforeEntries = beforeZip.entries.filter((e) => !e.dir);
  const afterEntries = afterZip.entries.filter((e) => !e.dir);

  const sameEntryCount = beforeEntries.length === afterEntries.length;
  if (!sameEntryCount) {
    errors.push(`Número de archivos en el ZIP distinto (antes: ${beforeEntries.length}, después: ${afterEntries.length}).`);
  }

  const modifiedFiles = [];
  const unmodifiedFiles = [];
  const hashChecks = [];

  for (let i = 0; i < beforeEntries.length; i++) {
    const b = beforeEntries[i];
    const a = afterEntries[i];
    if (!a || b.path !== a.path) {
      errors.push(`Orden o ruta de archivo alterada en posición ${i}: antes="${b.path}", después="${a?.path || 'ausente'}".`);
      continue;
    }
    if (b.compression !== a.compression) {
      warnings.push(`Compresión distinta en "${b.path}": antes=${b.compression}, después=${a.compression}.`);
    }

    const sameHash = b.sha256 === a.sha256;
    const isExpectedModifiable =
      b.path === 'content.xml' ||
      (b.path.toLowerCase().endsWith('.html') &&
        !b.path.toLowerCase().startsWith('theme/') &&
        !b.path.toLowerCase().startsWith('libs/'));

    hashChecks.push({
      path: b.path,
      beforeSize: b.size,
      afterSize: a.size,
      beforeHash: b.sha256,
      afterHash: a.sha256,
      identical: sameHash,
      compression: a.compression
    });

    if (sameHash) {
      unmodifiedFiles.push(b.path);
    } else {
      modifiedFiles.push(b.path);
      if (!isExpectedModifiable) {
        errors.push(`Archivo no traducible fue modificado inesperadamente: "${b.path}".`);
      }
    }
  }

  // 2. XML & HTML & JSON structural equivalence
  let beforeSnap = null;
  let afterSnap = null;

  try {
    beforeSnap = extractXmlSnapshot(decodeUtf8(beforeZip.fileMap.get('content.xml').buffer));
    afterSnap = extractXmlSnapshot(decodeUtf8(afterZip.fileMap.get('content.xml').buffer));
  } catch (err) {
    errors.push(`Error de validación XML: ${err.message}`);
  }

  if (beforeSnap && afterSnap) {
    if (beforeSnap.xmlSkeleton.join(',') !== afterSnap.xmlSkeleton.join(',')) {
      errors.push('El árbol XML de content.xml difiere entre el original y el traducido.');
    }

    if (beforeSnap.pages.length !== afterSnap.pages.length) {
      errors.push(`Número de páginas alterado (antes: ${beforeSnap.pages.length}, después: ${afterSnap.pages.length}).`);
    } else {
      for (let i = 0; i < beforeSnap.pages.length; i++) {
        const bp = beforeSnap.pages[i];
        const ap = afterSnap.pages[i];
        if (bp.pageId !== ap.pageId || bp.parentId !== ap.parentId || bp.order !== ap.order) {
          errors.push(`Jerarquía u orden de página alterado en índice ${i} (${bp.pageId}).`);
        }
      }
    }

    // Check every iDevice's HTML DOM skeleton and JSON schema
    if (beforeSnap.componentChecks.length !== afterSnap.componentChecks.length) {
      errors.push('Número total de iDevices alterado.');
    } else {
      for (let i = 0; i < beforeSnap.componentChecks.length; i++) {
        const bc = beforeSnap.componentChecks[i];
        const ac = afterSnap.componentChecks[i];
        if (bc.ideviceId !== ac.ideviceId || bc.ideviceType !== ac.ideviceType) {
          errors.push(`iDevice alterado en posición ${i}: ${bc.ideviceId} (${bc.ideviceType}).`);
        }
        if (bc.htmlMetrics.skeleton.join('>') !== ac.htmlMetrics.skeleton.join('>')) {
          errors.push(
            `Estructura HTML (etiquetas/clases/enlaces/imágenes) modificada en iDevice ${bc.ideviceId} (${bc.ideviceType}).`
          );
        }
        if (!ac.jsonFp.valid) {
          errors.push(`jsonProperties mal formado tras traducir en iDevice ${bc.ideviceId}: ${ac.jsonFp.error}`);
        } else if (bc.jsonFp.fingerprint !== ac.jsonFp.fingerprint) {
          errors.push(`Esquema JSON de jsonProperties alterado en iDevice ${bc.ideviceId}.`);
        }
      }
    }

    // Verify pp_lang updated to 'eu' if present originally
    if (beforeSnap.props.pp_lang && afterSnap.props.pp_lang !== 'eu') {
      errors.push(`El metadato pp_lang debería ser "eu", pero es "${afterSnap.props.pp_lang}".`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    before: beforeSnap
      ? {
          totals: beforeSnap.totals,
          ideviceBreakdown: beforeSnap.ideviceBreakdown,
          lang: beforeSnap.props.pp_lang || '(no definido)',
          pages: beforeSnap.pages.map((p) => ({
            pageId: p.pageId,
            parentId: p.parentId,
            order: p.order,
            pageName: p.pageName
          }))
        }
      : null,
    after: afterSnap
      ? {
          totals: afterSnap.totals,
          ideviceBreakdown: afterSnap.ideviceBreakdown,
          lang: afterSnap.props.pp_lang || '(no definido)',
          pages: afterSnap.pages.map((p) => ({
            pageId: p.pageId,
            parentId: p.parentId,
            order: p.order,
            pageName: p.pageName
          }))
        }
      : null,
    modifiedFiles,
    unmodifiedFiles,
    hashChecks
  };
}
