// Checks a customer's file against the size of the graphic piece it is for,
// in the customer's browser, before anything is uploaded.
//
// PDFs (and Illustrator files saved with PDF content): the page size must
// match the piece. Images (JPG, PNG, WEBP and other types a browser can open):
// the proportions must match (or, for pieces sized
// in pixels, the exact pixel size); an image whose resolution at the piece's
// size is below MIN_DPI only gets a note. A file that can't be checked (another
// file type, or one that can't be read) is blocked, with a request for a PDF,
// JPG or PNG.
// The file itself is only read, never changed.

const POINTS_PER_INCH = 72;
const MM_PER_INCH = 25.4;
// Below this resolution at the piece's printed size, the customer gets a note
// that quality may suffer. The upload is still allowed.
const MIN_DPI = 100;

let pdfjsPromise = null;

// The PDF library is large, so it is loaded only the first time a PDF is checked.
export function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist').then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = new URL(
        'pdfjs-dist/build/pdf.worker.min.mjs',
        import.meta.url
      ).toString();
      return pdfjs;
    });
  }
  return pdfjsPromise;
}

export function isPdfLike(file) {
  const name = (file?.name || '').toLowerCase();
  return file?.type === 'application/pdf' || name.endsWith('.pdf') || name.endsWith('.ai');
}

// Opens a PDF from a local file, reading only the parts of the file it needs,
// so large files are quick. Returns the pdf.js loading task; call
// task.destroy() when done.
export async function openPdfFile(file, lib) {
  const initialLength = Math.min(file.size, 256 * 1024);
  const initialData = new Uint8Array(await file.slice(0, initialLength).arrayBuffer());
  const transport = new lib.PDFDataRangeTransport(file.size, initialData);
  transport.requestDataRange = (begin, end) => {
    file
      .slice(begin, end)
      .arrayBuffer()
      .then((buffer) => transport.onDataRange(begin, new Uint8Array(buffer)));
  };

  return lib.getDocument({
    range: transport,
    length: file.size,
    disableAutoFetch: true,
    disableStream: true,
    isEvalSupported: false,
  });
}

// Reads the size of a PDF's first page, in inches, as it would be shown or
// printed (rotation included). Returns { width, height, pages }.
export async function readPdfPageSize(file, pdfjs) {
  const lib = pdfjs || (await loadPdfjs());
  const task = await openPdfFile(file, lib);
  const doc = await task.promise;
  try {
    const page = await doc.getPage(1);
    const [x1, y1, x2, y2] = page.view;
    const userUnit = page.userUnit || 1;
    let width = (Math.abs(x2 - x1) * userUnit) / POINTS_PER_INCH;
    let height = (Math.abs(y2 - y1) * userUnit) / POINTS_PER_INCH;
    if (page.rotate % 180 !== 0) [width, height] = [height, width];
    return { width, height, pages: doc.numPages };
  } finally {
    await task.destroy();
  }
}

export function isImage(file) {
  const name = (file?.name || '').toLowerCase();
  return (file?.type || '').startsWith('image/') || /\.(jpe?g|png|webp|gif|avif|bmp)$/.test(name);
}

// An image's width and height in pixels, read from its header. Used when the
// browser can't open the image, which happens with very large files. PNG and
// JPG only; anything else gives null.
export function readHeaderSize(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // PNG: the IHDR chunk right after the signature holds width and height
  if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50) {
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }

  // JPG: walk the segments to the frame header (SOF), which holds the size
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let pos = 2;
    while (pos + 9 <= bytes.length && bytes[pos] === 0xff) {
      const marker = bytes[pos + 1];
      const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
      if (isFrame) {
        return { width: view.getUint16(pos + 7), height: view.getUint16(pos + 5) };
      }
      pos += 2 + view.getUint16(pos + 2);
    }
  }
  return null;
}

// An image's width and height in pixels, as it displays
function readImageSize(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read image'));
    };
    img.src = url;
  });
}

