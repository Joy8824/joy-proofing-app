import { getDropboxClient, DBX_ROOT } from '@/lib/dropbox';
import { verifyOrderToken, getOrderStage } from '@/lib/shopify';
import { PROOF_UPLOAD_STAGE } from '@/lib/proofStage';

const FOLDER_CONFIG = {
  customer: { path: 'Customer' },
  proof: { path: 'Proof' },
  finishedphotos: { path: 'Finished Photos' },
};

function safeName(name) {
  return String(name)
    .replace(/[\\/\u0000-\u001f]/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 150);
}

export async function POST(request) {
  let formData;
  try {
    formData = await request.formData();
  } catch (err) {
    console.error('FormData parse error:', err);
    return Response.json({ error: 'Failed to read upload data' }, { status: 400 });
  }

  const chunk = formData.get('chunk');
  const orderNumber = formData.get('orderNumber');
  const folderType = formData.get('folderType');
  const fileName = safeName(formData.get('fileName') || '');
  const token = formData.get('token');
  const offset = Number(formData.get('offset'));
  const action = formData.get('action');
  const sessionId = formData.get('sessionId');

  const config = FOLDER_CONFIG[folderType];
  if (!chunk || !orderNumber || !config || !fileName) {
    return Response.json({ error: 'Missing or invalid data' }, { status: 400 });
  }
  if (!/^[A-Za-z0-9-]{1,20}$/.test(String(orderNumber))) {
  return Response.json({ error: 'Missing or invalid data' }, { status: 400 });
}

    if (action === 'start' || action === 'single' || action === 'finish') {
    try {
      const isValid = await verifyOrderToken(orderNumber, token);
      if (!isValid) {
        return Response.json({ error: 'Invalid or expired link' }, { status: 403 });
      }
      if (folderType === 'proof') {
        const stage = await getOrderStage(orderNumber);
        if (stage !== PROOF_UPLOAD_STAGE) {
          return Response.json(
            { error: 'This order is not ready for a proof upload yet.' },
            { status: 403 }
          );
        }
      }
    } catch (err) {
      console.error('Token verification error:', err);
      return Response.json({ error: 'Could not verify link right now' }, { status: 500 });
    }

  }

  const buffer = Buffer.from(await chunk.arrayBuffer());
  const dbx = getDropboxClient();
  const filePath = `${DBX_ROOT}/${orderNumber}/${config.path}/${fileName}`;

  try {
    if (action === 'single') {
      await dbx.filesUpload({ path: filePath, contents: buffer, mode: { '.tag': 'add' }, autorename: true });
      if (folderType === 'proof') {
        try {
          await dbx.filesDeleteV2({ path: `${DBX_ROOT}/${orderNumber}/Proof/.decision.json` });
        } catch {
          // nothing to delete, that's fine
        }
      }
      return Response.json({ success: true });
    }
    if (action === 'start') {
      const result = await dbx.filesUploadSessionStart({ contents: buffer, close: false });
      return Response.json({ sessionId: result.result.session_id });
    }
    if (action === 'append') {
      await dbx.filesUploadSessionAppendV2({ cursor: { session_id: sessionId, offset }, contents: buffer, close: false });
      return Response.json({ success: true });
    }
    if (action === 'finish') {
      await dbx.filesUploadSessionFinish({
        cursor: { session_id: sessionId, offset },
        commit: { path: filePath, mode: { '.tag': 'add' }, autorename: true },
        contents: buffer,
      });
      if (folderType === 'proof') {
        try {
          await dbx.filesDeleteV2({ path: `${DBX_ROOT}/${orderNumber}/Proof/.decision.json` });
        } catch {
          // nothing to delete, that's fine
        }
      }
      return Response.json({ success: true });
    }
    return Response.json({ error: 'Unknown action' }, { status: 400 });
  } catch (err) {
    console.error('Chunk upload error:', err);
    return Response.json({ error: 'Upload failed' }, { status: 500 });
  }
}