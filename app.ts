import type { Answer, Args, Ctx2D, Draw, Sources } from './app.contract.d.ts';
import { colorField, sampleField, studies } from './fractals';
import { encodeLoop } from './video';

const imagePath = 'app:/tmp/orbit-field.png';
const videoPath = 'app:/tmp/orbit-field.mp4';

export const grants = 'fs.read app:/tmp/orbit-field.png\nfs.write app:/tmp/orbit-field.png\nfs.read app:/tmp/orbit-field.mp4\nfs.write app:/tmp/orbit-field.mp4';
export const surfaces = { fractal: 2 };

type FieldView = Omit<Args<'renderLoop'>[0], 'palette' | 'phase'>;
let bitmap: ReturnType<Ctx2D['createImageData']> | undefined;
let field = new Uint16Array(0);
let rendered: FieldView | undefined;
let renderedStride = 0;

function sameView(a: FieldView, b: FieldView) {
  return a.study === b.study && a.x === b.x && a.y === b.y && a.span === b.span
    && a.viewCos === b.viewCos && a.viewSin === b.viewSin;
}

export const draw: Draw = (_surface, [scene, moving], context, frame) => {
  const { width, height } = frame;
  if (width < 2 || height < 2) return false;

  if (!bitmap || bitmap.width !== width || bitmap.height !== height) {
    bitmap = context.createImageData(width, height);
    field = new Uint16Array(width * height);
    rendered = undefined;
  }
  const stride = moving ? Math.max(2, Math.ceil(Math.sqrt(width * height / 100_000))) : 1;
  if (!rendered || !sameView(scene, rendered) || renderedStride !== stride) {
    sampleField(field, width, height, scene.study, scene.x, scene.y, scene.span, stride, scene.viewCos, scene.viewSin);
    rendered = scene;
    renderedStride = stride;
  }
  colorField(bitmap.data, field, scene.palette, scene.phase);
  context.putImageData(bitmap, 0, 0);
  return false;
};

function exportName(study: number, extension: 'png' | 'mp4') {
  const name = studies[study].name.toLowerCase().replaceAll(' ', '-');
  const stamp = new Date().toISOString().replaceAll(':', '-');
  const suffix = crypto.randomUUID().slice(-12);
  return `orbit-field-${name}-${stamp}-${suffix}.${extension}`;
}

const sources: Sources = {
  async capture([study]) {
    try {
      const filename = exportName(study, 'png');
      const image = await captureCanvas('fractal', imagePath);
      return { path: image.path, filename, video: false, error: '' };
    } catch {
      return { path: '', filename: '', video: false, error: 'Could not prepare the image. Try exporting again.' };
    }
  },
  async renderLoop([scene, width, height, cycleMs], _store, storage) {
    try {
      const filename = exportName(scene.study, 'mp4');
      const web = exactHost() === 'web';
      let video: Uint8Array<ArrayBuffer> | undefined;
      await encodeLoop(scene, width, height, cycleMs, (chunk, offset, total) => {
        // The browser's file store rewrites the whole file on every append.
        // Native builds can stream to disk without holding the complete video.
        if (web) {
          video ??= new Uint8Array(total);
          video.set(chunk, offset);
          return;
        }
        return offset === 0 ? storage.fs.writeFile(videoPath, chunk) : storage.fs.appendFile(videoPath, chunk);
      });
      if (video) await storage.fs.writeFile(videoPath, video);
      return { path: videoPath, filename, video: true, error: '' };
    } catch {
      return { path: '', filename: '', video: true, error: 'Could not prepare the video. Try exporting again.' };
    }
  },
};

export const answer: Answer = (source, args, store, storage, native) => sources[source](args, store, storage, native);
