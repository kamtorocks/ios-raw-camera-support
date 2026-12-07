// Read bounded header and metadata ranges. File contents are never decoded or sent over the network.
const MAX_DIRECTORIES = 16;
const MAX_TAGS = 512;
const text = new TextDecoder();
const ascii = (bytes, start, end) => String.fromCharCode(...bytes.subarray(start, end));
const view = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const shortText = (bytes) => text.decode(bytes).split('\0')[0].replace(/[\x00-\x1f\x7f]/g, ' ').trim();

async function read(file, start, size, end = file.size) {
  if (!Number.isSafeInteger(start) || start < 0 || start + size > end) return null;
  return new Uint8Array(await file.slice(start, start + size).arrayBuffer());
}

/** TIFF, DNG, and the TIFF metadata in several maker-specific containers. */
async function inspectTiff(file, start, end, little, first) {
  const result = { valid: false, make: '', model: '', uniqueModel: '', dng: false, cfa: false, compression: new Set() };
  const pending = [first];
  const visited = new Set();
  while (pending.length && visited.size < MAX_DIRECTORIES) {
    const offset = pending.shift();
    if (offset < 8 || visited.has(offset)) continue;
    visited.add(offset);
    const position = start + offset;
    const size = await read(file, position, 2, end);
    if (!size) continue;
    const count = view(size).getUint16(0, little);
    if (count === 0 || count > MAX_TAGS) continue;
    const directory = await read(file, position + 2, count * 12 + 4, end);
    if (!directory) continue;
    result.valid = true;
    const records = view(directory);
    for (let at = 0; at < count * 12; at += 12) {
      const tag = records.getUint16(at, little);
      const type = records.getUint16(at + 2, little);
      const items = records.getUint32(at + 4, little);
      const valueAt = at + 8;
      if (tag === 50706 && type === 1 && items === 4 && directory[valueAt] > 0) result.dng = true;
      if ((tag === 259 || tag === 262) && type === 3 && items === 1) {
        const number = records.getUint16(valueAt, little);
        if (tag === 259) result.compression.add(number);
        if (tag === 262 && (number === 32803 || number === 34892)) result.cfa = true;
      }
      const field = { 271: 'make', 272: 'model', 50708: 'uniqueModel' }[tag];
      if (field && type === 2 && items > 0 && items <= 256 && !result[field]) {
        const data = items <= 4 ? directory.subarray(valueAt, valueAt + items)
          : await read(file, start + records.getUint32(valueAt, little), items, end);
        if (data) result[field] = shortText(data);
      }
      if (tag === 330 && (type === 4 || type === 13) && items > 0 && items <= MAX_DIRECTORIES) {
        const offsets = items === 1 ? directory.subarray(valueAt, valueAt + 4)
          : await read(file, start + records.getUint32(valueAt, little), items * 4, end);
        for (let i = 0; offsets && i < items; i++) pending.push(view(offsets).getUint32(i * 4, little));
      }
    }
    const next = records.getUint32(count * 12, little);
    if (next) pending.push(next);
  }
  return result;
}

function cameraInfo({ make, model, uniqueModel }) {
  const knownModel = model || uniqueModel;
  if (!knownModel) return {};
  const brand = make.toLowerCase().split(/\s+/)[0];
  const camera = brand && !knownModel.toLowerCase().startsWith(brand) ? `${make} ${knownModel}` : knownModel;
  return { camera, model: knownModel };
}

async function inspectCanonMetadata(file) {
  const pending = [[0, file.size]];
  // Canon CR3 IFD0 sits inside the Canon UUID in the movie metadata, in a CMT1 box.
  let boxes = 0;
  while (pending.length && boxes < 64) {
    let [at, end] = pending.shift();
    while (at + 8 <= end && boxes++ < 64) {
      const header = await read(file, at, 8, end);
      let length = view(header).getUint32(0);
      let start = at + 8;
      if (length === 1) {
        const extended = await read(file, start, 8, end);
        if (!extended) break;
        length = Number(view(extended).getBigUint64(0));
        start += 8;
      }
      if (length === 0) length = end - at;
      if (!Number.isSafeInteger(length) || at + length > end || at + length < start) break;
      const boxEnd = at + length;
      const type = ascii(header, 4, 8);
      if (type === 'moov') pending.push([start, boxEnd]);
      if (type === 'uuid' && start + 16 < boxEnd) pending.push([start + 16, boxEnd]);
      if (type === 'CMT1') {
        const tiff = await read(file, start, 8, boxEnd);
        const marker = tiff && ascii(tiff, 0, 4);
        if (marker === 'II*\0' || marker === 'MM\0*') {
          const little = marker.startsWith('II');
          return cameraInfo(await inspectTiff(file, start, boxEnd, little, view(tiff).getUint32(4, little)));
        }
      }
      at = boxEnd;
    }
  }
  return {};
}

