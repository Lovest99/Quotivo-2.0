import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { StorageService } from '../services/storage';
import { Invoice, InvoiceLineItem, InvoicePaymentRecord } from '../types';
import { InvoiceStatusBadge, DeliveryStatusBadge } from '../components/ui/StatusBadges';
import { CurrencyAmount } from '../components/ui/CurrencyAmount';
import { InvoiceDocument } from '../components/invoice/InvoiceDocument';
import { ShareDocumentModal } from '../components/ui/ShareDocumentModal';
import { exportQuoteToPdf } from '../utils/pdfExport';
import { formatDate, formatDateTime } from '../utils/formatters';
import {
  ArrowLeft,
  Download,
  Printer,
  Share2,
  Send,
  CheckCircle2,
  Plus,
  Trash2,
  Save,
  CircleDollarSign,
  Loader2,
  X,
  Edit3,
  FileText,
  CreditCard,
  ShieldCheck,
  Mail,
  BellRing,
  Ban,
  ExternalLink,
} from 'lucide-react';

export const InvoiceDetailPage: React.FC = () => {
  const { invoiceId } = useParams<{ invoiceId: string }>();
  const navigate = useNavigate();
  const {
    invoices,
    customers,
    business,
    currentUser,
    saveInvoice,
    deleteInvoice,
    voidInvoice,
    sendInvoiceReminder,
    approveAndAutoSendInvoice,
    showToast,
  } = useApp();

  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [activeTab, setActiveTab] = useState<'document' | 'edit' | 'payments'>('document');
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [isApproving, setIsApproving] = useState(false);
  const [isReminding, setIsReminding] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'void' | 'delete' | null>(null);

  // Payment Modal State
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<InvoicePaymentRecord['method']>('bank_transfer');
  const [paymentRef, setPaymentRef] = useState('');
  const [paymentNote, setPaymentNote] = useState('');

  const documentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!invoiceId) return;
    const found =
      invoices.find((i) => i.id === invoiceId) || StorageService.getInvoiceById(invoiceId);
    if (found) {
      setInvoice(found);
      setPaymentAmount(String(found.balanceDue > 0 ? found.balanceDue : ''));
    } else {
      showToast('Invoice not found', 'error');
      navigate('/app/invoices');
    }
  }, [invoiceId, invoices, navigate, showToast]);

  if (!invoice) {
    return (
      <div className="p-8 text-center text-xs text-neutral-500">Loading invoice details...</div>
    );
  }

  const customer = customers.find((c) => c.id === invoice.customerId);
  const canApprove = currentUser.role === 'owner' || currentUser.role === 'approver';
  const needsApproval = invoice.status === 'draft' || invoice.status === 'awaiting_approval';

  const recalcInvoice = (next: Invoice): Invoice => {
    const items = next.lineItems.map((li) => ({
      ...li,
      amount: Number((li.quantity * li.unitPrice).toFixed(2)),
    }));
    const subtotal = Number(items.reduce((s, li) => s + li.amount, 0).toFixed(2));
    const taxTotal = Number((subtotal * ((next.taxRate || 0) / 100)).toFixed(2));
    const grandTotal = Number(Math.max(0, subtotal - (next.discountTotal || 0) + taxTotal).toFixed(2));
    const amountPaid = Number(
      (next.payments || []).reduce((s, p) => s + Number(p.amount || 0), 0).toFixed(2)
    );
    const balanceDue = Number(Math.max(0, grandTotal - amountPaid).toFixed(2));
    let status = next.status;
    if (amountPaid >= grandTotal && grandTotal > 0) {
      status = 'paid';
    } else if (amountPaid > 0 && balanceDue > 0) {
      status = 'partially_paid';
    }
    return {
      ...next,
      lineItems: items,
      subtotal,
      taxTotal,
      grandTotal,
      amountPaid,
      balanceDue,
      status,
      updatedAt: new Date().toISOString(),
    };
  };

  const handleUpdateLineItem = (index: number, patch: Partial<InvoiceLineItem>) => {
    const nextItems = invoice.lineItems.map((li, i) => (i === index ? { ...li, ...patch } : li));
    setInvoice(recalcInvoice({ ...invoice, lineItems: nextItems }));
  };

  const handleAddLineItem = () => {
    const newItem: InvoiceLineItem = {
      id: `invli_${Date.now()}`,
      name: 'Additional Trade Service',
      description: '',
      quantity: 1,
      unit: 'each',
      unitPrice: 0,
      taxRate: invoice.taxRate,
      amount: 0,
    };
    setInvoice(recalcInvoice({ ...invoice, lineItems: [...invoice.lineItems, newItem] }));
  };

  const handleRemoveLineItem = (index: number) => {
    if (invoice.lineItems.length <= 1) return;
    const nextItems = invoice.lineItems.filter((_, i) => i !== index);
    setInvoice(recalcInvoice({ ...invoice, lineItems: nextItems }));
  };

  const handleSaveChanges = () => {
    const updated = saveInvoice(recalcInvoice(invoice));
    setInvoice(updated);
    showToast(`Invoice ${updated.invoiceNumber} saved to Cloud SQL`, 'success');
    setActiveTab('document');
  };

  const handleApproveAndAutoEmail = async () => {
    if (!canApprove) {
      showToast('Only Owners and Approvers can approve invoices', 'error');
      return;
    }
    setIsApproving(true);
    try {
      const res = await approveAndAutoSendInvoice(invoice);
      if (res.success && res.invoice) {
        setInvoice(res.invoice);
        if (res.emailDispatched) {
          showToast(
            `Invoice ${res.invoice.invoiceNumber} approved & automatically emailed to ${
              res.invoice.recipientEmail || customer?.email || 'client'
            }`,
            'success'
          );
        } else {
          showToast(
            `Invoice ${res.invoice.invoiceNumber} approved. Email pending provider setup (RESEND_API_KEY or N8N_API_KEY).`,
            'warning'
          );
        }
      }
    } finally {
      setIsApproving(false);
    }
  };

  const handleSendReminder = async () => {
    setIsReminding(true);
    try {
      const res = await sendInvoiceReminder(invoice.id, {
        recipientEmail: invoice.recipientEmail || customer?.email,
      });
      if (res.success && res.invoice) {
        setInvoice(res.invoice);
        showToast(
          `Payment reminder dispatched to ${invoice.recipientEmail || customer?.email}`,
          'success'
        );
      } else {
        showToast(
          res.error || 'Reminder could not be emailed. Configure RESEND_API_KEY or N8N_API_KEY.',
          'warning'
        );
      }
    } finally {
      setIsReminding(false);
    }
  };

  const handleConfirmVoidOrDelete = async () => {
    if (!confirmAction) return;
    if (confirmAction === 'void') {
      const updated = await voidInvoice(invoice.id);
      if (updated) setInvoice(updated);
      setConfirmAction(null);
    } else {
      await deleteInvoice(invoice.id);
      navigate('/app/invoices');
    }
  };

  const handleRecordPayment = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(paymentAmount);
    if (!amt || amt <= 0) {
      showToast('Enter a valid payment amount', 'warning');
      return;
    }
    const nowIso = new Date().toISOString();
    const newPayment: InvoicePaymentRecord = {
      id: `pay_${Date.now()}`,
      amount: amt,
      method: paymentMethod,
      reference: paymentRef.trim() || `REF-${Date.now().toString().slice(-6)}`,
      paidAt: nowIso,
      recordedAt: nowIso,
      recordedBy: currentUser.name,
      note: paymentNote.trim() || undefined,
    };
    const nextInv = recalcInvoice({
      ...invoice,
      payments: [...(invoice.payments || []), newPayment],
    });
    const saved = saveInvoice(nextInv);
    setInvoice(saved);
    StorageService.addActivity({
      quoteId: saved.quoteId || '',
      customerId: saved.customerId,
      type: 'invoice_paid',
      title: `Payment Recorded on ${saved.invoiceNumber}`,
      description: `Recorded ${saved.currency} ${amt.toLocaleString()} via ${paymentMethod.replace(
        '_',
        ' '
      )}. Remaining balance: ${saved.currency} ${saved.balanceDue.toLocaleString()}.`,
      performedBy: currentUser.id,
      performedByName: currentUser.name,
      timestamp: new Date().toISOString(),
    });
    setIsPaymentModalOpen(false);
    setPaymentRef('');
    setPaymentNote('');
    showToast(
      saved.balanceDue <= 0
        ? `Invoice ${saved.invoiceNumber} marked PAID IN FULL`
        : `Payment of ${saved.currency} ${amt.toLocaleString()} recorded`,
      'success'
    );
  };

  const handleExportPdf = async () => {
    if (!documentRef.current) {
      setActiveTab('document');
      showToast('Switch to Document view to export PDF', 'info');
      return;
    }
    try {
      setIsExporting(true);
      await exportQuoteToPdf(documentRef.current, {
        fileName: `${invoice.invoiceNumber}_Invoice.pdf`,
        quoteNumber: invoice.invoiceNumber,
        revision: 1,
        businessName: business.name,
        isDraft: needsApproval,
      });
      showToast(`Exported ${invoice.invoiceNumber}_Invoice.pdf`, 'success');
    } catch {
      showToast('PDF export failed — try browser print instead', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto space-y-5 animate-in fade-in duration-200">
      {/* Compact Single-Row Sticky Header — Zero Overlap */}
      <div className="no-print sticky top-14 z-20 -mx-4 sm:-mx-6 lg:-mx-8 -mt-4 sm:-mt-6 lg:-mt-8 px-4 sm:px-6 lg:px-8 py-2.5 bg-white/95 dark:bg-neutral-900/95 backdrop-blur-md border-b border-neutral-200/90 dark:border-neutral-800 shadow-2xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Link
              to="/app/invoices"
              className="p-1 text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 rounded-md hover:bg-neutral-100 dark:hover:bg-neutral-800 shrink-0"
              title="Back to invoices"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <span className="font-mono font-bold text-xs sm:text-base text-neutral-900 dark:text-neutral-100 shrink-0">
              {invoice.invoiceNumber}
            </span>
            <InvoiceStatusBadge status={invoice.status} />
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsShareOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span className="hidden sm:inline">Share</span>
            </button>

            <button
              type="button"
              onClick={handleExportPdf}
              disabled={isExporting}
              className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 text-neutral-700 dark:text-neutral-200 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isExporting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span className="hidden md:inline">PDF</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="hidden md:inline-flex items-center gap-1 px-2.5 py-1.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 text-neutral-700 dark:text-neutral-200 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>

            {needsApproval && canApprove && (
              <button
                type="button"
                disabled={isApproving}
                onClick={handleApproveAndAutoEmail}
                className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-md text-xs font-semibold shadow-2xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isApproving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span className="sm:hidden">Approve</span>
                <span className="hidden sm:inline">Approve & Auto-Email</span>
              </button>
            )}

            {!needsApproval && invoice.status !== 'void' && invoice.balanceDue > 0 && (
              <>
                <button
                  type="button"
                  disabled={isReminding}
                  onClick={handleSendReminder}
                  className="hidden lg:inline-flex items-center gap-1 px-2.5 py-1.5 bg-white dark:bg-neutral-800 border border-amber-300 dark:border-amber-800 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-700 dark:text-amber-400 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  title="Send payment reminder email to client"
                >
                  {isReminding ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <BellRing className="w-3.5 h-3.5" />
                  )}
                  <span>Remind</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPaymentAmount(String(invoice.balanceDue));
                    setIsPaymentModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-xs font-semibold shadow-2xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <CircleDollarSign className="w-3.5 h-3.5" />
                  <span className="sm:hidden">Pay</span>
                  <span className="hidden sm:inline">Record Payment</span>
                </button>
              </>
            )}

            {canApprove && invoice.status !== 'void' && (
              <button
                type="button"
                onClick={() => setConfirmAction('void')}
                className="hidden sm:inline-flex items-center p-1.5 text-neutral-400 hover:text-amber-600 rounded-md hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer shrink-0"
                title="Void invoice"
              >
                <Ban className="w-3.5 h-3.5" />
              </button>
            )}

            {canApprove && (
              <button
                type="button"
                onClick={() => setConfirmAction('delete')}
                className="inline-flex items-center p-1.5 text-neutral-400 hover:text-rose-600 rounded-md hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer shrink-0"
                title="Delete invoice"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Sub-nav Tabs */}
        <div className="flex items-center gap-1 pt-2 mt-2 border-t border-neutral-100 dark:border-neutral-800 text-xs">
          {[
            { key: 'document', label: 'Document', icon: FileText },
            { key: 'edit', label: 'Edit Line Items', icon: Edit3 },
            { key: 'payments', label: `Payments (${invoice.payments?.length || 0})`, icon: CreditCard },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key as any)}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md font-medium transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === tab.key
                  ? 'bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 font-semibold'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800'
              }`}
            >
              <tab.icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Auto-Email Governance Banner */}
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          {invoice.sentAt ? (
            <>
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="text-neutral-700 dark:text-neutral-300 truncate">
                Approved by <strong>{invoice.approvedByName || 'Authorized Signatory'}</strong> · Auto-emailed to{' '}
                <strong className="font-mono">{invoice.recipientEmail || customer?.email}</strong> on{' '}
                {formatDateTime(invoice.sentAt)}
              </span>
            </>
          ) : (
            <>
              <Mail className="w-4 h-4 text-blue-600 shrink-0" />
              <span className="text-neutral-700 dark:text-neutral-300">
                Approving this invoice automatically emails{' '}
                <strong className="font-mono">{invoice.recipientEmail || customer?.email || 'the client'}</strong> via your dispatch pipeline.
              </span>
            </>
          )}
        </div>
        <div className="flex items-center gap-3 shrink-0 flex-wrap">
          <DeliveryStatusBadge status={invoice.deliveryStatus} />
          {invoice.publicToken && (
            <Link
              to={`/p/invoice/${invoice.publicToken}`}
              target="_blank"
              className="inline-flex items-center gap-1 text-neutral-600 dark:text-neutral-300 hover:text-blue-600 font-medium whitespace-nowrap"
            >
              <span>Client View</span>
              <ExternalLink className="w-3 h-3" />
            </Link>
          )}
          {invoice.quoteId && (
            <Link
              to={`/app/quotes/${invoice.quoteId}`}
              className="text-blue-600 dark:text-blue-400 font-medium hover:underline whitespace-nowrap"
            >
              View {invoice.quoteNumber} &rarr;
            </Link>
          )}
        </div>
      </div>

      {/* TAB 1: DOCUMENT PREVIEW */}
      {activeTab === 'document' && (
        <InvoiceDocument
          ref={documentRef}
          invoice={invoice}
          customer={customer}
          business={business}
        />
      )}

      {/* TAB 2: INLINE EDITOR */}
      {activeTab === 'edit' && (
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2 space-y-1">
              <label className="font-semibold text-neutral-700 dark:text-neutral-300 block">
                Invoice Title
              </label>
              <input
                type="text"
                value={invoice.title}
                onChange={(e) => setInvoice({ ...invoice, title: e.target.value })}
                className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-neutral-100"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-neutral-700 dark:text-neutral-300 block">
                Due Date
              </label>
              <input
                type="date"
                value={invoice.dueDate}
                onChange={(e) => setInvoice({ ...invoice, dueDate: e.target.value })}
                className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg font-mono text-neutral-900 dark:text-neutral-100"
              />
            </div>
          </div>

          {/* Line Items */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold uppercase tracking-wider text-[11px] text-neutral-500">
                Billable Line Items
              </h3>
              <button
                type="button"
                onClick={handleAddLineItem}
                className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-semibold hover:underline cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Item</span>
              </button>
            </div>

            <div className="space-y-2">
              {invoice.lineItems.map((item, idx) => (
                <div
                  key={item.id}
                  className="p-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-800/30 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-start"
                >
                  <div className="sm:col-span-5 space-y-1.5">
                    <input
                      type="text"
                      value={item.name}
                      onChange={(e) => handleUpdateLineItem(idx, { name: e.target.value })}
                      placeholder="Item name"
                      className="w-full px-2.5 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-md font-semibold text-neutral-900 dark:text-neutral-100"
                    />
                    <input
                      type="text"
                      value={item.description}
                      onChange={(e) => handleUpdateLineItem(idx, { description: e.target.value })}
                      placeholder="Description / specification"
                      className="w-full px-2.5 py-1 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-md text-[11px] text-neutral-600 dark:text-neutral-300"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="text-[10px] text-neutral-400 block mb-0.5">Qty</label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={item.quantity}
                      onChange={(e) => handleUpdateLineItem(idx, { quantity: Number(e.target.value) })}
                      className="w-full px-2.5 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-md font-mono text-right text-neutral-900 dark:text-neutral-100"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="text-[10px] text-neutral-400 block mb-0.5">Unit Rate</label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={item.unitPrice}
                      onChange={(e) => handleUpdateLineItem(idx, { unitPrice: Number(e.target.value) })}
                      className="w-full px-2.5 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-md font-mono text-right text-neutral-900 dark:text-neutral-100"
                    />
                  </div>

                  <div className="sm:col-span-2 text-right pt-4 font-mono font-bold text-neutral-900 dark:text-neutral-100">
                    <CurrencyAmount amount={item.quantity * item.unitPrice} currency={invoice.currency} />
                  </div>

                  <div className="sm:col-span-1 flex justify-end pt-3">
                    <button
                      type="button"
                      onClick={() => handleRemoveLineItem(idx)}
                      disabled={invoice.lineItems.length <= 1}
                      className="p-1.5 text-neutral-400 hover:text-rose-600 disabled:opacity-30 cursor-pointer"
                      title="Remove line item"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-neutral-100 dark:border-neutral-800">
            <div className="space-y-1">
              <label className="font-semibold text-neutral-700 dark:text-neutral-300 block">
                Tax Rate (%)
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={invoice.taxRate}
                onChange={(e) =>
                  setInvoice(recalcInvoice({ ...invoice, taxRate: Number(e.target.value) }))
                }
                className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg font-mono text-neutral-900 dark:text-neutral-100"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-neutral-700 dark:text-neutral-300 block">
                Recipient Email
              </label>
              <input
                type="email"
                value={invoice.recipientEmail || customer?.email || ''}
                onChange={(e) => setInvoice({ ...invoice, recipientEmail: e.target.value })}
                className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-neutral-100"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-neutral-700 dark:text-neutral-300 block">
                Payment Terms
              </label>
              <input
                type="text"
                value={invoice.paymentTerms}
                onChange={(e) => setInvoice({ ...invoice, paymentTerms: e.target.value })}
                className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-neutral-100"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-neutral-100 dark:border-neutral-800">
            <div className="font-mono text-sm font-bold text-neutral-900 dark:text-neutral-100">
              Total: <CurrencyAmount amount={invoice.grandTotal} currency={invoice.currency} />
            </div>
            <button
              type="button"
              onClick={handleSaveChanges}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:text-neutral-900 text-white rounded-lg font-semibold cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Invoice</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 3: PAYMENTS LEDGER */}
      {activeTab === 'payments' && (
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-4 text-xs">
          <div className="flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800 pb-3">
            <div>
              <h3 className="font-bold text-neutral-900 dark:text-neutral-100">Payment Ledger</h3>
              <p className="text-[11px] text-neutral-500">
                Paid: <CurrencyAmount amount={invoice.amountPaid} currency={invoice.currency} className="font-semibold text-emerald-600" /> · Balance Due:{' '}
                <CurrencyAmount amount={invoice.balanceDue} currency={invoice.currency} className="font-semibold text-neutral-900 dark:text-neutral-100" />
              </p>
            </div>
            {invoice.balanceDue > 0 && (
              <button
                type="button"
                onClick={() => {
                  setPaymentAmount(String(invoice.balanceDue));
                  setIsPaymentModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Record Payment</span>
              </button>
            )}
          </div>

          {invoice.payments && invoice.payments.length > 0 ? (
            <div className="space-y-2.5">
              {invoice.payments.map((p) => (
                <div
                  key={p.id}
                  className="p-3.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-800/40 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      <span className="font-semibold text-neutral-900 dark:text-neutral-100 capitalize">
                        {p.method.replace('_', ' ')}
                      </span>
                      <span className="font-mono text-[11px] text-neutral-500">#{p.reference}</span>
                    </div>
                    <p className="text-[11px] text-neutral-500 mt-0.5">
                      Recorded {formatDateTime(p.recordedAt)} by {p.recordedBy}
                      {p.note ? ` · ${p.note}` : ''}
                    </p>
                  </div>
                  <CurrencyAmount
                    amount={p.amount}
                    currency={invoice.currency}
                    className="font-mono font-bold text-sm text-emerald-700 dark:text-emerald-400 shrink-0"
                  />
                </div>
              ))}
            </div>
          ) : (
            <div className="py-10 text-center text-neutral-400">
              No payments have been recorded against this invoice yet.
            </div>
          )}
        </div>
      )}

      {/* Record Payment Modal */}
      {isPaymentModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleRecordPayment}
            className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl shadow-xl max-w-md w-full p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800 pb-3">
              <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                Record Payment — {invoice.invoiceNumber}
              </h3>
              <button
                type="button"
                onClick={() => setIsPaymentModalOpen(false)}
                className="p-1 text-neutral-400 hover:text-neutral-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-semibold text-neutral-700 dark:text-neutral-300 block">
                  Amount ({invoice.currency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={paymentAmount}
                  onChange={(e) => setPaymentAmount(e.target.value)}
                  className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg font-mono text-neutral-900 dark:text-neutral-100"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-neutral-700 dark:text-neutral-300 block">
                  Method
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as any)}
                  className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-neutral-100"
                >
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="ach">ACH / Wire</option>
                  <option value="card">Card</option>
                  <option value="check">Check</option>
                  <option value="cash">Cash</option>
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-neutral-700 dark:text-neutral-300 block">
                Transaction Reference
              </label>
              <input
                type="text"
                value={paymentRef}
                onChange={(e) => setPaymentRef(e.target.value)}
                placeholder="e.g. WIRE-884210"
                className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg font-mono text-neutral-900 dark:text-neutral-100"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-neutral-700 dark:text-neutral-300 block">
                Note (Optional)
              </label>
              <input
                type="text"
                value={paymentNote}
                onChange={(e) => setPaymentNote(e.target.value)}
                placeholder="Settlement notes"
                className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-neutral-100"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
              <button
                type="button"
                onClick={() => setIsPaymentModalOpen(false)}
                className="px-3 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold cursor-pointer"
              >
                Confirm Payment
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Void / Delete Confirmation Modal */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl shadow-xl max-w-sm w-full p-5 space-y-4 text-xs">
            <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
              {confirmAction === 'void'
                ? `Void Invoice ${invoice.invoiceNumber}?`
                : `Delete Invoice ${invoice.invoiceNumber}?`}
            </h3>
            <p className="text-neutral-600 dark:text-neutral-400">
              {confirmAction === 'void'
                ? 'Voiding clears the open balance and marks this invoice cancelled while preserving the audit record.'
                : 'This permanently deletes the invoice and its line items from Cloud SQL.'}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmVoidOrDelete}
                className={`px-3.5 py-1.5 rounded-lg text-white font-semibold cursor-pointer ${
                  confirmAction === 'void'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {confirmAction === 'void' ? 'Confirm Void' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Share Modal */}
      <ShareDocumentModal
        isOpen={isShareOpen}
        onClose={() => setIsShareOpen(false)}
        document={{
          id: invoice.id,
          publicToken: invoice.publicToken,
          type: 'invoice',
          number: invoice.invoiceNumber,
          title: invoice.title,
          grandTotal: invoice.grandTotal,
          balanceDue: invoice.balanceDue,
          currency: invoice.currency,
          dateLabel: 'Due Date',
          dateValue: formatDate(invoice.dueDate),
          status: invoice.status,
          summary: invoice.summary,
        }}
        customer={customer}
        business={business}
        onDirectEmailSend={async (payload) => {
          const res = await approveAndAutoSendInvoice(invoice, payload);
          if (res.success && res.invoice) {
            setInvoice(res.invoice);
          }
          return Boolean(res.emailDispatched);
        }}
      />
    </div>
  );
};
