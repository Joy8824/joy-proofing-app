const CHUNK_SIZE = 4 * 1024 * 1024;

// options.itemFolder (optional): upload into that item's own subfolder of the
// order's Customer folder. Leave it out for the usual single-folder upload.
// options.slot (optional, with itemFolder): a further subfolder for one piece
// and side of the item, such as "1-sego-lightbox-100x225-front".
// Returns { path }: where Dropbox saved the file.
export async function uploadFileInChunks(file, orderNumber, folderType, token, onProgress, options = {}) {
  const totalChunks = Math.ceil(file.size / CHUNK_SIZE);
  let sessionId = null;
  let offset = 0;
  let savedPath = null;

  for (let i = 0; i < totalChunks; i++) {
    const start = i * CHUNK_SIZE;
    const end = Math.min(start + CHUNK_SIZE, file.size);
    const chunk = file.slice(start, end);

    let action;
    if (totalChunks === 1) action = 'single';
    else if (i === 0) action = 'start';
    else if (i === totalChunks - 1) action = 'finish';
    else action = 'append';

    const formData = new FormData();
    formData.append('chunk', chunk);
    formData.append('orderNumber', orderNumber);
    formData.append('folderType', folderType);
    formData.append('fileName', file.name);
    formData.append('token', token);
    formData.append('offset', String(offset));
    formData.append('action', action);
    if (options.itemFolder) formData.append('itemFolder', options.itemFolder);
    if (options.slot) formData.append('slot', options.slot);
    if (sessionId) formData.append('sessionId', sessionId);

    const res = await fetch('/api/upload-chunk', { method: 'POST', body: formData });
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error || 'Upload failed');
    }
    const data = await res.json();
    if (action === 'start') sessionId = data.sessionId;
    if (data.path) savedPath = data.path;
    offset += chunk.size;
    if (onProgress) onProgress(offset / file.size);
  }
  return { path: savedPath };
}