import crypto from 'node:crypto';
import JSZip from 'jszip';

export function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function isSafeZipPath(entryPath) {
  if (!entryPath) return false;
  if (entryPath.startsWith('/') || entryPath.startsWith('\\')) return false;
  if (/^[A-Za-z]:/.test(entryPath)) return false;
  const parts = entryPath.split(/[\\/]/);
  return !parts.some((p) => p === '..');
}

/**
 * Unpack an .elpx ZIP buffer into an ordered, lossless in-memory representation
 * recording exact entry order, compression method (STORE/DEFLATE), timestamps, and SHA-256 hashes.
 */
export async function unpackElpx(buffer) {
  let zip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch (err) {
    throw new Error(`El archivo no es un paquete ZIP/.elpx válido: ${err.message}`);
  }

  const orderedEntries = [];
  const fileMap = new Map();

  zip.forEach((relativePath, zipEntry) => {
    orderedEntries.push({ relativePath, zipEntry });
  });

  const entries = [];
  for (const { relativePath, zipEntry } of orderedEntries) {
    if (!isSafeZipPath(relativePath)) {
      throw new Error(`Ruta insegura detectada dentro del archivo .elpx: "${relativePath}".`);
    }

    const compression =
      zipEntry._data?.compression?.magic === '\x00\x00' ? 'STORE' : 'DEFLATE';

    if (zipEntry.dir) {
      entries.push({
        path: relativePath,
        dir: true,
        compression,
        date: zipEntry.date,
        unixPermissions: zipEntry.unixPermissions,
        dosPermissions: zipEntry.dosPermissions,
        buffer: null,
        size: 0,
        sha256: null
      });
      continue;
    }

    const rawBuffer = await zipEntry.async('nodebuffer');
    const record = {
      path: relativePath,
      dir: false,
      compression,
      date: zipEntry.date,
      unixPermissions: zipEntry.unixPermissions,
      dosPermissions: zipEntry.dosPermissions,
      buffer: rawBuffer,
      size: rawBuffer.length,
      sha256: sha256(rawBuffer)
    };
    entries.push(record);
    fileMap.set(relativePath, record);
  }

  return { entries, fileMap };
}

/**
 * Repack an .elpx archive preserving original entry order, directory records,
 * compression methods, and copying untouched files byte-for-byte.
 */
export async function repackElpx(unpacked, modifiedFilesMap = new Map()) {
  const outZip = new JSZip();

  for (const entry of unpacked.entries) {
    if (entry.dir) {
      outZip.folder(entry.path.replace(/\/+$/, ''));
      continue;
    }

    const isModified = modifiedFilesMap.has(entry.path);
    const contentBuffer = isModified
      ? Buffer.isBuffer(modifiedFilesMap.get(entry.path))
        ? modifiedFilesMap.get(entry.path)
        : Buffer.from(String(modifiedFilesMap.get(entry.path)), 'utf8')
      : entry.buffer; // Exact byte-for-byte original Buffer

    outZip.file(entry.path, contentBuffer, {
      binary: true,
      compression: entry.compression,
      date: entry.date,
      unixPermissions: entry.unixPermissions,
      dosPermissions: entry.dosPermissions,
      createFolders: false
    });
  }

  return outZip.generateAsync({ type: 'nodebuffer' });
}
