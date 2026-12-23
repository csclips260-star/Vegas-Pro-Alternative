export interface VegMediaRef {
  path: string;
  fileName: string;
  kind: 'video' | 'audio' | 'image';
}

export interface VegDirectoryEntry {
  name: string;
  objectType: 'unknown' | 'storage' | 'stream' | 'root';
  size: number;
}

export interface VegParseResult {
  isOle2: boolean;
  majorVersion: number;
  minorVersion: number;
  sectorSize: number;
  fileSize: number;
  directoryEntries: VegDirectoryEntry[];
  mediaRefs: VegMediaRef[];
  timecodesFound: string[];
}

const OLE2_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ENDOFCHAIN = 0xfffffffe;
const FREESECT = 0xffffffff;

const VIDEO_EXTS = new Set(['mp4', 'mov', 'mxf', 'avi', 'mkv', 'wmv', 'webm', 'mts', 'm2ts', 'mpg', 'mpeg', 'flv']);
const AUDIO_EXTS = new Set(['wav', 'mp3', 'flac', 'ogg', 'aac', 'm4a', 'aif', 'aiff', 'wma', 'opus']);
const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'bmp', 'tga', 'tif', 'tiff', 'psd', 'webp']);

const MAX_SCAN_BYTES = 32 * 1024 * 1024; // 32 MB safety limit
const MAX_MEDIA_REFS = 200;
const MAX_DIR_ENTRIES = 128;

const PATH_REGEX = /(?:[A-Za-z]:\\|\\\\[A-Za-z0-9._-]+\\)[^\x00-\x1f"<>|*?\r\n]{1,240}\.(mp4|mov|mxf|avi|mkv|wmv|webm|mts|m2ts|mpg|mpeg|flv|wav|mp3|flac|ogg|aac|m4a|aif|aiff|wma|opus|png|jpg|jpeg|bmp|tga|tif|tiff|psd|webp)\b/gi;
const TIMECODE_REGEX = /\b(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d[:;][0-5]\d\b/g;

function classifyExt(filePath: string): 'video' | 'audio' | 'image' | null {
  const dot = filePath.lastIndexOf('.');
  if (dot < 0) return null;
  const ext = filePath.slice(dot + 1).toLowerCase();
  if (VIDEO_EXTS.has(ext)) return 'video';
  if (AUDIO_EXTS.has(ext)) return 'audio';
  if (IMAGE_EXTS.has(ext)) return 'image';
  return null;
}

function baseName(filePath: string): string {
  const slash = Math.max(filePath.lastIndexOf('\\'), filePath.lastIndexOf('/'));
  return slash >= 0 ? filePath.slice(slash + 1) : filePath;
}

function parseOle2DirectoryEntries(buffer: ArrayBuffer, sectorSize: number): VegDirectoryEntry[] {
  const view = new DataView(buffer);
  const totalBytes = buffer.byteLength;
  const sectorCount = Math.floor((totalBytes - 512) / sectorSize);
  if (sectorCount <= 0) return [];

  const sectorOffset = (secId: number) => 512 + secId * sectorSize;

  // Read first up to 109 DIFAT entries stored directly in the 512-byte header
  const fatSectors: number[] = [];
  for (let i = 0; i < 109; i++) {
    const pos = 76 + i * 4;
    if (pos + 4 > totalBytes) break;
    const secId = view.getUint32(pos, true);
    if (secId === FREESECT || secId >= sectorCount) continue;
    fatSectors.push(secId);
  }

  // Build FAT table from header-referenced FAT sectors
  const entriesPerFat = Math.floor(sectorSize / 4);
  const fat: number[] = [];
  for (const fatSec of fatSectors) {
    const off = sectorOffset(fatSec);
    if (off + sectorSize > totalBytes) break;
    for (let j = 0; j < entriesPerFat; j++) {
      fat.push(view.getUint32(off + j * 4, true));
    }
  }

  const firstDirSec = view.getUint32(0x30, true);
  if (firstDirSec >= sectorCount || firstDirSec === ENDOFCHAIN || firstDirSec === FREESECT) {
    return [];
  }

  const out: VegDirectoryEntry[] = [];
  const visited = new Set<number>();
  let curSec = firstDirSec;
  const dirEntriesPerSec = Math.floor(sectorSize / 128);

  while (curSec < sectorCount && curSec !== ENDOFCHAIN && curSec !== FREESECT && !visited.has(curSec)) {
    visited.add(curSec);
    const base = sectorOffset(curSec);
    if (base + sectorSize > totalBytes) break;

    for (let i = 0; i < dirEntriesPerSec; i++) {
      const entryOff = base + i * 128;
      if (entryOff + 128 > totalBytes) break;
      const objTypeByte = view.getUint8(entryOff + 66);
      if (objTypeByte === 0) continue; // empty slot

      const nameByteLen = view.getUint16(entryOff + 64, true);
      const clampedLen = Math.min(Math.max(0, nameByteLen), 64);
      let name = '';
      for (let b = 0; b + 1 < clampedLen; b += 2) {
        const code = view.getUint16(entryOff + b, true);
        if (code === 0) break;
        name += code >= 0x20 && code <= 0x7e ? String.fromCharCode(code) : '?';
      }
      const streamSize = view.getUint32(entryOff + 120, true);
      const objectType: VegDirectoryEntry['objectType'] =
        objTypeByte === 1 ? 'storage' : objTypeByte === 2 ? 'stream' : objTypeByte === 5 ? 'root' : 'unknown';

      if (name) {
        out.push({name, objectType, size: streamSize});
        if (out.length >= MAX_DIR_ENTRIES) return out;
      }
    }

    curSec = curSec < fat.length ? fat[curSec] : ENDOFCHAIN;
  }

  return out;
}

function extractAsciiRuns(bytes: Uint8Array, limit: number): string[] {
  const out: string[] = [];
  let start = -1;
  for (let i = 0; i < limit; i++) {
    const b = bytes[i];
    const printable = b >= 0x20 && b <= 0x7e;
    if (printable) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      if (i - start >= 8 && i - start <= 512) {
        let s = '';
        for (let j = start; j < i; j++) s += String.fromCharCode(bytes[j]);
        if (s.includes(':\\') || s.startsWith('\\\\')) out.push(s);
      }
      start = -1;
    }
  }
  return out;
}

function extractUtf16LeRuns(bytes: Uint8Array, limit: number): string[] {
  const out: string[] = [];
  const end = limit - (limit % 2);
  let start = -1;
  for (let i = 0; i < end; i += 2) {
    const lo = bytes[i];
    const hi = bytes[i + 1];
    const printableAsciiUtf16 = hi === 0 && lo >= 0x20 && lo <= 0x7e;
    if (printableAsciiUtf16) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      const charCount = (i - start) / 2;
      if (charCount >= 8 && charCount <= 512) {
        let s = '';
        for (let j = start; j < i; j += 2) s += String.fromCharCode(bytes[j]);
        if (s.includes(':\\') || s.startsWith('\\\\')) out.push(s);
      }
      start = -1;
    }
  }
  return out;
}

