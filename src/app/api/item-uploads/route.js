import { randomUUID } from 'node:crypto';
import { verifyOrderToken, getOrderProducts } from '@/lib/shopify';
import { lineFolderName } from '@/lib/proofFolders';
import { readCustomerUploads, writeCustomerUploads, coveredQuantity } from '@/lib/customerUploads';
import { slotsForItem } from '@/lib/graphicPieces';
import { getDropboxClient } from '@/lib/dropbox';

// The record of what a customer uploaded for each item of an order.
// POST records an upload after the file is in Dropbox; DELETE removes one,
// file and record. Called by the per-item upload page. Access: the order's token.
//
// For items made of graphic pieces, an upload is for one slot (a piece and
// side), and its quantity counts against what that slot needs.

const NOTE_LIMIT = 500;

function badRequest(message = 'Missing or invalid data') {
  return Response.json({ error: message }, { status: 400 });
}

async function readBody(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

// Checks the link and finds the order item the request is about.
async function findItem(orderNumber, token, itemFolder) {
  const isValid = await verifyOrderToken(orderNumber, token);
  if (!isValid) {
    return { error: Response.json({ error: 'Invalid or expired link' }, { status: 403 }) };
  }
  const order = await getOrderProducts(orderNumber);
  const item = order?.items.find(
    (candidate) => candidate.needsGraphics && lineFolderName(candidate) === itemFolder
  );
  if (!item) return { error: badRequest('This item is not part of the order.') };
  return { item };
}

function validOrderAndItem(orderNumber, itemFolder) {
  return /^[A-Za-z0-9-]{1,20}$/.test(orderNumber) && /^[a-z0-9-]{1,60}$/.test(itemFolder);
}

export async function POST(request) {
  const body = await readBody(request);
  if (!body) return badRequest();

  const orderNumber = String(body.orderNumber || '');
  const itemFolder = String(body.itemFolder || '');
  const fileName = String(body.fileName || '').slice(0, 150);
  const quantity = Number(body.quantity);
  const slot = body.slot ? String(body.slot) : '';
  const note = String(body.note || '').trim().slice(0, NOTE_LIMIT);
  const savedPath = body.savedPath ? String(body.savedPath) : '';
  // Where the preview images for the review page were saved, if any
  const previews = {
    plain: body.previews?.plain ? String(body.previews.plain) : '',
    overlay: body.previews?.overlay ? String(body.previews.overlay) : '',
  };

  if (
    !validOrderAndItem(orderNumber, itemFolder) ||
    !fileName ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    (slot && !/^[a-z0-9-]{1,120}$/.test(slot))
  ) {
    return badRequest();
  }

  // The saved file must be inside this item's own folder.
  const itemPrefix = `/${orderNumber}/Customer/${itemFolder}/`.toLowerCase();
  if (savedPath && (!savedPath.toLowerCase().startsWith(itemPrefix) || savedPath.includes('..'))) {
    return badRequest();
  }
  // And previews inside this item's folder of Previews.
  const previewPrefix = `/${orderNumber}/Previews/${itemFolder}/`.toLowerCase();
  for (const path of Object.values(previews)) {
    if (path && (!path.toLowerCase().startsWith(previewPrefix) || path.includes('..'))) {
      return badRequest();
    }
  }

  try {
    const { item, error } = await findItem(orderNumber, body.token, itemFolder);
    if (error) return error;

    // Items made of pieces take uploads per slot; other items per item.
    const slots = slotsForItem(item);
    let needed = item.quantity;
    if (slots.length > 0) {
      const target = slots.find((candidate) => candidate.key === slot);
      if (!target) return badRequest('This piece is not part of the item.');
      needed = target.needed;
    } else if (slot) {
      return badRequest();
    }

    const state = await readCustomerUploads(orderNumber);
    const uploads = state.items[itemFolder] || [];
    const sameSlot = uploads.filter((upload) => (upload.slot || '') === slot);
    const remaining = needed - coveredQuantity(sameSlot);
    if (quantity > remaining) {
      return badRequest(
        remaining < 1
          ? 'This already has all the graphics it needs.'
          : `Only ${remaining} more ${remaining === 1 ? 'graphic is' : 'graphics are'} needed here.`
      );
    }

    uploads.push({
      id: randomUUID(),
      fileName,
      quantity,
      ...(slot ? { slot } : {}),
      ...(note ? { note } : {}),
      ...(savedPath ? { savedPath } : {}),
      ...(previews.plain || previews.overlay ? { previews } : {}),
      uploadedAt: new Date().toISOString(),
    });
    state.items[itemFolder] = uploads;
    await writeCustomerUploads(orderNumber, state);

    return Response.json({ uploads: forPage(uploads) });
  } catch (err) {
    console.error('Item uploads error:', err);
    return Response.json({ error: 'Could not save this upload right now' }, { status: 500 });
  }
}

export async function DELETE(request) {
  const body = await readBody(request);
  if (!body) return badRequest();

  const orderNumber = String(body.orderNumber || '');
  const itemFolder = String(body.itemFolder || '');
  const uploadId = String(body.uploadId || '');
  if (!validOrderAndItem(orderNumber, itemFolder) || !uploadId) return badRequest();

  try {
    const { error } = await findItem(orderNumber, body.token, itemFolder);
    if (error) return error;

    const state = await readCustomerUploads(orderNumber);
    const uploads = state.items[itemFolder] || [];

    // Uploads saved before ids existed are addressed as "legacy-<position>".
    const legacy = uploadId.match(/^legacy-(\d+)$/);
    const index = legacy
      ? (uploads[Number(legacy[1])] && !uploads[Number(legacy[1])].id ? Number(legacy[1]) : -1)
      : uploads.findIndex((upload) => upload.id === uploadId);
    if (index < 0) {
      return badRequest('This upload was already removed. Refresh the page.');
    }

    const [removed] = uploads.splice(index, 1);

    // Delete the file itself. Older records don't know if Dropbox renamed the
    // file, so for those use the name it was uploaded under.
    const filePath =
      removed.savedPath ||
      `/${orderNumber}/Customer/${itemFolder}/${removed.slot ? `${removed.slot}/` : ''}${removed.fileName}`;
    const dbx = getDropboxClient();
    for (const path of [filePath, removed.previews?.plain, removed.previews?.overlay]) {
      if (!path) continue;
      try {
        await dbx.filesDeleteV2({ path });
      } catch (err) {
        if (err?.status !== 409) throw err; // 409: already gone, which is fine
      }
    }

    state.items[itemFolder] = uploads;
    await writeCustomerUploads(orderNumber, state);

    return Response.json({ uploads: forPage(uploads) });
  } catch (err) {
    console.error('Remove upload error:', err);
    return Response.json({ error: 'Could not remove this upload right now' }, { status: 500 });
  }
}

// What the page needs to know about each upload
function forPage(uploads) {
  return uploads.map((upload, i) => ({
    id: upload.id || `legacy-${i}`,
    fileName: upload.fileName,
    note: upload.note || '',
    quantity: upload.quantity,
    slot: upload.slot || '',
  }));
}
