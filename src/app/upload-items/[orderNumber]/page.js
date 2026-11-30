'use client';
import { useParams, useSearchParams } from 'next/navigation';
import { useState, useEffect, useRef } from 'react';
import { uploadFileInChunks } from '@/lib/uploadFile';
import { checkFileSize } from '@/lib/fileSizeCheck';
import { makePreviews } from '@/lib/proofPreview';

// Per-item upload page: lists the items in the order that need graphics.
// Items made of graphic pieces (custom.graphic_pieces on the variant) get one
// upload slot per piece and side; other items get one upload button for the
// whole item. For each upload the customer says how many graphics it covers,
// the file goes into its own subfolder of the Customer folder, and the
// quantity is saved so the page can show what is still uncovered. The customer
// can add a note to each upload, and remove an upload they got wrong. A file for
// a piece is checked against the piece's size before it is uploaded (see
// fileSizeCheck.js); a wrong-size file is blocked. After each upload, preview
// images for the review page are made and saved too (see proofPreview.js).
// Still to come: size checks, and telling Make once every item is covered.

// "40.16 × 89.37 in", plus a note when the template is not full size
function formatSize(slot) {
  if (!slot.width || !slot.height) return '';
  const size = `${slot.width} × ${slot.height} ${slot.unit}`.trim();
  return slot.scale && slot.scale !== 100 ? `${size} (${slot.scale}% scale)` : size;
}

// An upload target is a slot of an item, or the whole item when it has no slots.
const slotKey = (slot) => (slot ? slot.key : '');
const targetId = (item, slot) => `${item.id}|${slotKey(slot)}`;

function uploadsFor(item, slot) {
  return (item.uploads || []).filter((upload) => (upload.slot || '') === slotKey(slot));
}

function covered(item, slot) {
  return uploadsFor(item, slot).reduce((sum, upload) => sum + (Number(upload.quantity) || 0), 0);
}

function needed(item, slot) {
  return slot ? slot.needed : item.quantity;
}

// Totals across a whole item, for the line under its name
function itemTotals(item) {
  const targets = item.slots?.length > 0 ? item.slots : [null];
  return targets.reduce(
    (totals, slot) => ({
      covered: totals.covered + Math.min(covered(item, slot), needed(item, slot)),
      needed: totals.needed + needed(item, slot),
    }),
    { covered: 0, needed: 0 }
  );
}

