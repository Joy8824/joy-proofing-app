import { verifyOrderToken, getOrderStage } from '@/lib/shopify';
import { getDropboxClient, DBX_ROOT } from '@/lib/dropbox';

export async function POST(request) {
    const { orderNumber, decision, comment, token, firstName, lastName } = await request.json();
  if (!orderNumber || !decision || !firstName?.trim() || !lastName?.trim()) {
    return Response.json({ error: 'Missing data' }, { status: 400 });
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

  try {
  const stage = await getOrderStage(orderNumber);
  if (stage && stage !== 'Proof Ready-Approve/Reject') {
    return Response.json({ error: 'This proof has already been reviewed.' }, { status: 409 });
  }
} catch (err) {
  console.error('Stage check error:', err);
  return Response.json({ error: 'Could not verify current status' }, { status: 500 });
}

try {
  const dbx = getDropboxClient();
  await dbx.filesUpload({
    path: `${DBX_ROOT}/${orderNumber}/Proof/.decision.json`,
    contents: JSON.stringify({ decision, decidedAt: new Date().toISOString() }),
    mode: { '.tag': 'overwrite' },
  });
} catch (err) {
  console.error('Failed to write decision marker:', err);
}

  try {
    await fetch(process.env.MAKE_DECISION_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderNumber, decision, comment, firstName: firstName.trim(), lastName: lastName.trim(), consentAt: new Date().toISOString() }),
    });
    return Response.json({ success: true });
  } catch (err) {
    console.error('Review decision error:', err);
    return Response.json({ error: 'Failed to submit decision' }, { status: 500 });
  }
}