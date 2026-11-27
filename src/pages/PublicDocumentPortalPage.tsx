import React, { useEffect, useState, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ApiService } from '../services/api';
import { Quote, Invoice, Customer, BusinessSettings } from '../types';
import { QuoteDocument } from '../components/quote/QuoteDocument';
import { InvoiceDocument } from '../components/invoice/InvoiceDocument';
import { QuoteStatusBadge, InvoiceStatusBadge } from '../components/ui/StatusBadges';
import { exportQuoteToPdf } from '../utils/pdfExport';
import { BrandLogo } from '../components/ui/BrandLogo';
import {
  Download,
  Printer,
  CheckCircle2,
  XCircle,
  Loader2,
  ShieldCheck,
  AlertCircle,
} from 'lucide-react';

interface PublicDocumentPortalPageProps {
  docType: 'quote' | 'invoice';
}

export const PublicDocumentPortalPage: React.FC<PublicDocumentPortalPageProps> = ({ docType }) => {
  const { token } = useParams<{ token: string }>();
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [business, setBusiness] = useState<BusinessSettings | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  // Client decision modal state (Quotes)
  const [decisionMode, setDecisionMode] = useState<'accepted' | 'declined' | null>(null);
  const [clientName, setClientName] = useState('');
  const [clientNote, setClientNote] = useState('');
  const [isSubmittingDecision, setIsSubmittingDecision] = useState(false);
  const [decisionFeedback, setDecisionFeedback] = useState<string | null>(null);

  const documentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!token) {
      setNotFound(true);
      setLoading(false);
      return;
    }

    let mounted = true;
    const load = async () => {
      setLoading(true);
      setNotFound(false);
      try {
        if (docType === 'quote') {
          const data = await ApiService.getPublicQuote(token);
          if (!mounted) return;
          if (!data?.quote) {
            setNotFound(true);
          } else {
            setQuote(data.quote);
            setCustomer(data.customer);
            setBusiness(data.business);
            setClientName(data.customer?.name || '');
          }
        } else {
          const data = await ApiService.getPublicInvoice(token);
          if (!mounted) return;
          if (!data?.invoice) {
            setNotFound(true);
          } else {
            setInvoice(data.invoice);
            setCustomer(data.customer);
            setBusiness(data.business);
          }
        }
      } finally {
        if (mounted) setLoading(false);
      }
    };

    load();
    return () => {
      mounted = false;
    };
  }, [token, docType]);

  const handleExportPdf = async () => {
    if (!documentRef.current) return;
    setIsExporting(true);
    try {
      const docNumber = docType === 'quote' ? quote?.quoteNumber || 'Quote' : invoice?.invoiceNumber || 'Invoice';
      await exportQuoteToPdf(documentRef.current, {
        fileName: `${docNumber}_${docType === 'quote' ? 'Quotation' : 'Invoice'}.pdf`,
        quoteNumber: docNumber,
        revision: quote?.currentRevision || 1,
        businessName: business?.name || 'Quotivo',
        isDraft: false,
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleSubmitDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !decisionMode) return;
    setIsSubmittingDecision(true);
    try {
      const res = await ApiService.respondPublicQuote(token, {
        decision: decisionMode,
        note: clientNote.trim(),
        clientName: clientName.trim() || customer?.name || 'Client',
      });
      if (res.success && res.quote) {
        setQuote(res.quote);
        setDecisionFeedback(
          decisionMode === 'accepted'
            ? 'Thank you! Your acceptance has been recorded and the business has been notified.'
            : 'Your response has been recorded. The estimator will review your notes.'
        );
        setDecisionMode(null);
        setClientNote('');
      }
    } finally {
      setIsSubmittingDecision(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#fafaf9] dark:bg-neutral-950 flex flex-col items-center justify-center p-6 text-xs text-neutral-500 gap-3">
        <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
        <span>Loading secure client document...</span>
      </div>
    );
  }

  if (notFound || (!quote && !invoice)) {
    return (
      <div className="min-h-screen bg-[#fafaf9] dark:bg-neutral-950 flex flex-col items-center justify-center p-6 text-center space-y-4">
        <AlertCircle className="w-10 h-10 text-neutral-400" />
        <div className="space-y-1">
          <h1 className="text-lg font-bold text-neutral-900 dark:text-neutral-100">
            Document Link Unavailable
          </h1>
          <p className="text-xs text-neutral-500 max-w-sm">
            This share link is invalid, expired, or the document has been removed by the sender.
          </p>
        </div>
        <Link
          to="/"
          className="px-4 py-2 bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 rounded-lg text-xs font-semibold"
        >
          Return to Quotivo
        </Link>
      </div>
    );
  }

  const safeBusiness: BusinessSettings = business || {
    name: 'Quotivo Commercial Services',
    industry: 'Commercial Trade Services',
    email: '',
    phone: '',
    address: { street: '', city: '', state: '', postalCode: '', country: '' },
  };

  const canClientRespond =
    docType === 'quote' &&
    quote &&
    quote.status !== 'accepted' &&
    quote.status !== 'declined' &&
    quote.status !== 'archived';

  return (
    <div className="min-h-screen bg-[#fafaf9] dark:bg-neutral-950 flex flex-col">
      {/* Clean Client-Facing Header (Zero Internal Workspace Controls) */}
      <header className="no-print sticky top-0 z-30 bg-white/95 dark:bg-neutral-900/95 backdrop-blur-md border-b border-neutral-200 dark:border-neutral-800 px-4 sm:px-6 py-3">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {safeBusiness.logoUrl ? (
              <img
                src={safeBusiness.logoUrl}
                alt={safeBusiness.name}
                className="h-7 w-auto object-contain shrink-0"
              />
            ) : (
              <BrandLogo size="sm" />
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono font-bold text-xs sm:text-sm text-neutral-900 dark:text-neutral-100">
                  {docType === 'quote' ? quote?.quoteNumber : invoice?.invoiceNumber}
                </span>
                {docType === 'quote' && quote && <QuoteStatusBadge status={quote.status} />}
                {docType === 'invoice' && invoice && <InvoiceStatusBadge status={invoice.status} />}
              </div>
              <p className="text-[11px] text-neutral-500 truncate">
                Prepared by {safeBusiness.name}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={isExporting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 text-neutral-800 dark:text-neutral-100 rounded-lg text-xs font-semibold cursor-pointer"
            >
              {isExporting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>Download PDF</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 text-neutral-700 dark:text-neutral-200 rounded-lg text-xs font-medium cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>

            {canClientRespond && (
              <>
                <button
                  type="button"
                  onClick={() => setDecisionMode('declined')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-white dark:bg-neutral-800 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-400 hover:bg-rose-50 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span className="hidden xs:inline">Decline</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDecisionMode('accepted')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold shadow-2xs cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Accept Quote</span>
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Main Public Document Canvas */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 space-y-5">
        {decisionFeedback && (
          <div className="no-print p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-900 dark:text-emerald-200 text-xs flex items-center gap-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{decisionFeedback}</span>
          </div>
        )}

        {docType === 'quote' && quote && (
          <div ref={documentRef}>
            <QuoteDocument
              quote={quote}
              customer={customer || undefined}
              business={safeBusiness}
            />
          </div>
        )}

        {docType === 'invoice' && invoice && (
          <InvoiceDocument
            ref={documentRef}
            invoice={invoice}
            customer={customer || undefined}
            business={safeBusiness}
          />
        )}
      </main>

      <footer className="no-print py-5 border-t border-neutral-200/70 dark:border-neutral-800 text-center text-[11px] text-neutral-400">
        Verified Client Portal · Document served securely by {safeBusiness.name}
      </footer>

      {/* Client Acceptance / Decline Modal */}
      {decisionMode && quote && (
        <div className="no-print fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitDecision}
            className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl shadow-xl max-w-md w-full p-5 space-y-4 text-xs"
          >
            <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
              {decisionMode === 'accepted'
                ? `Accept Quotation ${quote.quoteNumber}`
                : `Decline / Request Revision on ${quote.quoteNumber}`}
            </h3>
            <p className="text-neutral-500 text-[11px]">
              {decisionMode === 'accepted'
                ? 'Confirm your name below to formally approve this quotation scope and commercial terms.'
                : 'Let the estimator know why you are declining or what changes you would like.'}
            </p>

            <div className="space-y-1">
              <label className="font-semibold text-neutral-700 dark:text-neutral-300 block">
                Your Name
              </label>
              <input
                type="text"
                required
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="Full Name"
                className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-neutral-100"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-neutral-700 dark:text-neutral-300 block">
                Notes / Purchase Order Reference (Optional)
              </label>
              <textarea
                rows={3}
                value={clientNote}
                onChange={(e) => setClientNote(e.target.value)}
                placeholder={
                  decisionMode === 'accepted'
                    ? 'e.g. Approved under PO #44192 — please schedule mobilization.'
                    : 'e.g. Please adjust line item quantities or timeline.'
                }
                className="w-full p-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-neutral-100"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
              <button
                type="button"
                onClick={() => setDecisionMode(null)}
                className="px-3 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmittingDecision}
                className={`px-4 py-2 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-50 ${
                  decisionMode === 'accepted'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {isSubmittingDecision
                  ? 'Submitting...'
                  : decisionMode === 'accepted'
                  ? 'Confirm Acceptance'
                  : 'Submit Response'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
