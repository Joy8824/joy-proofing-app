import { getDropboxClient, DBX_ROOT } from '@/lib/dropbox';
import { verifyOrderToken } from '@/lib/shopify';

const FOLDER_CONFIG = {
  customer: { path: 'Customer', label: 'Customer uploaded graphic' },
  proof: { path: 'Proof', label: 'Proof uploaded' },
  finishedphotos: { path: 'Finished Photos', label: 'Finished photos added' },
};

export async function POST(request) {
  const { orderNumber, folderType, fileName, token, comment, ccEmails } = await request.json();
  const config = FOLDER_CONFIG[folderType];

  if (!orderNumber || !config) {
    return Response.json({ error: 'Missing or invalid data' }, { status: 400 });
  }

    if (!(await verifyOrderToken(orderNumber, token))) {
    return Response.json({ error: 'Invalid or expired link' }, { status: 403 });
  }


  const dbx = getDropboxClient();
  const folderPath = `${DBX_ROOT}/${orderNumber}/${config.path}`;

  async function getShareUrl(path) {
    try {
      const linkResult = await dbx.sharingCreateSharedLinkWithSettings({ path });
      return linkResult.result.url;
    } catch {
      const existing = await dbx.sharingListSharedLinks({ path, direct_only: true });
      return existing.result.links[0]?.url;
    }
  }

  const folderLink = await getShareUrl(folderPath);

  let proofFileLink = null;
  if (folderType === 'proof' && fileName) {
    proofFileLink = await getShareUrl(`${folderPath}/${fileName}`);
  }

  const uploadDate = new Date().toLocaleDateString('en-US', {
    year: 'numeric', month: 'long', day: 'numeric',
  });

  await fetch(process.env.MAKE_PROOFING_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      orderNumber, folderType,
      fileLink: folderLink,
      proofFileLink,
      uploadDate, label: config.label,
      comment: comment || '', ccEmails: ccEmails || '',
    }),
  });

  return Response.json({ success: true });
}