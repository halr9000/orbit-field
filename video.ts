import type { Args } from './app.contract.d.ts';
import { colorField, sampleField } from './fractals';

const framesPerSecond = 24;

type Scene = Args<'renderLoop'>[0];

function join(parts: Uint8Array[]) {
  const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
}

const bytes = (...values: number[]) => Uint8Array.of(...values);
const ascii = (value: string) => Uint8Array.from(value, letter => letter.charCodeAt(0));

function integers(size: 2 | 4, values: number[]) {
  const result = new Uint8Array(size * values.length);
  const view = new DataView(result.buffer);
  for (let i = 0; i < values.length; i++) {
    if (size === 2) view.setUint16(i * size, values[i]);
    else view.setUint32(i * size, values[i]);
  }
  return result;
}

const u16 = (...values: number[]) => integers(2, values);
const u32 = (...values: number[]) => integers(4, values);
const zero = (length: number) => new Uint8Array(length);

function box(type: string, ...payload: Uint8Array[]) {
  const length = payload.reduce((n, part) => n + part.length, 8);
  return join([u32(length), ascii(type), ...payload]);
}

function fullBox(type: string, flags: number, ...payload: Uint8Array[]) {
  return box(type, u32(flags), ...payload);
}

// The exporter uses independent AVC Baseline I_PCM frames. This keeps encoding
// portable without depending on a browser recorder or a platform codec API.
class BitWriter {
  private readonly data: Uint8Array;
  private position = 0;

  constructor(capacity: number) {
    this.data = new Uint8Array(capacity);
  }

  reset() {
    this.position = 0;
  }

  bit(value: number) {
    const index = this.position >> 3;
    const shift = 7 - (this.position & 7);
    if (shift === 7) this.data[index] = 0;
    this.data[index] |= value << shift;
    this.position++;
  }

  bits(value: number, count: number) {
    for (let i = count - 1; i >= 0; i--) this.bit((value >>> i) & 1);
  }

  ue(value: number) {
    const code = value + 1;
    const width = 32 - Math.clz32(code);
    this.bits(code, width * 2 - 1);
  }

  align() {
    while (this.position & 7) this.bit(0);
  }

  raw(source: Uint8Array) {
    this.data.set(source, this.position >> 3);
    this.position += source.length * 8;
  }

  nal(type: number, sample = false) {
    this.bit(1);
    this.align();
    const size = this.position >> 3;
    let escapes = 0;
    let zeros = 0;
    for (let i = 0; i < size; i++) {
      const next = this.data[i];
      if (zeros === 2 && next <= 3) {
        escapes++;
        zeros = 0;
      }
      zeros = next === 0 ? zeros + 1 : 0;
    }

    const start = sample ? 4 : 0;
    const result = new Uint8Array(start + 1 + size + escapes);
    if (sample) new DataView(result.buffer).setUint32(0, result.length - start);
    result[start] = type;
    let out = start + 1;
    zeros = 0;
    for (let i = 0; i < size; i++) {
      const next = this.data[i];
      if (zeros === 2 && next <= 3) {
        result[out++] = 3;
        zeros = 0;
      }
      result[out++] = next;
      zeros = next === 0 ? zeros + 1 : 0;
    }
    return result;
  }
}

function sequenceParameters(width: number, height: number, codedWidth: number, codedHeight: number) {
  const sps = new BitWriter(32);
  sps.bits(66, 8); // Baseline profile
  sps.bits(0xc0, 8);
  sps.bits(42, 8);
  sps.ue(0); // Sequence ID
  sps.ue(0); // Four-bit frame numbers
  sps.ue(2); // Picture order follows decoding order
  sps.ue(1);
  sps.bit(0);
  sps.ue(codedWidth / 16 - 1);
  sps.ue(codedHeight / 16 - 1);
  sps.bit(1); // Frame-coded
  sps.bit(1);
  const cropped = width !== codedWidth || height !== codedHeight;
  sps.bit(cropped ? 1 : 0);
  if (cropped) {
    sps.ue(0);
    sps.ue((codedWidth - width) / 2);
    sps.ue(0);
    sps.ue((codedHeight - height) / 2);
  }
  sps.bit(0);
  return sps.nal(0x67);
}

