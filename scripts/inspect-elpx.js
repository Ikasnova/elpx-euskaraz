import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import path from 'node:path';
import JSZip from 'jszip';
import { DOMParser } from '@xmldom/xmldom';

const targetPath = process.argv[2];
if (!targetPath) {
  console.error('Uso: node scripts/inspect-elpx.js <ruta-al-archivo.elpx>');
  process.exit(1);
}

const buffer = await fs.readFile(path.resolve(targetPath));
const zip = await JSZip.loadAsync(buffer);

console.log('=== INSPECCIÓN DE ARCHIVO .ELPX ===');
console.log(`Archivo: ${path.resolve(targetPath)} (${buffer.length} bytes)`);
console.log('\n1. Entradas ZIP (orden original, compresión y SHA-256):');

const entries = [];
zip.forEach((relativePath, zipEntry) => {
  entries.push({ relativePath, zipEntry });
});

for (const { relativePath, zipEntry } of entries) {
  if (zipEntry.dir) {
    console.log(`  [DIR]  ${relativePath}`);
    continue;
  }
  const content = await zipEntry.async('nodebuffer');
  const hash = crypto.createHash('sha256').update(content).digest('hex').slice(0, 12);
  const method = zipEntry._data?.compression?.magic === '\x00\x00' ? 'STORE' : 'DEFLATE';
  console.log(`  [FILE] ${relativePath.padEnd(32)} | ${String(content.length).padStart(6)} B | ${method.padEnd(7)} | sha256:${hash}`);
}

const contentXmlEntry = zip.file('content.xml');
if (!contentXmlEntry) {
  console.error('\nERROR: No se encontró content.xml en el paquete.');
  process.exit(2);
}

const xmlStr = await contentXmlEntry.async('string');
const doc = new DOMParser().parseFromString(xmlStr, 'text/xml');
const root = doc.documentElement;

console.log('\n2. Raíz XML y versión:');
console.log(`  Elemento raíz: <${root.tagName}> | xmlns="${root.getAttribute('xmlns')}" | version="${root.getAttribute('version')}"`);

const props = {};
const propNodes = doc.getElementsByTagName('odeProperty');
for (let i = 0; i < propNodes.length; i++) {
  const k = propNodes[i].getElementsByTagName('key')[0]?.textContent?.trim();
  const v = propNodes[i].getElementsByTagName('value')[0]?.textContent?.trim();
  if (k) props[k] = v;
}
console.log('\n3. Metadatos (odeProperties):');
for (const [k, v] of Object.entries(props)) {
  console.log(`  - ${k}: ${v}`);
}

console.log('\n4. Árbol de páginas y iDevices (odeNavStructures):');
const navNodes = doc.getElementsByTagName('odeNavStructure');
for (let i = 0; i < navNodes.length; i++) {
  const nav = navNodes[i];
  const pageId = nav.getElementsByTagName('odePageId')[0]?.textContent?.trim();
  const parentId = nav.getElementsByTagName('odeParentPageId')[0]?.textContent?.trim() || '(raíz)';
  const pageName = nav.getElementsByTagName('pageName')[0]?.textContent?.trim();
  const order = nav.getElementsByTagName('odeNavStructureOrder')[0]?.textContent?.trim();
  const components = nav.getElementsByTagName('odeComponent');
  const types = [];
  for (let c = 0; c < components.length; c++) {
    types.push(components[c].getElementsByTagName('odeIdeviceTypeName')[0]?.textContent?.trim());
  }
  console.log(`  [${order}] ${pageName} (id=${pageId}, parent=${parentId}) -> ${components.length} iDevice(s): [${types.join(', ')}]`);
}
