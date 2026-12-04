import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { paint, studies } from '../fractals';

function png(width: number, height: number, pixels: Uint8ClampedArray) {
  const chunk = (name: string, payload: Buffer) => {
    const type = Buffer.from(name);
    const data = Buffer.concat([type, payload]);
    const result = Buffer.alloc(payload.length + 12);
    result.writeUInt32BE(payload.length);
    data.copy(result, 4);
    result.writeUInt32BE(crc32(data), result.length - 4);
    return result;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 1;
    let previous = [0, 0, 0];
    for (let x = 0; x < width; x++) {
      for (let channel = 0; channel < 3; channel++) {
        const value = pixels[(y * width + x) * 4 + channel];
        raw[y * stride + 1 + x * 3 + channel] = value - previous[channel];
        previous[channel] = value;
      }
    }
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync('assets', { recursive: true });
function studyImage(index: number, width: number, height: number, name: string) {
  const study = studies[index];
  const pixels = new Uint8ClampedArray(width * height * 4);
  paint(pixels, width, height, index, study.x, study.y, study.span, study.palette);
  writeFileSync(`assets/${name}.png`, png(width, height, pixels));
}
studyImage(0, 1280, 720, 'first-frame');
studies.forEach(({ id }, i) => studyImage(i, 230, 96, id));