function pictureParameters() {
  const pps = new BitWriter(16);
  pps.ue(0); // Picture ID
  pps.ue(0); // Sequence ID
  pps.bits(0, 2); // CAVLC, no bottom-field picture-order value
  pps.ue(0); // One slice group
  pps.ue(0);
  pps.ue(0);
  pps.bits(0, 3);
  pps.ue(0); // Signed zero for initial QP, QS and chroma offset
  pps.ue(0);
  pps.ue(0);
  pps.bits(0b100, 3); // Deblocking control present
  return pps.nal(0x68);
}

function makePicture(
  rgba: Uint8ClampedArray, width: number, height: number, codedWidth: number, codedHeight: number,
) {
  const lumaSize = codedWidth * codedHeight;
  const chromaSize = lumaSize / 4;
  const yPlane = new Uint8Array(lumaSize);
  const cbPlane = new Uint8Array(chromaSize);
  const crPlane = new Uint8Array(chromaSize);

  function convert() {
    for (let py = 0; py < codedHeight; py += 2) {
      for (let px = 0; px < codedWidth; px += 2) {
        let red = 0;
        let green = 0;
        let blue = 0;
        for (let dy = 0; dy < 2; dy++) {
          const sourceRow = Math.min(py + dy, height - 1) * width;
          for (let dx = 0; dx < 2; dx++) {
            const at = (sourceRow + Math.min(px + dx, width - 1)) * 4;
            const r = rgba[at];
            const g = rgba[at + 1];
            const b = rgba[at + 2];
            yPlane[(py + dy) * codedWidth + px + dx] = 16 + ((47 * r + 157 * g + 16 * b + 128) >> 8);
            red += r;
            green += g;
            blue += b;
          }
        }
        const index = (py / 2) * (codedWidth / 2) + px / 2;
        cbPlane[index] = 128 + ((-26 * red - 87 * green + 112 * blue + 512) >> 10);
        crPlane[index] = 128 + ((112 * red - 102 * green - 10 * blue + 512) >> 10);
      }
    }
  }

  const macroblocks = lumaSize / 256;
  const writer = new BitWriter(macroblocks * 386 + 32);
  function plane(pixels: Uint8Array, x: number, y: number, stride: number, edge: number) {
    for (let row = 0; row < edge; row++) {
      const offset = (y + row) * stride + x;
      writer.raw(pixels.subarray(offset, offset + edge));
    }
  }

  return (frame: number) => {
    convert();
    writer.reset();
    writer.ue(0); // First macroblock
    writer.ue(2); // I slice
    writer.ue(0); // Picture parameter set
    writer.bits(0, 4); // IDR frame number
    writer.ue(frame % 2);
    writer.bits(0, 2); // Reference picture marking
    writer.ue(0); // Slice QP delta
    writer.ue(1); // Disable deblocking for raw samples
    for (let y = 0; y < codedHeight; y += 16) {
      for (let x = 0; x < codedWidth; x += 16) {
        writer.ue(25); // I_PCM macroblock
        writer.align();
        plane(yPlane, x, y, codedWidth, 16);
        plane(cbPlane, x / 2, y / 2, codedWidth / 2, 8);
        plane(crPlane, x / 2, y / 2, codedWidth / 2, 8);
      }
    }
    return writer.nal(0x65, true);
  };
}

