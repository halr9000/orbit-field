export const studies = [
  { id: 'julia', name: 'Julia', x: 0.02, y: 0.025, span: 1.84, palette: 0 },
  { id: 'mandelbrot', name: 'Mandelbrot', x: -0.64, y: 0, span: 2.55, palette: 1 },
  { id: 'ship', name: 'Burning Ship', x: -1.754, y: -0.035, span: 0.136, palette: 2 },
  { id: 'newton', name: 'Newton', x: -0.08, y: 0.01, span: 2.1, palette: 0 },
  { id: 'tricorn', name: 'Tricorn', x: -0.22, y: 0, span: 2.9, palette: 3 },
  { id: 'phoenix', name: 'Phoenix', x: 0, y: 0, span: 4.1, palette: 1 },
] as const;

const palettes = [
  ['130b21', '26113f', '532775', '955bc0', 'e4b8ef', 'fff1d2', 'f39e69', '953858', '40204e'],
  ['06161d', '0a2a3d', '105264', '208e90', '80d9b5', 'ecffe6', '78bacb', '324576', '152945'],
  ['1c0b17', '3e1424', '6b2534', 'ac473a', 'ed9355', 'fff1c0', 'f7825c', '974066', '422039'],
  ['100f26', '231a52', '463787', '796ec1', 'c0bcfb', 'fef1ff', 'aca5ef', '6465a0', '33315a'],
];

const rampSize = 2048;
const cycleSize = rampSize + 256;
const inside = rampSize;
const interiorColor = 0xff200e15;
const ramps = palettes.map((stops) => {
  const rgb = stops.map((stop) => Number.parseInt(stop, 16));
  return Uint32Array.from({ length: cycleSize }, (_, i) => {
    const position = i < rampSize
      ? i * (rgb.length - 1) / (rampSize - 1)
      : rgb.length - 1 + (i - rampSize + 1) / (cycleSize - rampSize + 1);
    const from = Math.floor(position);
    const blend = position - from;
    const a = rgb[from];
    const b = rgb[(from + 1) % rgb.length];
    const r = Math.round((a >>> 16) * (1 - blend) + (b >>> 16) * blend);
    const g = Math.round((a >>> 8 & 255) * (1 - blend) + (b >>> 8 & 255) * blend);
    const blue = Math.round((a & 255) * (1 - blend) + (b & 255) * blend);
    return (255 << 24) | (blue << 16) | (g << 8) | r;
  });
});

export function sampleField(
  field: Uint16Array, width: number, height: number, study: number,
  centerX: number, centerY: number, span: number, stride = 1, viewCos = 1, viewSin = 0,
) {
  const step = span / Math.min(height, width * 1.42);
  const limit = Math.min(290, 115 + Math.max(0, Math.ceil(Math.log2(studies[study].span / span) * 10)));
  for (let row = 0; row < height; row += stride) {
    const dy = (row + stride * 0.5 - height * 0.5) * step;
    const rowX = centerX + dy * viewSin;
    const rowY = centerY - dy * viewCos;
    const rowStart = row * width;
    for (let col = 0; col < width; col += stride) {
      const dx = (col + stride * 0.5 - width * 0.5) * step;
      const x = rowX + dx * viewCos;
      const y = rowY + dx * viewSin;
      const shade = study === 3 ? newton(x, y) : escape(study, x, y, limit);
      if (stride === 1) field[rowStart + col] = shade;
      else field.fill(shade, rowStart + col, rowStart + Math.min(col + stride, width));
    }
    for (let offset = 1; offset < stride && row + offset < height; offset++) {
      field.copyWithin(rowStart + offset * width, rowStart, rowStart + width);
    }
  }
}

export function colorField(data: Uint8ClampedArray, field: Uint16Array, palette: number, phase: number) {
  const pixels = new Uint32Array(data.buffer, data.byteOffset, field.length);
  const shift = Math.round(phase * cycleSize) % cycleSize;
  const ramp = ramps[palette];
  for (let i = 0; i < field.length; i++) {
    const shade = field[i];
    const shifted = shade + shift;
    pixels[i] = shade === inside ? interiorColor : ramp[shifted < cycleSize ? shifted : shifted - cycleSize];
  }
}

export function paint(
  data: Uint8ClampedArray, width: number, height: number, study: number,
  centerX: number, centerY: number, span: number, palette: number,
) {
  const field = new Uint16Array(width * height);
  sampleField(field, width, height, study, centerX, centerY, span);
  colorField(data, field, palette, 0);
}

function escape(study: number, x: number, y: number, limit: number) {
  let real = 0;
  let imag = 0;
  let cReal = x;
  let cImag = y;
  let priorReal = 0;
  let priorImag = 0;
  if (study === 0 || study === 5) {
    real = x;
    imag = y;
    cReal = study === 0 ? -0.74543 : 0.5667;
    cImag = study === 0 ? 0.11301 : 0;
  }
  if (study === 1) {
    const dx = x - 0.25;
    const q = dx * dx + y * y;
    if (q * (q + dx) <= 0.25 * y * y || (x + 1) ** 2 + y * y < 0.0625) return inside;
  }
  let radius = real * real + imag * imag;
  let i = 0;
  while (i < limit && radius < 256) {
    const difference = real * real - imag * imag;
    let product = 2 * real * imag;
    if (study === 2) product = Math.abs(product);
    if (study === 4) product = -product;
    if (study === 5) {
      const nextReal = difference + cReal - 0.5 * priorReal;
      const nextImag = product + cImag - 0.5 * priorImag;
      priorReal = real;
      priorImag = imag;
      real = nextReal;
      imag = nextImag;
    } else {
      real = difference + cReal;
      imag = product + cImag;
    }
    radius = real * real + imag * imag;
    i++;
  }
  if (i === limit) return inside;
  const smooth = i + 1 - Math.log2(Math.log2(Math.max(2, radius)) * 0.5);
  const tone = Math.max(0, Math.log1p(smooth * 0.15) * 0.44);
  const cycle = tone <= 0.72 ? tone : 0.72 + (tone - 0.72) % 0.28;
  return Math.floor(cycle * (rampSize - 1));
}

function newton(real: number, imag: number) {
  for (let i = 0; i < 46; i++) {
    const realSquared = real * real;
    const imagSquared = imag * imag;
    const magnitude = realSquared + imagSquared;
    if (magnitude < 1e-14) break;
    const inverse = 1 / (3 * magnitude * magnitude);
    const nextReal = (2 / 3) * real + (realSquared - imagSquared) * inverse;
    const nextImag = (2 / 3) * imag - 2 * real * imag * inverse;
    if ((nextReal - real) ** 2 + (nextImag - imag) ** 2 < 1e-11) {
      const root = nextReal > 0 ? 0 : nextImag > 0 ? 1 : 2;
      const tone = 0.14 + root * 0.12 + 0.44 * (1 - Math.exp(-Math.max(0, i - 2) * 0.076));
      return Math.floor(tone * (rampSize - 1));
    }
    real = nextReal;
    imag = nextImag;
  }
  return 0;
}
