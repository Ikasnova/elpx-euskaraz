import JSZip from 'jszip';
import { sha256Hex, toUint8Array, encodeUtf8 } from '../utils/bytes.js';

export async function sha256(bytes) {
  return sha256Hex(bytes);
}

function isSafeZipPath(entryPath) {
  if (!entryPath) return false;
  if (entryPath.startsWith('/') || entryPath.startsWith('\\')) return false;
  if (/^[A-Za-z]:/.test(entryPath)) return false;
  const parts = entryPath.split(/[\\/]/);
  return !parts.some((p) => p === '..');
}

/**
 * Unpack an .elpx ZIP buffer/Uint8Array into an ordered, lossless in-memory representation
 * recording exact entry order, compression method (STORE/DEFLATE), timestamps, and SHA-256 hashes.
 */
export async function unpackElpx(input) {
  let zip;
  try {
    zip = await JSZip.loadAsync(toUint8Array(input));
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

    const rawBytes = await zipEntry.async('uint8array');
    const hash = await sha256Hex(rawBytes);
    const storedBytes = typeof Buffer !== 'undefined' ? Buffer.from(rawBytes) : rawBytes;
    const record = {
      path: relativePath,
      dir: false,
      compression,
      date: zipEntry.date,
      unixPermissions: zipEntry.unixPermissions,
      dosPermissions: zipEntry.dosPermissions,
      buffer: storedBytes,
      size: storedBytes.length,
      sha256: hash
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
    const contentBytes = isModified
      ? typeof modifiedFilesMap.get(entry.path) === 'string'
        ? encodeUtf8(modifiedFilesMap.get(entry.path))
        : toUint8Array(modifiedFilesMap.get(entry.path))
      : entry.buffer; // Exact byte-for-byte original Uint8Array

    outZip.file(entry.path, contentBytes, {
      binary: true,
      compression: entry.compression,
      date: entry.date,
      unixPermissions: entry.unixPermissions,
      dosPermissions: entry.dosPermissions,
      createFolders: false
    });
  }

  const outBytes = await outZip.generateAsync({ type: 'uint8array' });
  return typeof Buffer !== 'undefined' ? Buffer.from(outBytes) : outBytes;
}
