import { getDropboxClient } from '@/lib/dropbox';
import { verifyOrderToken } from '@/lib/shopify';
import { readCustomerUploads } from '@/lib/customerUploads';

// Sends one of an upload's preview images (made at upload time) for the review
// page. Access: the order's token.
//   ?orderNumber=1038&token=...&item=<item folder>&upload=<upload id>&kind=overlay|plain
export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const orderNumber = searchParams.get('orderNumber') || '';
  const itemFolder = searchParams.get('item') || '';
  const uploadId = searchParams.get('upload') || '';
  const kind = searchParams.get('kind');

  if (
    !/^[A-Za-z0-9-]{1,20}$/.test(orderNumber) ||
    !/^[a-z0-9-]{1,60}$/.test(itemFolder) ||
    !uploadId ||
    !['overlay', 'plain'].includes(kind)
  ) {
    return Response.json({ error: 'Missing or invalid data' }, { status: 400 });
  }

  try {
    const isValid = await verifyOrderToken(orderNumber, searchParams.get('token'));
    if (!isValid) {
      return Response.json({ error: 'Invalid or expired link' }, { status: 403 });
    }

    const state = await readCustomerUploads(orderNumber);
    const uploads = state.items[itemFolder] || [];
    const legacy = uploadId.match(/^legacy-(\d+)$/);
    const upload = legacy ? uploads[Number(legacy[1])] : uploads.find((u) => u.id === uploadId);
    const path = upload?.previews?.[kind];

    // Only ever send files from this order's Previews folder.
    if (!path || !path.toLowerCase().startsWith(`/${orderNumber}/previews/`.toLowerCase())) {
      return Response.json({ error: 'Preview not found' }, { status: 404 });
    }

    const download = await getDropboxClient().filesDownload({ path });
    const data = download.result.fileBinary
      ? download.result.fileBinary
      : Buffer.from(await download.result.fileBlob.arrayBuffer());

    return new Response(data, {
      headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=300' },
    });
  } catch (err) {
    console.error('Preview image error:', err);
    return Response.json({ error: 'Could not load this preview' }, { status: 500 });
  }
}
