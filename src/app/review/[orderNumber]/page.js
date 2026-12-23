'use client';
import { useParams, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';

export default function ReviewPage() {
  const { orderNumber } = useParams();
  const searchParams = useSearchParams();
  const token = searchParams.get('token');

  const [linkValid, setLinkValid] = useState(null);
  const [alreadyDecided, setAlreadyDecided] = useState(false);
  const [proof, setProof] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [comment, setComment] = useState('');
  const [fullName, setFullName] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [attempted, setAttempted] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [decisionMade, setDecisionMade] = useState(null);


  useEffect(() => {
    if (!orderNumber) return;
    fetch(`/api/verify-token?orderNumber=${orderNumber}&token=${token || ''}`)
      .then((res) => res.json())
      .then((data) => setLinkValid(data.valid))
      .catch(() => setLinkValid(false));
  }, [orderNumber, token]);

  useEffect(() => {
  if (!linkValid) return;
  fetch(`/api/upload-status?orderNumber=${orderNumber}&token=${token || ''}`)
    .then((res) => res.json())
    .then((data) => {
      if (data.hasProof && data.decision) {
        setAlreadyDecided(true);
      }
    })
    .catch(() => {});
}, [linkValid, orderNumber, token]);

  useEffect(() => {
    if (!linkValid || alreadyDecided) return;
    fetch(`/api/proof-file?orderNumber=${orderNumber}&token=${token || ''}`)
      .then((res) => {
        if (!res.ok) throw new Error('No proof found for this order yet.');
        return res.json();
      })
      .then(setProof)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [linkValid, alreadyDecided, orderNumber, token]);

    function handleDecision(decision) {
    const ready = fullName.trim() && (decision === 'rejected' || agreed);
    if (!ready) {
      setAttempted(decision);
      return;
    }
    setAttempted(null);
    submitDecision(decision);
  }


  async function submitDecision(decision) {
  setSubmitting(true);
  try {
    const res = await fetch('/api/review-decision', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderNumber, decision, comment, token, fullName }),
    });
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error || 'Something went wrong.');
    }
    setDecisionMade(decision);
  } catch (err) {
    setError(err.message || 'Something went wrong submitting your decision. Please try again.');
  } finally {
    setSubmitting(false);
  }
}

  if (linkValid === null) {
    return <p className="text-center mt-20 text-ink-light">Checking link…</p>;
  }

  if (linkValid === false) {
    return (
      <div className="min-h-screen bg-paper flex flex-col items-center justify-center px-6 text-center">
        <img src="/logo.png" alt="Joy Displays" className="h-14 mb-8" />
        <h1 className="font-display font-bold uppercase text-2xl text-ink mb-2">Link Not Valid</h1>
        <p className="text-ink-light max-w-sm">This review link has expired or isn't valid. Please contact us for a new one.</p>
      </div>
    );
  }

  if (alreadyDecided) {
    return (
      <div className="min-h-screen bg-paper flex flex-col items-center justify-center px-6 text-center">
        <a href="https://joydisplays.com" target="_blank" rel="noopener noreferrer">
          <img src="/logo.png" alt="Joy Displays" className="h-14 mb-8" />
        </a>
        <h1 className="font-display font-bold uppercase text-2xl text-ink mb-2">Already Reviewed</h1>
        <p className="text-ink-light max-w-sm">A decision has already been submitted for this proof. If you have questions, please contact us.</p>
        <a href="https://shopify.com/7774109781/account/orders" className="text-sm text-ink-light underline hover:text-ink mt-6">
        ← Back to your orders
      </a>
      </div>
    );
  }

  if (loading) return <p className="text-center mt-20 text-ink-light">Loading proof…</p>;
  if (error) return <p className="text-center mt-20 text-[#c0392b]">{error}</p>;

  if (decisionMade) {
    return (
      <div className="min-h-screen bg-paper flex flex-col items-center justify-center px-6 text-center">
        <div className="w-12 h-12 mb-4 rounded-full bg-brand-green flex items-center justify-center text-white text-xl">✓</div>
        <h1 className="font-display font-bold uppercase text-2xl text-ink mb-2">
          {decisionMade === 'approved' ? 'Proof Approved' : 'Proof Rejected'}
        </h1>
        <p className="text-ink-light">
          {decisionMade === 'approved'
            ? "Thanks! We'll get your order into production."
            : "We've received your feedback and will follow up on next steps."}
        </p>
        <a
          href="https://shopify.com/7774109781/account/orders"
          className="text-sm text-ink-light underline hover:text-ink mt-6"
        >
          ← Back to your orders
        </a>
      </div>
    );
  }

    const nameOk = fullName.trim().length > 0;
  const approveReady = nameOk && agreed;
  const message =
    attempted === 'approved' && !approveReady
      ? 'Please fill out your full name and check the terms box.'
      : attempted === 'rejected' && !nameOk
        ? 'Please fill out your full name.'
        : null;

  return (
    <div className="min-h-screen bg-paper flex flex-col">
      <div className="h-6 bg-brand-green" />
      <div className="flex-1 flex flex-col md:flex-row px-6 py-8 gap-6 max-w-[1400px] mx-auto w-full">
        <div className="flex-1 flex flex-col">
          <div className="flex justify-center mb-6">
            <a href="https://joydisplays.com" target="_blank" rel="noopener noreferrer">
              <img src="/logo.png" alt="Joy Displays" className="h-14" />
            </a>
          </div>
          <h1 className="font-display font-bold uppercase text-xl text-ink text-center mb-2">
            Review Your Proof — Order #{orderNumber}
          </h1>
          <div className="text-center mb-6">
          <a href="https://shopify.com/7774109781/account/orders" className="text-sm text-ink-light underline hover:text-ink">
          ← Back to your orders
          </a>
          </div>
          <div className="text-center mb-6">
            <a href={proof.embedUrl} target="_blank" rel="noreferrer" className="underline text-sm"> Open Proof Full Size </a>
          </div>

          {proof.comment && (
            <div className="mb-4 rounded-2xl bg-[#fff8d6] px-5 py-4">
              <p className="text-xs font-bold uppercase tracking-wide text-[#c0392b] mb-1">Note from your graphic rep</p>
              <p className="text-ink text-[15px] leading-relaxed whitespace-pre-wrap">{proof.comment}</p>
            </div>
          )}

          <iframe src={`${proof.embedUrl.split('#')[0]}#view=Fit&toolbar=1`} title="Proof" className="w-full flex-1 min-h-[70vh] rounded-2xl border border-line" />
        </div>
        <div className="w-full md:w-64 flex flex-col gap-4">
          <div>
            <label className="font-semibold text-ink text-sm mb-1 block">Full name <span className="text-error">*</span></label>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full rounded-xl border border-line p-3 text-sm text-ink"
            />
          </div>
          <div>
            <label className="font-semibold text-ink text-sm mb-2 block">Notes (optional)</label>
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              rows={8}
              placeholder="Add any comments here…"
              className="w-full rounded-xl border border-line p-3 text-sm text-ink"
            />
          </div>
          <label className="flex items-start gap-3 text-sm text-ink">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0 accent-brand-green"
            />
            <span>
              I have reviewed the entire proof and agree to the{' '}
              <a href="https://joydisplays.com/pages/proof-terms-conditions" target="_blank" rel="noopener noreferrer" className="underline font-semibold text-brand-green">
              Terms &amp; Conditions
              </a>
              . I approve this artwork for print.
              </span>
            </label>
          <div className="flex gap-3">
              <button onClick={() => handleDecision('approved')} disabled={submitting} aria-disabled={!approveReady}
              className={`flex-1 font-semibold uppercase rounded-xl py-3 ${approveReady ? 'bg-brand-green text-white' : 'bg-line text-ink-light cursor-not-allowed'}`}>
              Approve
            </button>
              <button onClick={() => handleDecision('rejected')} disabled={submitting}
              className={`flex-1 font-semibold uppercase rounded-xl py-3 ${nameOk ? 'bg-error text-white' : 'bg-line text-ink-light cursor-not-allowed'}`}>
              Reject
            </button>
          </div>
            {message && (
            <p className="text-sm text-error text-center">{message}</p>
          )}
        </div>
      </div>
    </div>
  );
}