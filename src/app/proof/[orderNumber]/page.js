'use client';
import { useParams, useSearchParams, useRouter } from 'next/navigation';
import { useState, useEffect, useRef } from 'react';
import { uploadFileInChunks } from '@/lib/uploadFile';

export default function ProofUploadPage() {
  const { orderNumber } = useParams();
  const searchParams = useSearchParams();
  const token = searchParams.get('token');
  const [status, setStatus] = useState('idle');
  const [msg, setMsg] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [linkValid, setLinkValid] = useState(null);
  const [canUpload, setCanUpload] = useState(null);
  const [progress, setProgress] = useState(0);
  const [file, setFile] = useState(null);
  const [comment, setComment] = useState('');
  const [ccEmails, setCcEmails] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    if (!orderNumber) return;
    fetch(`/api/verify-token?orderNumber=${orderNumber}&token=${token || ''}`)
      .then((res) => res.json())
      .then((data) => setLinkValid(data.valid))
      .catch(() => setLinkValid(false));

    fetch(`/api/proof-allowed?orderNumber=${orderNumber}&token=${token || ''}`)
      .then((res) => res.json())
      .then((data) => setCanUpload(Boolean(data.allowed)))
      .catch(() => setCanUpload(false));
  }, [orderNumber, token]);

  function chooseFile(f) {
    if (!f) return;
    setFile(f);
    setStatus('idle');
    setMsg('');
  }

  async function sendProof() {
    if (!file) return;
    const ccList = ccEmails.split(/[,;\s]+/).filter(Boolean);
    if (ccList.some((e) => !/^\S+@\S+\.\S+$/.test(e))) {
      setStatus('err');
      setMsg('One of the additional emails is not valid.');
      return;
    }
    setStatus('uploading');
    setProgress(0);
    try {
      await uploadFileInChunks(file, orderNumber, 'proof', token, (pct) => setProgress(pct));

      await fetch('/api/notify-upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderNumber, folderType: 'proof', fileName: file.name, token, comment: comment.trim(), ccEmails: ccList.join(',') }),
      });

      setStatus('ok');
    } catch (err) {
      setStatus('err');
      setMsg(err.message || 'Something went wrong. Try again.');
    }
  }

  function handleDrop(e) {
    e.preventDefault();
    setDragActive(false);
    chooseFile(e.dataTransfer.files?.[0]);
  }

  if (linkValid === null || canUpload === null) {
    return <p className="text-center mt-20 text-ink-light">Checking link…</p>;
  }

  if (linkValid === false) {
    return (
      <div className="min-h-screen bg-paper flex flex-col items-center justify-center px-6 text-center">
        <a href="https://joydisplays.com" target="_blank" rel="noopener noreferrer">
          <img src="/logo.png" alt="Joy Displays" className="h-14 mb-8" /></a>
        <h1 className="font-display font-bold uppercase text-2xl text-ink mb-2">Link Not Valid</h1>
        <p className="text-ink-light max-w-sm">This upload link has expired or isn't valid. Please contact us for a new one.</p>
      </div>
    );
  }

  if (!canUpload) {
    return (
      <div className="min-h-screen bg-paper flex flex-col items-center justify-center px-6 text-center">
        <a href="https://joydisplays.com" target="_blank" rel="noopener noreferrer">
          <img src="/logo.png" alt="Joy Displays" className="h-14 mb-8" />
        </a>
        <h1 className="font-display font-bold uppercase text-2xl text-ink mb-2">Not Ready For A Proof</h1>
        <p className="text-ink-light max-w-sm">
          Order #{orderNumber} isn't at the proofing stage yet. Set it to Review in Monday, then reload this page.
        </p>
      </div>
    );
  }

  const uploading = status === 'uploading';
  const ready = Boolean(file) && !uploading;

  return (
    <div className="min-h-screen bg-paper flex flex-col">
      <div className="h-6 bg-brand-green" />
      <div className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-3xl">
          <div className="flex justify-center mb-6">
            <a href="https://joydisplays.com" target="_blank" rel="noopener noreferrer">
              <img src="/logo.png" alt="Joy Displays" className="h-14" /></a>
          </div>

          <h1 className="font-display font-bold uppercase text-2xl text-ink text-center mb-1">
            Upload your Proof
          </h1>
          <p className="font-semibold text-ink-light text-center mb-8">Order #{orderNumber}</p>

          {status === 'ok' ? (
            <div className="max-w-md mx-auto rounded-2xl border border-line bg-paper-soft px-6 py-10 text-center">
              <div className="w-12 h-12 mx-auto mb-4 rounded-full bg-brand-green flex items-center justify-center text-white text-xl">
                ✓
              </div>
              <p className="font-display font-bold uppercase text-lg text-ink mb-1">Got it!</p>
              <p className="text-ink-light text-sm">We've received your file — You can access it in dropbox or monday.</p>
            </div>
          ) : (
            <>
              <div className="flex flex-col md:flex-row gap-8">
                <div className="flex-1">
                  <p className="font-semibold text-ink text-sm mb-1">Proof file</p>
                  <div
                    onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
                    onDragLeave={() => setDragActive(false)}
                    onDrop={handleDrop}
                    onClick={() => inputRef.current?.click()}
                    className={`h-64 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 text-center cursor-pointer transition-colors ${
                      dragActive ? 'border-brand-green bg-paper-soft' : 'border-line bg-[#fafbf6]'
                    }`}
                  >
                    <input
                      ref={inputRef}
                      type="file"
                      accept="image/*,application/pdf,.psd,.ai"
                      className="hidden"
                      disabled={uploading}
                      onChange={(e) => chooseFile(e.target.files?.[0])}
                    />
                    {uploading ? (
                      <p className="text-ink-light">Uploading… {Math.round(progress * 100)}%</p>
                    ) : file ? (
                      <>
                        <p className="text-ink font-medium mb-1 break-all">{file.name}</p>
                        <p className="text-ink-light text-sm">Click to choose a different file</p>
                      </>
                    ) : (
                      <>
                          <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#6a9a1f" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="mb-2" aria-hidden="true">
                          <path d="M12 16V4" />
                          <path d="M7 9l5-5 5 5" />
                          <path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
                        </svg>
                        <p className="text-ink font-medium mb-1">Drop your file here, or click to browse</p>
                        <p className="text-ink-light text-sm">PNG, JPG, PDF, PSD or AI · one file at a time</p>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex-1 flex flex-col gap-4">
                  <div>
                    <label className="font-semibold text-ink text-sm mb-1 block">
                      Comment for the customer <span className="font-normal text-ink-light">(optional)</span>
                    </label>
                    <textarea
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      rows={6}
                      placeholder="Shown to the customer on the review page and in the email"
                      className="w-full rounded-xl border border-line p-3 text-sm text-ink"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-ink text-sm mb-1 block">
                      Additional emails to CC <span className="font-normal text-ink-light">(optional)</span>
                    </label>
                    <input
                      type="text"
                      value={ccEmails}
                      onChange={(e) => setCcEmails(e.target.value)}
                      placeholder="name@company.com, name2@company.com"
                      className="w-full rounded-xl border border-line p-3 text-sm text-ink"
                    />
                  </div>
                </div>
              </div>

              <button
                onClick={sendProof}
                disabled={!ready}
                className={`w-full mt-6 font-semibold uppercase rounded-xl py-3 ${
                  ready ? 'bg-brand-green text-white' : 'bg-line text-ink-light cursor-not-allowed'
                }`}
              >
                {uploading ? 'Sending…' : 'Send to customer'}
              </button>
              {!file && <p className="text-ink-light text-xs text-center mt-2">Choose a file to turn this on.</p>}
              {status === 'err' && <p className="text-error text-sm text-center mt-4">{msg}</p>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}