export default function UploadItemsPage() {
  const { orderNumber } = useParams();
  const searchParams = useSearchParams();
  const token = searchParams.get('token');
  const [state, setState] = useState('loading'); // loading | invalid | error | ready
  const [items, setItems] = useState([]);
  // Per upload target, keyed by targetId: { status, progress, msg }
  const [progress, setProgress] = useState({});
  // The quantity window: { item, slot, file, quantity } while it is open
  const [asking, setAsking] = useState(null);
  // The remove confirmation: { item, slot, upload } while it is open
  const [removing, setRemoving] = useState(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const inputRefs = useRef({});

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
        setItems(data.items || []);
        setState('ready');
      })
      .catch(() => setState('error'));
  }, [orderNumber, token]);

  function updateProgress(id, changes) {
    setProgress((prev) => ({
      ...prev,
      [id]: { status: 'idle', progress: 0, msg: '', ...prev[id], ...changes },
    }));
  }

  // A file was picked: check its size against the piece, then ask how many
  // graphics it covers before uploading.
  async function fileChosen(item, slot, file) {
    if (!file) return;
    const remaining = needed(item, slot) - covered(item, slot);
    if (remaining < 1) return;

    let warning = '';
    if (slot?.found) {
      const id = targetId(item, slot);
      updateProgress(id, { status: 'checking', msg: '' });
      const result = await checkFileSize(file, slot);
      if (result.status === 'mismatch') {
        updateProgress(id, { status: 'err', msg: result.message });
        return;
      }
      updateProgress(id, { status: 'idle', msg: '' });
      warning = result.warning || '';
    }

    setAsking({ item, slot, file, quantity: remaining, note: '', warning });
  }

  async function upload(item, slot, file, quantity, note) {
    const id = targetId(item, slot);
    updateProgress(id, { status: 'uploading', progress: 0, msg: '' });
    try {
      const saved = await uploadFileInChunks(
        file,
        orderNumber,
        'customer',
        token,
        (pct) => updateProgress(id, { progress: pct }),
        { itemFolder: item.folder, slot: slotKey(slot) }
      );

      const previews = await savePreviews(item, slot, file);

      const res = await fetch('/api/item-uploads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderNumber,
          token,
          itemFolder: item.folder,
          slot: slotKey(slot),
          fileName: file.name,
          savedPath: saved?.path || '',
          previews,
          quantity,
          note,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save this upload.');

      setItems((prev) =>
        prev.map((it) => (it.id === item.id ? { ...it, uploads: data.uploads } : it))
      );
      updateProgress(id, { status: 'idle' });
    } catch (err) {
      updateProgress(id, {
        status: 'err',
        msg: err.message || 'Something went wrong. Try again.',
      });
    }
  }

  // Makes the review page's preview images of an uploaded file and saves them to
  // the order's Previews folder. Returns where they were saved. Previews are
  // extras: if they can't be made, the upload itself still counts.
  async function savePreviews(item, slot, file) {
    const saved = { plain: '', overlay: '' };
    try {
      const { plain, overlay } = await makePreviews(file, slot?.templateUrl);
      const base = file.name.replace(/\.[^.]+$/, '');
      const options = { itemFolder: item.folder, slot: slotKey(slot) };
      for (const [kind, blob] of [['plain', plain], ['overlay', overlay]]) {
        if (!blob) continue;
        const name = `${base} - ${kind === 'plain' ? 'preview' : 'overlay'}.jpg`;
        const previewFile = new File([blob], name, { type: 'image/jpeg' });
        const result = await uploadFileInChunks(previewFile, orderNumber, 'preview', token, null, options);
        saved[kind] = result?.path || '';
      }
    } catch (err) {
      console.warn('Could not save previews:', err);
    }
    return saved;
  }

  // Removes an upload: its file in Dropbox and its record
  async function removeUpload(item, slot, upload) {
    const id = targetId(item, slot);
    setRemoveBusy(true);
    try {
      const res = await fetch('/api/item-uploads', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderNumber,
          token,
          itemFolder: item.folder,
          uploadId: upload.id,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not remove this upload.');

      setItems((prev) =>
        prev.map((it) => (it.id === item.id ? { ...it, uploads: data.uploads } : it))
      );
      updateProgress(id, { status: 'idle', msg: '' });
    } catch (err) {
      updateProgress(id, {
        status: 'err',
        msg: err.message || 'Something went wrong. Try again.',
      });
    } finally {
      setRemoveBusy(false);
      setRemoving(null);
    }
  }

  // The upload button and hidden file picker for one target
  function renderUploadButton(item, slot, small = false) {
    const id = targetId(item, slot);
    const up = progress[id] || { status: 'idle', progress: 0, msg: '' };
    const uploading = up.status === 'uploading';
    const checking = up.status === 'checking';
    const have = covered(item, slot);
    const done = have >= needed(item, slot);
    const disabled = uploading || checking || done;
    return (
      <>
        <input
          ref={(el) => { inputRefs.current[id] = el; }}
          type="file"
          accept="image/*,application/pdf,.psd,.ai"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            fileChosen(item, slot, file);
          }}
        />
        <button
          type="button"
          disabled={disabled}
          onClick={() => inputRefs.current[id]?.click()}
          className={`shrink-0 rounded-full font-semibold ${small ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm'} ${
            disabled
              ? 'border border-line text-ink-light cursor-not-allowed'
              : 'bg-brand-green text-white cursor-pointer'
          }`}
        >
          {checking
            ? 'Checking size…'
            : uploading
            ? `Uploading… ${Math.round(up.progress * 100)}%`
            : done
              ? '✓ Complete'
              : have > 0
                ? 'Upload another'
                : 'Upload graphic'}
        </button>
      </>
    );
  }

  // The files uploaded for one target, and any error from its last upload
  function renderUploadedFiles(item, slot) {
    const up = progress[targetId(item, slot)];
    const files = uploadsFor(item, slot);
    return (
      <>
        {files.length > 0 && (
          <ul className="mt-2 space-y-1">
            {files.map((file) => (
              <li key={file.id} className="text-sm text-ink-light">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="break-all">
                    ✓ {file.fileName} (for {file.quantity})
                  </span>
                  <button
                    type="button"
                    onClick={() => setRemoving({ item, slot, upload: file })}
                    className="shrink-0 text-xs underline hover:text-ink cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
                {file.note && (
                  <p className="ml-4 text-xs italic text-ink-light break-words">“{file.note}”</p>
                )}
              </li>
            ))}
          </ul>
        )}
        {up?.status === 'err' && <p className="text-error text-sm mt-2">{up.msg}</p>}
      </>
    );
  }

  if (state === 'loading') {
    return <p className="text-center mt-20 text-ink-light">Checking link…</p>;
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
            ? "This upload link has expired or isn't valid. Please contact us for a new one."
            : "We couldn't load this order right now. Please try again in a moment."}
        </p>
      </div>
    );
  }

  const askingRemaining = asking ? needed(asking.item, asking.slot) - covered(asking.item, asking.slot) : 0;
  const askingValid =
    asking &&
    Number.isInteger(asking.quantity) &&
    asking.quantity >= 1 &&
    asking.quantity <= askingRemaining;

  return (
    <div className="min-h-screen bg-paper flex flex-col">
      <div className="h-6 bg-brand-green" />
      <div className="flex-1 flex justify-center px-6 py-16">
        <div className="w-full max-w-xl">
          <div className="flex justify-center mb-8">
            <a href="https://joydisplays.com" target="_blank" rel="noopener noreferrer">
              <img src="/logo.png" alt="Joy Displays" className="h-14" />
            </a>
          </div>

          <h1 className="font-display font-bold uppercase text-2xl text-ink text-center mb-1">
            Upload your graphics
          </h1>
          <p className="font-semibold text-ink-light text-center mb-2">Order #{orderNumber}</p>
          <div className="text-center mb-8">
            <a href="https://shopify.com/67977838726/account/orders" className="text-sm text-ink-light underline hover:text-ink">
              ← Back to your orders
            </a>
          </div>

          {items.length === 0 ? (
            <div className="rounded-2xl border border-line bg-paper-soft px-6 py-10 text-center">
              <p className="text-ink-light">No items in this order need graphics.</p>
            </div>
          ) : (
            <ul className="space-y-3">
              {items.map((item) => {
                const hasSlots = item.slots?.length > 0;
                const totals = itemTotals(item);
                const itemDone = totals.covered >= totals.needed;
                return (
                  <li key={item.id} className="rounded-2xl border border-line bg-paper-soft px-5 py-4">
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-baseline justify-between gap-3">
                          <p className="text-ink font-medium">{item.name}</p>
                          <p className="shrink-0 text-sm font-semibold text-ink">Qty: {item.quantity}</p>
                        </div>
                        <div className="flex items-baseline justify-between gap-3">
                          <p className="text-ink-light text-sm">
                            Graphics received for {totals.covered} of {totals.needed}
                          </p>
                          {itemDone && (
                            <p className="shrink-0 text-xs font-semibold text-[#4f6b00]">Done</p>
                          )}
                        </div>
                        {item.templates?.map((template) => (
                          <a
                            key={template.url}
                            href={template.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block text-sm text-ink underline hover:opacity-80"
                          >
                            Download Graphic Template
                            {item.templates.length > 1 && ` – ${template.name}`}
                          </a>
                        ))}
                      </div>
                      {!hasSlots && renderUploadButton(item, null)}
                    </div>

                    {hasSlots ? (
                      <ul className="mt-3 divide-y divide-line rounded-xl border border-line bg-paper">
                        {item.slots.map((slot) => (
                          <li key={slot.key} className="px-4 py-3">
                            <div className="flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-sm text-ink">
                                  {slot.name}
                                  {slot.tag && <span className="text-ink-light"> · {slot.tag}</span>}
                                </p>
                                <p className="text-xs text-ink-light">
                                  {slot.found ? formatSize(slot) : 'Size not set up yet'}
                                  {' · '}
                                  {Math.min(covered(item, slot), slot.needed)} of {slot.needed} received
                                </p>
                              </div>
                              {renderUploadButton(item, slot, true)}
                            </div>
                            {renderUploadedFiles(item, slot)}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      renderUploadedFiles(item, null)
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {asking && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center px-6">
          <div className="w-full max-w-sm rounded-2xl bg-paper px-6 py-6">
            <p className="font-display font-bold uppercase text-lg text-ink mb-1">How many is this graphic for?</p>
            <p className="text-ink-light text-sm mb-1">
              {asking.item.name}
              {asking.slot && (
                <>
                  <br />
                  {asking.slot.name}
                  {asking.slot.tag && ` · ${asking.slot.tag}`}
                </>
              )}
            </p>
            <p className="text-ink-light text-sm mb-4 break-all">{asking.file.name}</p>

            {asking.warning && (
              <p className="text-sm font-semibold text-[#b45309] mb-4">{asking.warning}</p>
            )}

            <label className="block text-sm text-ink mb-1" htmlFor="graphic-quantity">
              Quantity (up to {askingRemaining})
            </label>
            <input
              id="graphic-quantity"
              type="number"
              min={1}
              max={askingRemaining}
              step={1}
              value={Number.isNaN(asking.quantity) ? '' : asking.quantity}
              onChange={(e) => setAsking({ ...asking, quantity: e.target.valueAsNumber })}
              className="w-full rounded-lg border border-line px-3 py-2 text-ink mb-4"
            />

            <label className="block text-sm text-ink mb-1" htmlFor="graphic-note">
              Note <span className="text-ink-light">(optional)</span>
            </label>
            <textarea
              id="graphic-note"
              rows={3}
              maxLength={500}
              value={asking.note}
              onChange={(e) => setAsking({ ...asking, note: e.target.value })}
              placeholder="Anything we should know about this file?"
              className="w-full rounded-lg border border-line px-3 py-2 text-sm text-ink mb-5 resize-none"
            />

            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setAsking(null)}
                className="rounded-full border border-line px-4 py-2 text-sm font-semibold text-ink-light cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!askingValid}
                onClick={() => {
                  const { item, slot, file, quantity, note } = asking;
                  setAsking(null);
                  upload(item, slot, file, quantity, note.trim());
                }}
                className={`rounded-full px-4 py-2 text-sm font-semibold ${
                  askingValid
                    ? 'bg-brand-green text-white cursor-pointer'
                    : 'border border-line text-ink-light cursor-not-allowed'
                }`}
              >
                Upload
              </button>
            </div>
          </div>
        </div>
      )}

      {removing && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center px-6">
          <div className="w-full max-w-sm rounded-2xl bg-paper px-6 py-6">
            <p className="font-display font-bold uppercase text-lg text-ink mb-1">Remove this file?</p>
            <p className="text-ink-light text-sm mb-1 break-all">{removing.upload.fileName}</p>
            <p className="text-ink-light text-sm mb-5">
              It will be deleted, and its {removing.upload.quantity === 1 ? 'graphic' : `${removing.upload.quantity} graphics`} will
              need uploading again.
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                disabled={removeBusy}
                onClick={() => setRemoving(null)}
                className="rounded-full border border-line px-4 py-2 text-sm font-semibold text-ink-light cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={removeBusy}
                onClick={() => removeUpload(removing.item, removing.slot, removing.upload)}
                className={`rounded-full px-4 py-2 text-sm font-semibold text-white ${
                  removeBusy ? 'bg-error/60 cursor-not-allowed' : 'bg-error cursor-pointer'
                }`}
              >
                {removeBusy ? 'Removing…' : 'Remove'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
