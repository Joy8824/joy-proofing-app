import { getDropboxClient, DBX_ROOT } from '@/lib/dropbox';
import { verifyOrderToken } from '@/lib/shopify';

const FOLDER_CONFIG = {
  customer: { path: 'Customer', label: 'Customer uploaded graphic', linkTarget: 'folder' },
  proof: { path: 'Proof', label: 'Proof uploaded', linkTarget: 'file' },
  finishedphotos: { path: 'Finished Photos', label: 'Finished photos added', linkTarget: 'folder' },
};

export async function POST(request) {
  const formData = await request.formData();
  const file = formData.get('file');
  const orderNumber = formData.get('orderNumber');
  const folderType = formData.get('folderType');
  const token = formData.get('token');
  const notify = formData.get('notify') !== 'false';

  const config = FOLDER_CONFIG[folderType];
  if (!file || !orderNumber || !config) {
    return Response.json({ error: 'Missing or invalid data' }, { status: 400 });
  }

  try {
    const isValid = await verifyOrderToken(orderNumber, token);
    if (!isValid) {
      return Response.json({ error: 'Invalid or expired link' }, { status: 403 });
    }
  } catch (err) {
    console.error('Token verification error:', err);
    return Response.json({ error: 'Could not verify link right now' }, { status: 500 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const dbx = getDropboxClient();
  const filePath = `${DBX_ROOT}/${orderNumber}/${config.path}/${file.name}`;

  try {
    await dbx.filesUpload({
      path: filePath,
      contents: buffer,
      mode: { '.tag': 'add' },
      autorename: true,
    });

    if (notify) {
      const linkPath = config.linkTarget === 'folder'
        ? `${DBX_ROOT}/${orderNumber}/${config.path}`
        : filePath;

      let shareUrl;
      try {
        const linkResult = await dbx.sharingCreateSharedLinkWithSettings({ path: linkPath });
        shareUrl = linkResult.result.url;
      } catch {
        const existing = await dbx.sharingListSharedLinks({ path: linkPath, direct_only: true });
        shareUrl = existing.result.links[0]?.url;
      }

      const uploadDate = new Date().toLocaleDateString('en-US', {
        year: 'numeric', month: 'long', day: 'numeric',
      });

      await fetch(process.env.MAKE_DECISION_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderNumber, folderType,
          fileLink: shareUrl, uploadDate, label: config.label,
        }),
      });
    }

    return Response.json({ success: true });
  } catch (err) {
    console.error('Upload error:', err);
    return Response.json({ error: 'Upload failed' }, { status: 500 });
  }
}