function movieHeader(width: number, height: number, sps: Uint8Array, pps: Uint8Array, frameCount: number, sampleSize: number) {
  const ftyp = box('ftyp', ascii('isom'), u32(512), ascii('isomiso2avc1mp41'));
  const matrix = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);
  const duration = frameCount;
  const config = box('avcC', bytes(1, sps[1], sps[2], sps[3], 0xff, 0xe1), u16(sps.length), sps, bytes(1), u16(pps.length), pps);
  const entry = box('avc1',
    zero(6), u16(1), zero(16), u16(width, height), u32(0x480000, 0x480000, 0), u16(1),
    zero(32), u16(24, 0xffff), config, box('colr', ascii('nclx'), u16(1, 1, 1), bytes(0)),
  );
  const chunk = u32(1, 0); // One chunk, offset filled after assembling the header
  const sampleTables = [
    fullBox('stsd', 0, u32(1), entry),
    fullBox('stts', 0, u32(1, duration, 1)),
    fullBox('stsc', 0, u32(1, 1, duration, 1)),
    fullBox('stsz', 0, u32(sampleSize, duration)),
  ];
  const dataReference = box('dinf', fullBox('dref', 0, u32(1), fullBox('url ', 1)));
  const mediaHead = fullBox('mdhd', 0, u32(0, 0, framesPerSecond, duration), u16(0x55c4, 0));
  const handler = fullBox('hdlr', 0, u32(0), ascii('vide'), zero(12), ascii('VideoHandler'), bytes(0));
  const trackHead = fullBox('tkhd', 7, u32(0, 0, 1, 0, duration), zero(16), matrix, u32(width * 65536, height * 65536));
  const mvhd = fullBox('mvhd', 0, u32(0, 0, framesPerSecond, duration, 0x10000), u16(0x100, 0), zero(8), matrix, zero(24), u32(2));
  function moov() {
    // Append the chunk offset as the last sample table.
    const tables = box('stbl', ...sampleTables, fullBox('stco', 0, chunk));
    const minf = box('minf', fullBox('vmhd', 1, zero(8)), dataReference, tables);
    return box('moov', mvhd, box('trak', trackHead, box('mdia', mediaHead, handler, minf)));
  }
  const offset = ftyp.length + moov().length + 8;
  new DataView(chunk.buffer).setUint32(4, offset);
  const mdat = join([u32(8 + frameCount * sampleSize), ascii('mdat')]);
  return join([ftyp, moov(), mdat]);
}

export async function encodeLoop(
  scene: Scene, canvasWidth: number, canvasHeight: number, cycleMs: number,
  write: (chunk: Uint8Array<ArrayBuffer>, offset: number, total: number) => void | Promise<unknown>,
) {
  const scale = Math.min(1, 512 / Math.max(canvasWidth, canvasHeight), Math.sqrt(144_000 / (canvasWidth * canvasHeight)));
  const width = Math.max(2, Math.floor(canvasWidth * scale / 2) * 2);
  const height = Math.max(2, Math.floor(canvasHeight * scale / 2) * 2);
  const codedWidth = Math.ceil(width / 16) * 16;
  const codedHeight = Math.ceil(height / 16) * 16;
  const field = new Uint16Array(width * height);
  const rgba = new Uint8ClampedArray(width * height * 4);
  const picture = makePicture(rgba, width, height, codedWidth, codedHeight);
  sampleField(field, width, height, scene.study, scene.x, scene.y, scene.span, 1, scene.viewCos, scene.viewSin);

  const frameCount = Math.round(cycleMs * framesPerSecond / 1000);
  function frame(i: number) {
    // Export [phase, phase + 1), one sample per frame. The omitted endpoint
    // is the first frame again, so the transition across the join is one step.
    colorField(rgba, field, scene.palette, scene.phase + i / frameCount);
    return picture(i);
  }

  // The aligned I_PCM blocks contain only studio-range samples, so no
  // color data adds NAL escape bytes. Both IDR headers align to the same size.
  const first = frame(0);
  const sps = sequenceParameters(width, height, codedWidth, codedHeight);
  const pps = pictureParameters();
  const header = movieHeader(width, height, sps, pps, frameCount, first.length);
  const total = header.length + frameCount * first.length;
  await write(header, 0, total);

  let offset = header.length;

  let batch: Uint8Array[] = [first];
  for (let i = 1; i < frameCount; i++) {
    const sample = frame(i);
    if (sample.length !== first.length) throw new Error('Unexpected AVC sample size.');
    batch.push(sample);
    if (batch.length === 3) {
      const chunk = join(batch);
      await write(chunk, offset, total);
      offset += chunk.length;
      batch = [];
    }
  }
  if (batch.length > 0) await write(join(batch), offset, total);
}