function rawTiffFormat(info, suffix) {
  const make = info.make.toLowerCase();
  if (info.dng) return 'DNG';
  if (make.startsWith('nikon') && (info.cfa || info.compression.has(34713))) return suffix === 'nrw' ? 'NRW' : 'NEF';
  if (make.startsWith('sony') && (info.cfa || info.compression.has(32767))) return suffix === 'sr2' ? 'SR2' : 'ARW';
  if (info.cfa && /^(?:pentax|ricoh)/.test(make) && suffix === 'pef') return 'PEF';
  if (info.cfa && /^(?:samsung)/.test(make) && suffix === 'srw') return 'SRW';
  return info.cfa ? 'TIFF / RAW' : '';
}

const RENDERED_BRANDS = [
  ['AVIF', ['avif', 'avis']], ['HEIC', ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs']],
  ['HEIF', ['mif1', 'msf1']],
];

export async function inspectPhoto(file) {
  const invalid = { kind: 'invalid' };
  if (file.size < 8) return invalid;
  const head = await read(file, 0, Math.min(file.size, 192));
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return { kind: 'image', format: 'JPEG' };
  if (ascii(head, 0, 8) === '\x89PNG\r\n\x1a\n') return { kind: 'image', format: 'PNG' };
  if (ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 12) === 'WEBP') return { kind: 'image', format: 'WebP' };
  if (ascii(head, 0, 16) === 'FUJIFILMCCD-RAW ') {
    if (head.length < 108) return invalid;
    return { kind: 'raw', format: 'RAF', ...cameraInfo({ make: 'FUJIFILM', model: shortText(head.subarray(28, 60)) }) };
  }
  if (ascii(head, 4, 8) === 'ftyp') {
    const length = view(head).getUint32(0);
    if (length < 16 || length > file.size) return invalid;
    const brands = [ascii(head, 8, 12)];
    for (let at = 16; at + 4 <= Math.min(head.length, length); at += 4) brands.push(ascii(head, at, at + 4));
    if (brands.includes('crx ')) return { kind: 'raw', format: 'CR3', ...(await inspectCanonMetadata(file)) };
    const rendered = RENDERED_BRANDS.find(([, types]) => types.some((brand) => brands.includes(brand)));
    if (rendered) return { kind: 'image', format: rendered[0] };
  }
  const marker = ascii(head, 0, 4);
  const makerFormat = { 'IIRO': 'ORF', 'IIRS': 'ORF', 'MMOR': 'ORF', 'IIU\0': 'RW2' }[marker];
  if (marker === 'II*\0' || marker === 'MM\0*' || makerFormat) {
    const little = marker.startsWith('II');
    const info = await inspectTiff(file, 0, file.size, little, view(head).getUint32(4, little));
    if (!info.valid) return invalid;
    const suffix = file.name?.split('.').pop().toLowerCase();
    const canon = marker === 'II*\0' && ascii(head, 8, 12) === 'CR\x02\0' ? 'CR2' : '';
    const format = makerFormat || canon || rawTiffFormat(info, suffix);
    const camera = cameraInfo(info);
    if (format) return { kind: 'raw', format, ...camera };
    // Camera RAW and generic TIFF can share a header. Require more evidence than the filename.
    if (/^(?:dng|nef|nrw|arw|srf|sr2|pef|erf|srw|cr2|orf|rw2|rwl|dcr)$/.test(suffix ?? '')) {
      return { kind: 'unknown', format: 'TIFF', ...camera };
    }
    return { kind: 'image', format: 'TIFF', ...camera };
  }
  return { kind: 'unknown' };
}

// Some older camera EXIF tags add “DIGITAL” to the model Apple lists.
const normalize = (value) => value.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/ digital$/, '');

export function findCameras(models, query) {
  const trimmed = normalize(query);
  const compact = trimmed.replaceAll(' ', '');
  if (compact.length < 2) return [];
  return models.flatMap((row) => {
    const name = normalize(row[0]);
    const joined = name.replaceAll(' ', '');
    const rank = joined === compact ? 0 : name.endsWith(` ${trimmed}`) ? 1 : joined.includes(compact) ? 2 : -1;
    return rank < 0 ? [] : [{ row, rank }];
  }).sort((a, b) => a.rank - b.rank || a.row[0].length - b.row[0].length).slice(0, 12).map(({ row }) => row);
}
