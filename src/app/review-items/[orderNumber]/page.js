'use client';
import { useParams, useSearchParams } from 'next/navigation';
import { useState, useEffect } from 'react';

// Customer review page for orders uploaded through the per-item upload page.
// Left: a large viewer with thumbnails, two per upload (the overlay with the
// graphic template on top, then the graphic on its own). Right: details of the
// image being viewed, then Approve / Reject for the whole order and a notes box.
// Approve, Reject and notes are not connected yet.

export default function ReviewItemsPage() {
  const { orderNumber } = useParams();
  const searchParams = useSearchParams();
  const token = searchParams.get('token');
  const [state, setState] = useState('loading'); // loading | invalid | error | ready
  const [images, setImages] = useState([]);
  const [current, setCurrent] = useState(0);
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!orderNumber) return;
    fetch(`/api/order-items?orderNumber=${orderNumber}&token=${token || ''}`)
      .then(async (res) => {
        if (res.status === 403) {
          setState('invalid');
          return;
        }
        if (!res.ok) {
          setState('error');
          return;
        }
        const data = await res.json();
        setImages(imagesFor(data.items || []));
        setState('ready');
      })
      .catch(() => setState('error'));
  }, [orderNumber, token]);

  // Every preview image in the order, in order: for each upload, its overlay
  // and then its plain preview, with what the details panel shows for it.
  function imagesFor(items) {
    const list = [];
    for (const item of items) {
      for (const upload of item.uploads || []) {
        const slot = item.slots?.find((candidate) => candidate.key === upload.slot);
        const details = {
          product: item.name,
          quantity: item.quantity,
          piece: slot ? [slot.name, slot.tag].filter(Boolean).join(' · ') : '',
          fileName: upload.fileName,
          coversQuantity: upload.quantity,
        };
        for (const kind of ['overlay', 'plain']) {
          if (!upload.previews?.[kind]) continue;
          const params = new URLSearchParams({
            orderNumber,
            token: token || '',
            item: item.folder,
            upload: upload.id,
            kind,
          });
          list.push({
            key: `${item.folder}|${upload.id}|${kind}`,
            src: `/api/preview-image?${params}`,
            label: kind === 'overlay' ? 'With template overlay' : 'Your graphic',
            ...details,
          });
        }
      }
    }
    return list;
  }

  if (state === 'loading') {
    return <p className="text-center mt-20 text-ink-light">Loading your proof…</p>;
  }

  if (state === 'invalid' || state === 'error') {
    return (
      <div className="min-h-screen bg-paper flex flex-col items-center justify-center px-6 text-center">
        <a href="https://joydisplays.com" target="_blank" rel="noopener noreferrer">
          <img src="/logo.png" alt="Joy Displays" className="h-14 mb-8" />
        </a>
        <h1 className="font-display font-bold uppercase text-2xl text-ink mb-2">
          {state === 'invalid' ? 'Link Not Valid' : 'Something Went Wrong'}
        </h1>
        <p className="text-ink-light max-w-sm">
          {state === 'invalid'
            ? "This review link has expired or isn't valid. Please contact us for a new one."
            : "We couldn't load this order right now. Please try again in a moment."}
        </p>
      </div>
    );
  }

  const shown = images[current];

  return (
    <div className="min-h-screen bg-paper flex flex-col">
      <div className="h-6 bg-brand-green" />
      <div className="flex-1 w-full max-w-6xl mx-auto px-6 py-10">
        <div className="flex justify-center mb-6">
          <a href="https://joydisplays.com" target="_blank" rel="noopener noreferrer">
            <img src="/logo.png" alt="Joy Displays" className="h-14" />
          </a>
        </div>
        <h1 className="font-display font-bold uppercase text-2xl text-ink text-center mb-1">
          Review your proof
        </h1>
        <p className="font-semibold text-ink-light text-center mb-2">Order #{orderNumber}</p>
        <div className="text-center mb-8">
          <a href="https://shopify.com/67977838726/account/orders" className="text-sm text-ink-light underline hover:text-ink">
            ← Back to your orders
          </a>
        </div>

        {images.length === 0 ? (
          <div className="rounded-2xl border border-line bg-paper-soft px-6 py-10 text-center">
            <p className="text-ink-light">There's nothing to review for this order yet.</p>
          </div>
        ) : (
          <div className="grid gap-10 md:grid-cols-2">
            {/* Viewer */}
            <div>
              <div className="relative rounded-2xl border border-line bg-paper-soft flex items-center justify-center h-[60vh] p-4">
                <img src={shown.src} alt={`${shown.label}: ${shown.fileName}`} className="max-h-full max-w-full object-contain" />
                <span className="absolute bottom-3 right-3 rounded-full bg-ink/80 px-3 py-1 text-xs font-semibold text-white">
                  {current + 1} / {images.length}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-5 gap-2">
                {images.map((image, i) => (
                  <button
                    key={image.key}
                    type="button"
                    onClick={() => setCurrent(i)}
                    className={`aspect-square rounded-lg border bg-paper-soft p-1 cursor-pointer ${
                      i === current ? 'border-ink border-2' : 'border-line'
                    }`}
                  >
                    <img src={image.src} alt={image.label} className="h-full w-full object-contain" />
                  </button>
                ))}
              </div>
            </div>

            {/* Details and decision */}
            <div>
              <h2 className="font-display font-bold text-2xl text-ink">{shown.product}</h2>
              <p className="mt-1 text-sm font-semibold text-ink">Qty: {shown.quantity}</p>
              {shown.piece && <p className="mt-3 text-sm text-ink">{shown.piece}</p>}
              <p className="text-sm text-ink-light break-all">
                {shown.fileName} (for {shown.coversQuantity})
              </p>
              <p className="mt-1 text-xs text-ink-light">{shown.label}</p>

              <div className="mt-8 border-t border-line pt-6">
                <div className="flex gap-3">
                  <button
                    type="button"
                    disabled
                    className="flex-1 rounded-xl bg-brand-green py-3 font-semibold uppercase text-white opacity-60 cursor-not-allowed"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled
                    className="flex-1 rounded-xl bg-error py-3 font-semibold uppercase text-white opacity-60 cursor-not-allowed"
                  >
                    Reject
                  </button>
                </div>
                <p className="mt-3 text-sm text-ink-light">
                  Approving or rejecting applies to your whole order, not to a single graphic or product.
                </p>
              </div>

              <div className="mt-6 rounded-2xl border border-line p-4">
                <label htmlFor="review-note" className="block text-sm font-semibold text-ink mb-2">
                  Notes
                </label>
                <textarea
                  id="review-note"
                  rows={5}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="If you're rejecting, tell us what needs to change."
                  className="w-full rounded-xl border border-line p-3 text-sm text-ink resize-none"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