// Checks an image's pixel size against a piece. `size` is { width, height } in
// pixels.
export function checkImageSize(size, slot) {
  const got = `${size.width} × ${size.height} px`;

  if (slot.unit === 'px') {
    if (size.width === slot.width && size.height === slot.height) return { status: 'ok' };
    return {
      status: 'mismatch',
      message: `This file is the wrong size. It needs to be ${slot.width} × ${slot.height} px, and your file is ${got}.`,
    };
  }

  const expected = pieceSizeInInches(slot);
  if (!expected) return { status: 'skipped' };

  const unit = slot.unit === 'mm' ? 'mm' : 'in';
  const need = `${formatInches(expected.width, unit)} × ${formatInches(expected.height, unit)} ${unit}`;
  const ratioOff = Math.abs(size.width / size.height / (expected.width / expected.height) - 1);
  if (ratioOff > 0.01) {
    return {
      status: 'mismatch',
      message: `This file is the wrong shape. It needs the same proportions as ${need}, and your file is ${got}.`,
    };
  }

  // Right shape. Note it if the image's resolution at the piece's size
  // (pixels per inch when printed) is low.
  const printDpi = size.width / expected.width;
  if (printDpi < MIN_DPI) {
    return {
      status: 'ok',
      warning: 'Disclaimer: DPI does not meet requirement. Proceed at your own risk.',
    };
  }
  return { status: 'ok' };
}

// The piece's size in inches, or null if it can't be compared to a PDF
// (pieces sized in pixels, or with no size entered).
function pieceSizeInInches(slot) {
  if (!slot?.width || !slot?.height) return null;
  if (slot.unit === 'in') return { width: slot.width, height: slot.height };
  if (slot.unit === 'mm') return { width: slot.width / MM_PER_INCH, height: slot.height / MM_PER_INCH };
  return null;
}

// Allowed difference: 0.1 in, or 0.5% on large pieces
function close(a, b) {
  return Math.abs(a - b) <= Math.max(0.1, b * 0.005);
}

function formatInches(value, unit) {
  const shown = unit === 'mm' ? value * MM_PER_INCH : value;
  return String(Math.round(shown * 100) / 100);
}

// Checks a file against a slot. Returns:
//   { status: 'ok', warning? }  matches the piece; warning: a note to show
//   { status: 'mismatch', message }  wrong size, or a file we can't check:
//                                    the upload should be blocked
//   { status: 'skipped' }   a piece with no size to check against
const CANT_CHECK = {
  status: 'mismatch',
  message: "We couldn't check this file. Please upload a PDF, JPG or PNG.",
};

export async function checkFileSize(file, slot, pdfjs) {
  if (!slot?.width || !slot?.height) return { status: 'skipped' };

  if (isImage(file)) {
    try {
      let size;
      try {
        size = await readImageSize(file);
      } catch {
        const header = new Uint8Array(await file.slice(0, 1024 * 1024).arrayBuffer());
        size = readHeaderSize(header);
        if (!size) throw new Error('Could not read image size');
      }
      return checkImageSize(size, slot);
    } catch (err) {
      console.warn('Could not read image size:', err);
      return CANT_CHECK;
    }
  }

  if (!isPdfLike(file)) return CANT_CHECK;
  const expected = pieceSizeInInches(slot);
  if (!expected) return { status: 'skipped' }; // a PDF for a piece sized in pixels

  let actual;
  try {
    actual = await readPdfPageSize(file, pdfjs);
  } catch (err) {
    console.warn('Could not read PDF size:', err);
    return CANT_CHECK;
  }

  if (close(actual.width, expected.width) && close(actual.height, expected.height)) {
    return { status: 'ok', actual };
  }

  const unit = slot.unit === 'mm' ? 'mm' : 'in';
  const need = `${formatInches(expected.width, unit)} × ${formatInches(expected.height, unit)} ${unit}`;
  const got = `${formatInches(actual.width, unit)} × ${formatInches(actual.height, unit)} ${unit}`;
  const scaleNote = slot.scale && slot.scale !== 100 ? ` (the template is at ${slot.scale}% scale)` : '';

  return {
    status: 'mismatch',
    actual,
    message: `This file is the wrong size. It needs to be ${need}${scaleNote}, and your file is ${got}.`,
  };
}
