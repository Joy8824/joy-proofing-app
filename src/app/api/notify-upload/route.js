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

  const note = (comment || '').trim();
  const noteHtml = note
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br>');
  const commentHtml = note
    ? `<tr><td style="padding-bottom:22px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td width="4" bgcolor="#719a00" style="width:4px;background-color:#719a00;">&nbsp;</td><td bgcolor="#f4f6ee" style="background-color:#f4f6ee;padding:14px 18px;font-family:Arial,Helvetica,sans-serif;"><div style="font-size:12px;line-height:14px;font-weight:bold;letter-spacing:0.6px;text-transform:uppercase;color:#4f7000;">Note from your graphic rep</div><div style="font-size:15px;line-height:22px;color:#4a4a4a;margin-top:6px;">${noteHtml}</div><div style="font-size:13px;line-height:18px;color:#6b6b6b;margin-top:8px;">You can also see this note on your review page.</div></td></tr></table></td></tr>`
    : '';

  if (folderType === 'proof') {
    try {
      await dbx.filesUpload({
        path: `${folderPath}/.proof-note.json`,
        contents: Buffer.from(JSON.stringify({ comment: note })),
        mode: { '.tag': 'overwrite' },
      });
    } catch (err) {
      console.error('Proof note save error:', err);
    }
  }

  await fetch(process.env.MAKE_PROOFING_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      orderNumber, folderType,
      fileLink: folderLink,
      proofFileLink,
      uploadDate, label: config.label,
      comment: comment || '', commentHtml, ccEmails: ccEmails ? ccEmails.split(',') : [],
    }),
  });

  return Response.json({ success: true });
}