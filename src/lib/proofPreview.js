import { loadPdfjs, openPdfFile, isPdfLike, isImage } from '@/lib/fileSizeCheck';

// Makes the preview images for the review page, in the customer's browser,
// from the file they just uploaded:
//   plain:   their graphic, scaled down to fit a screen
//   overlay: the same, with the piece's graphic template drawn on top at
//            TEMPLATE_OPACITY, so the template's guide lines show
// Both are small JPGs. The customer's file and the template are only read,
// never changed.

const MAX_SIDE = 1600; // longest side of a preview, in pixels
const TEMPLATE_OPACITY = 0.5;

function canvasOfSize(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

function toJpeg(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not make preview'))), 'image/jpeg', 0.85);
  });
}

// Scale that fits a width x height into MAX_SIDE
function fitScale(width, height) {
  return Math.min(1, MAX_SIDE / Math.max(width, height));
}

async function drawImageFile(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = fitScale(img.naturalWidth, img.naturalHeight);
    const canvas = canvasOfSize(img.naturalWidth * scale, img.naturalHeight * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Draws the first page of an open PDF onto a canvas. With `size`, the page is
// stretched to exactly that size (used to lay the template over the graphic).
async function drawPdfPage(doc, size, background) {
  const page = await doc.getPage(1);
  const base = page.getViewport({ scale: 1 });
  const scale = size ? size.width / base.width : fitScale(base.width, base.height);
  const viewport = page.getViewport({ scale });
  const canvas = canvasOfSize(size ? size.width : viewport.width, size ? size.height : viewport.height);
  await page.render({
    canvasContext: canvas.getContext('2d'),
    viewport,
    background,
  }).promise;
  return canvas;
}

async function drawCustomerFile(file) {
  if (isImage(file)) return drawImageFile(file);
  if (isPdfLike(file)) {
    const lib = await loadPdfjs();
    const task = await openPdfFile(file, lib);
    try {
      return await drawPdfPage(await task.promise, null, '#ffffff');
    } finally {
      await task.destroy();
    }
  }
  return null; // a file type we can't draw yet
}

// The template, drawn transparent except for its own marks, at the given size.
// Only PDF templates can be drawn; anything else gives null.
async function drawTemplate(templateUrl, size) {
  if (!templateUrl || !/\.pdf$/i.test(templateUrl.split('?')[0])) return null;
  const res = await fetch(templateUrl);
  if (!res.ok) throw new Error(`Template download failed (${res.status})`);
  const lib = await loadPdfjs();
  const task = lib.getDocument({ data: new Uint8Array(await res.arrayBuffer()), isEvalSupported: false });
  try {
    return await drawPdfPage(await task.promise, size, 'rgba(0,0,0,0)');
  } finally {
    await task.destroy();
  }
}

// Returns { plain, overlay } as JPG blobs. plain is null for file types we
// can't draw; overlay is null when there is no PDF template or it can't load.
export async function makePreviews(file, templateUrl) {
  const graphic = await drawCustomerFile(file);
  if (!graphic) return { plain: null, overlay: null };

  const plain = await toJpeg(graphic);

  let overlay = null;
  try {
    const template = await drawTemplate(templateUrl, { width: graphic.width, height: graphic.height });
    if (template) {
      const ctx = graphic.getContext('2d');
      ctx.globalAlpha = TEMPLATE_OPACITY;
      ctx.drawImage(template, 0, 0);
      ctx.globalAlpha = 1;
      overlay = await toJpeg(graphic);
    }
  } catch (err) {
    console.warn('Could not draw the template overlay:', err);
  }

  return { plain, overlay };
}
