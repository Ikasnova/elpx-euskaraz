/**
 * Generates informe-integridad.md comparing BEFORE and AFTER .elpx packages.
 */
export function generateIntegrityReport({ filename, outputFilename, validation }) {
  const now = new Date().toISOString();
  const b = validation.before?.totals || {};
  const a = validation.after?.totals || {};

  const lines = [
    '# Informe de integridad estructural y binaria (`.elpx`)',
    '',
    `- **Archivo original**: \`${filename}\``,
    `- **Archivo traducido**: \`${outputFilename}\``,
    `- **Fecha de verificación**: ${now}`,
    `- **Resultado global**: ${validation.valid ? '✅ VÁLIDO — Integridad 100% preservada' : '❌ INCIDENCIAS DETECTADAS'}`,
    `- **Idioma en metadatos (\`pp_lang\`)**: \`${validation.before?.lang || '(no definido)'}\` → \`${validation.after?.lang || '(no definido)'}\``,
    ''
  ];

  if (validation.errors?.length) {
    lines.push('## Errores de integridad detectados', '');
    for (const err of validation.errors) {
      lines.push(`- ❌ ${err}`);
    }
    lines.push('');
  }

  if (validation.warnings?.length) {
    lines.push('## Avisos', '');
    for (const warn of validation.warnings) {
      lines.push(`- ⚠️ ${warn}`);
    }
    lines.push('');
  }

  lines.push(
    '## 1. Comparativa estructural (antes vs. después)',
    '',
    '| Elemento | Antes | Después | Estado |',
    '|---|---:|---:|---|',
    row('Páginas', b.pages, a.pages),
    row('Bloques de página', b.blocks, a.blocks),
    row('iDevices totales', b.idevices, a.idevices),
    row('Párrafos (`<p>`)', b.paragraphs, a.paragraphs),
    row('Listas (`<ul>`/`<ol>`)', b.lists, a.lists),
    row('Elementos de lista (`<li>`)', b.listItems, a.listItems),
    row('Tablas (`<table>`)', b.tables, a.tables),
    row('Encabezados (`<h1>`-`<h6>`)', b.headings, a.headings),
    row('Imágenes (`<img>`)', b.images, a.images),
    row('Enlaces (`<a>`)', b.links, a.links),
    ''
  );

  lines.push('## 2. Desglose de iDevices por tipo', '', '| Tipo de iDevice | Antes | Después | Estado |', '|---|---:|---:|---|');
  const allTypes = Array.from(
    new Set([
      ...Object.keys(validation.before?.ideviceBreakdown || {}),
      ...Object.keys(validation.after?.ideviceBreakdown || {})
    ])
  ).sort();
  for (const t of allTypes) {
    lines.push(row(`\`${t}\``, validation.before?.ideviceBreakdown?.[t] ?? 0, validation.after?.ideviceBreakdown?.[t] ?? 0));
  }

  lines.push('', '## 3. Árbol de navegación (orden y jerarquía)', '', '| Orden | ID de página | ID padre | Título original | Título traducido (eu) |', '|---:|---|---|---|---|');
  const bPages = validation.before?.pages || [];
  const aPages = validation.after?.pages || [];
  for (let i = 0; i < bPages.length; i++) {
    const bp = bPages[i];
    const ap = aPages[i] || {};
    lines.push(
      `| ${bp.order} | \`${bp.pageId}\` | \`${bp.parentId || '(raíz)'}\` | ${esc(bp.pageName)} | ${esc(ap.pageName)} |`
    );
  }

  lines.push('', '## 4. Archivos modificados (solo contenido textual)', '');
  if (!validation.modifiedFiles?.length) {
    lines.push('- *(Ninguno)*');
  } else {
    for (const f of validation.modifiedFiles) {
      lines.push(`- \`${f}\``);
    }
  }

  lines.push('', '## 5. Archivos no modificados (copia exacta byte a byte)', '');
  if (!validation.unmodifiedFiles?.length) {
    lines.push('- *(Ninguno)*');
  } else {
    for (const f of validation.unmodifiedFiles) {
      lines.push(`- \`${f}\``);
    }
  }

  lines.push(
    '',
    '## 6. Verificación criptográfica SHA-256 de todas las entradas ZIP',
    '',
    '| Archivo | Compresión | Tamaño antes | Tamaño después | SHA-256 antes | SHA-256 después | Idéntico |',
    '|---|---|---:|---:|---|---|---|'
  );
  for (const h of validation.hashChecks || []) {
    lines.push(
      `| \`${h.path}\` | ${h.compression} | ${h.beforeSize} B | ${h.afterSize} B | \`${h.beforeHash.slice(0, 12)}\` | \`${h.afterHash.slice(0, 12)}\` | ${h.identical ? '✅ Sí' : '📝 Traducido'} |`
    );
  }

  return lines.join('\n') + '\n';
}

function row(label, beforeVal, afterVal) {
  const ok = beforeVal === afterVal;
  return `| ${label} | ${beforeVal ?? 0} | ${afterVal ?? 0} | ${ok ? '✅ Idéntico' : '❌ Diferente'} |`;
}

function esc(val) {
  return String(val || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}
