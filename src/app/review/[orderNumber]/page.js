'use client';
import { useParams, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';


const TERMS = [
  { title: 'Color', items: [
    'All colors will automatically be converted to CMYK.',
    'Items printed at separate times may have a different color turnout.',
    'For color accuracy, we recommend purchasing a Test Print or PMS Color Matching.',
    'Some products are not available for PMS Color Matching.',
    'Notify us if the graphic is to be printed in “True Black”.',
  ] },
  { title: 'Layout', items: [
    'Notify us if graphics are continuous between panels.',
    'Pay attention to safe areas and overall layout.',
    'Items outside the safe zone are at risk of being trimmed.',
    'Turn off all guidelines, cropmarks, or graphic templates when submitting graphics.',
  ] },
  { title: 'Resolution', items: [
    'The image on the proof is not an accurate representation of print quality.',
    'We check general resolution and send snippets, but it is your responsibility to verify at FULL scale.',
  ] },
  { title: 'Spelling', items: [
    'Verify all spelling is correct.',
  ] },
];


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
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [pendingDecision, setPendingDecision] = useState(null);
  const [scrolledToEnd, setScrolledToEnd] = useState(false);
  const [agreed, setAgreed] = useState(false);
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

  function closeModal() {
  setPendingDecision(null);
  setScrolledToEnd(false);
  setAgreed(false);
}

function handleTermsScroll(e) {
  const el = e.currentTarget;
  if (el.scrollTop + el.clientHeight >= el.scrollHeight - 5) setScrolledToEnd(true);
}

async function confirmDecision() {
  const decision = pendingDecision;
  closeModal();
  await submitDecision(decision);
}

async function submitDecision(decision) {
  setSubmitting(true);
  try {
    const res = await fetch('/api/review-decision', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ orderNumber, decision, comment, token, firstName, lastName }),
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
  if (error) return <p className="text-center mt-20 text-error">{error}</p>;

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
          
          

          <iframe src={`${proof.embedUrl.split('#')[0]}#view=Fit&toolbar=1`} title="Proof" className="w-full flex-1 min-h-[70vh] rounded-2xl border border-line" />
        </div>
        <div className="w-full md:w-64 flex flex-col gap-4">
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
          <div className="flex flex-col gap-3">
            <div>
              <label className="font-semibold text-ink text-sm mb-1 block">First name <span className="text-error">*</span></label>
              <input
                type="text"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="w-full rounded-xl border border-line p-3 text-sm text-ink"
              />
            </div>
            <div>
              <label className="font-semibold text-ink text-sm mb-1 block">Last name <span className="text-error">*</span></label>
              <input
                type="text"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                className="w-full rounded-xl border border-line p-3 text-sm text-ink"
              />
            </div>
          </div>
          <div className="flex gap-3">
            <button onClick={() => setPendingDecision('approved')} disabled={submitting || !firstName.trim() || !lastName.trim()}
              className="flex-1 bg-brand-green text-white font-semibold uppercase rounded-xl py-3">
              Approve
            </button>
            <button onClick={() => setPendingDecision('rejected')} disabled={submitting || !firstName.trim() || !lastName.trim()}
              className="flex-1 bg-error text-white font-semibold uppercase rounded-xl py-3">
              Reject
            </button>
          </div>
           {(!firstName.trim() || !lastName.trim()) && (
                        <p className="text-sm text-error text-center">Please fill in your name first</p>
          )}
          {pendingDecision && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4">
              <div className="w-full max-w-2xl overflow-hidden rounded-2xl bg-paper shadow-2xl">
                <div className="h-3.5" style={{ background: 'repeating-linear-gradient(135deg, #b8d432 0px, #b8d432 14px, #2e3032 14px, #2e3032 28px)' }} />
                <div className="flex items-center gap-4 bg-[#2e3032] px-7 py-5">
                  <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#b8d432" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
                    <path d="M12 9v4" />
                    <path d="M12 17h.01" />
                  </svg>
                  <div>
                    <h2 className="font-display font-bold uppercase text-3xl leading-none text-white">
                      {pendingDecision === 'approved' ? 'Before you approve' : 'Before you reject'}
                    </h2>
                    <p className="mt-1 text-sm text-white/80">
                      {pendingDecision === 'approved'
                        ? 'By approving this proof, you are agreeing to the following:'
                        : 'Please review the following before rejecting this proof:'}
                    </p>
                  </div>
                </div>
                <div className="px-7 pt-5">
                  <div onScroll={handleTermsScroll} className="h-72 overflow-y-auto rounded-xl border border-line bg-white px-5 pb-4">
                    {TERMS.map((section) => (
                      <div key={section.title}>
                        <h3 className="mb-1.5 mt-5 border-b-2 border-line pb-1 font-display text-xl font-bold uppercase tracking-wide text-brand-green">
                          {section.title}
                        </h3>
                        {section.items.map((item) => (
                          <div key={item} className="my-2 flex gap-2.5 text-[15px] leading-snug text-ink">
                            <span className="mt-1 h-3 w-3 shrink-0 rounded-sm border-2 border-brand-green" />
                            <span>{item}</span>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                  <p className={`mt-2.5 text-sm ${scrolledToEnd ? 'text-brand-green' : 'text-ink-light'}`}>
                    {scrolledToEnd ? 'Thanks. You can now check the box below.' : 'Scroll to the bottom of the terms to continue.'}
                  </p>
                  <label className={`mt-3 flex items-start gap-3 rounded-xl border border-line bg-white/60 p-4 text-sm text-ink ${scrolledToEnd ? '' : 'opacity-50'}`}>
                    <input
                      type="checkbox"
                      checked={agreed}
                      disabled={!scrolledToEnd}
                      onChange={(e) => setAgreed(e.target.checked)}
                      className="mt-0.5 h-5 w-5 shrink-0 accent-brand-green"
                    />
                    <span>I agree and consent that I have read the terms above and completed the items listed before proceeding.</span>
                  </label>
                </div>
                <div className="flex gap-3 px-7 pb-6 pt-5">
                  <button onClick={closeModal} className="flex-1 rounded-xl border-2 border-line py-3 font-display text-lg font-bold uppercase text-ink">
                    Cancel
                  </button>
                  <button
                    onClick={confirmDecision}
                    disabled={!agreed}
                    className={`flex-[1.4] rounded-xl py-3 font-display text-lg font-bold uppercase text-white disabled:opacity-50 ${pendingDecision === 'approved' ? 'bg-brand-green' : 'bg-error'}`}
                  >
                    {pendingDecision === 'approved' ? 'Confirm approval' : 'Confirm rejection'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}