export function parseVegBinaryFile(buffer: ArrayBuffer): VegParseResult {
  const bytes = new Uint8Array(buffer);
  let isOle2 = bytes.length >= 512;
  if (isOle2) {
    for (let i = 0; i < OLE2_MAGIC.length; i++) {
      if (bytes[i] !== OLE2_MAGIC[i]) {
        isOle2 = false;
        break;
      }
    }
  }

  let majorVersion = 0;
  let minorVersion = 0;
  let sectorSize = 0;
  let directoryEntries: VegDirectoryEntry[] = [];

  if (isOle2) {
    const view = new DataView(buffer);
    minorVersion = view.getUint16(0x18, true);
    majorVersion = view.getUint16(0x1a, true);
    const sectorShift = view.getUint16(0x1e, true);
    sectorSize = sectorShift >= 7 && sectorShift <= 16 ? 1 << sectorShift : 512;
    directoryEntries = parseOle2DirectoryEntries(buffer, sectorSize);
  }

  const scanLen = Math.min(bytes.length, MAX_SCAN_BYTES);
  const candidates = [
    ...extractUtf16LeRuns(bytes, scanLen),
    ...extractAsciiRuns(bytes, scanLen),
  ];

  const seen = new Set<string>();
  const mediaRefs: VegMediaRef[] = [];
  const tcSet = new Set<string>();

  for (const run of candidates) {
    TIMECODE_REGEX.lastIndex = 0;
    let tm: RegExpExecArray | null;
    while ((tm = TIMECODE_REGEX.exec(run)) !== null && tcSet.size < 64) {
      tcSet.add(tm[0]);
    }

    PATH_REGEX.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = PATH_REGEX.exec(run)) !== null) {
      const rawPath = m[0].trim();
      const key = rawPath.toLowerCase();
      if (seen.has(key)) continue;
      const kind = classifyExt(rawPath);
      if (!kind) continue;
      seen.add(key);
      mediaRefs.push({
        path: rawPath,
        fileName: baseName(rawPath),
        kind,
      });
      if (mediaRefs.length >= MAX_MEDIA_REFS) {
        return {
          isOle2,
          majorVersion,
          minorVersion,
          sectorSize,
          fileSize: bytes.length,
          directoryEntries,
          mediaRefs,
          timecodesFound: Array.from(tcSet),
        };
      }
    }
  }

  return {
    isOle2,
    majorVersion,
    minorVersion,
    sectorSize,
    fileSize: bytes.length,
    directoryEntries,
    mediaRefs,
    timecodesFound: Array.from(tcSet),
  };
}
