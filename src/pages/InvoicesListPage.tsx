import React, { useState, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services/api';
import { StorageService } from '../services/storage';
import { Invoice, InvoiceStatus } from '../types';
import { InvoiceStatusBadge } from '../components/ui/StatusBadges';
import { CurrencyAmount } from '../components/ui/CurrencyAmount';
import { ShareDocumentModal } from '../components/ui/ShareDocumentModal';
import { formatDate } from '../utils/formatters';
import {
  Receipt,
  Plus,
  Search,
  Share2,
  CheckCircle2,
  Send,
  FileSpreadsheet,
  SlidersHorizontal,
  X,
  Loader2,
  ArrowRight,
  Calculator,
  Clock,
  CircleDollarSign,
} from 'lucide-react';

export const InvoicesListPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    invoices,
    quotes,
    customers,
    catalogue,
    business,
    quoteDefaults,
    currentUser,
    saveInvoice,
    createInvoiceFromQuote,
    approveAndAutoSendInvoice,
    showToast,
  } = useApp();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | InvoiceStatus>('all');
  const [shareInvoice, setShareInvoice] = useState<Invoice | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);

  // Smart Invoice Builder Modal state
  const [isBuilderOpen, setIsBuilderOpen] = useState(false);
  const [builderMode, setBuilderMode] = useState<'ai' | 'from_quote'>('ai');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(customers[0]?.id || '');
  const [promptText, setPromptText] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);

  // Convert from Quote state
  const [selectedQuoteId, setSelectedQuoteId] = useState<string>(
    quotes.find((q) => q.status === 'accepted' || q.status === 'approved' || q.status === 'sent')?.id ||
      quotes[0]?.id ||
      ''
  );
  const [billingType, setBillingType] = useState<'full' | 'deposit' | 'milestone' | 'final'>('full');
  const [customPercent, setCustomPercent] = useState<number>(30);

  const canApprove = currentUser.role === 'owner' || currentUser.role === 'approver';

  // Executive KPIs
  const metrics = useMemo(() => {
    const totalInvoiced = invoices.reduce((sum, i) => sum + (i.grandTotal || 0), 0);
    const totalCollected = invoices.reduce((sum, i) => sum + (i.amountPaid || 0), 0);
    const totalOutstanding = invoices.reduce((sum, i) => sum + Math.max(0, i.balanceDue || 0), 0);
    const pendingApproval = invoices.filter((i) => i.status === 'awaiting_approval').length;
    return { totalInvoiced, totalCollected, totalOutstanding, pendingApproval };
  }, [invoices]);

  const filteredInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return invoices
      .filter((inv) => {
        if (statusFilter !== 'all' && inv.status !== statusFilter) return false;
        if (!q) return true;
        const cust = customers.find((c) => c.id === inv.customerId);
        return (
          inv.invoiceNumber.toLowerCase().includes(q) ||
          inv.title.toLowerCase().includes(q) ||
          (inv.quoteNumber || '').toLowerCase().includes(q) ||
          (cust?.name || '').toLowerCase().includes(q) ||
          (cust?.companyName || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [invoices, searchQuery, statusFilter, customers]);

  const handleGenerateSmartInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promptText.trim()) {
      showToast('Describe the completed work or billable milestone first', 'warning');
      return;
    }

    const cust = customers.find((c) => c.id === selectedCustomerId) || customers[0];
    setIsGenerating(true);
    try {
      const aiResult = await ApiService.generateSmartInvoice({
        promptText: promptText.trim(),
        customerName: cust?.companyName || cust?.name,
        currency: quoteDefaults.currency || 'USD',
        defaultTaxRate: quoteDefaults.defaultTaxRate ?? 8.25,
        catalogueItems: catalogue.map((c) => ({
          id: c.id,
          name: c.name,
          description: c.description,
          unit: c.unit,
          unitPrice: c.unitPrice,
        })),
      });

      const now = new Date();
      const invoiceNumber = StorageService.getNextInvoiceNumber();
      const issueDate = now.toISOString().split('T')[0];
      const dueInDays = Number(aiResult?.dueInDays) || 14;
      const dueDate = new Date(now.getTime() + dueInDays * 86400000).toISOString().split('T')[0];
      const taxRate = quoteDefaults.defaultTaxRate ?? 8.25;

      const lineItems =
        aiResult && Array.isArray(aiResult.lineItems) && aiResult.lineItems.length > 0
          ? aiResult.lineItems.map((li: any, idx: number) => {
              const qty = Number(li.quantity) || 1;
              const rate = Number(li.unitPrice) || 0;
              return {
                id: `invli_${Date.now()}_${idx}`,
                name: li.name || 'Billable Trade Item',
                description: li.description || '',
                quantity: qty,
                unit: li.unit || 'each',
                unitPrice: rate,
                taxRate,
                amount: Number((qty * rate).toFixed(2)),
              };
            })
          : [
              {
                id: `invli_${Date.now()}_0`,
                name: promptText.trim().slice(0, 72),
                description: promptText.trim(),
                quantity: 1,
                unit: 'lump sum',
                unitPrice: 1250,
                taxRate,
                amount: 1250,
              },
            ];

      const subtotal = Number(lineItems.reduce((s: number, li: any) => s + li.amount, 0).toFixed(2));
      const taxTotal = Number((subtotal * (taxRate / 100)).toFixed(2));
      const grandTotal = Number((subtotal + taxTotal).toFixed(2));

      const created: Invoice = {
        id: `inv_${Date.now()}`,
        invoiceNumber,
        title: aiResult?.title || promptText.trim().slice(0, 68),
        customerId: cust?.id || '',
        currency: quoteDefaults.currency || 'USD',
        status: 'awaiting_approval',
        deliveryStatus: 'not_sent',
        billingType: aiResult?.billingType || 'full',
        createdById: currentUser.id,
        createdByName: currentUser.name,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
        issueDate,
        dueDate,
        paymentTerms: aiResult?.paymentTerms || `Net ${dueInDays} Days from invoice date.`,
        bankDetails:
          business.bankDetails ||
          `Payable to ${business.legalName || business.name}. Reference Invoice #${invoiceNumber}.`,
        notes: aiResult?.notes || 'Thank you for your business.',
        summary: aiResult?.summary || promptText.trim(),
        lineItems,
        subtotal,
        discountTotal: 0,
        taxRate,
        taxTotal,
        grandTotal,
        amountPaid: 0,
        balanceDue: grandTotal,
        payments: [],
        recipientEmail: cust?.email || '',
      };

      const saved = saveInvoice(created);
      showToast(`Smart invoice ${saved.invoiceNumber} drafted and ready for approval`, 'success');
      setIsBuilderOpen(false);
      setPromptText('');
      navigate(`/app/invoices/${saved.id}`);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleConvertFromQuote = (e: React.FormEvent) => {
    e.preventDefault();
    const quote = quotes.find((q) => q.id === selectedQuoteId);
    if (!quote) {
      showToast('Select a quotation to convert', 'warning');
      return;
    }
    const created = createInvoiceFromQuote(
      quote,
      billingType,
      billingType === 'full' ? undefined : customPercent
    );
    showToast(`Invoice ${created.invoiceNumber} created from ${quote.quoteNumber}`, 'success');
    setIsBuilderOpen(false);
    navigate(`/app/invoices/${created.id}`);
  };

  const handleQuickApproveAndEmail = async (inv: Invoice) => {
    if (!canApprove) {
      showToast('Only Owners and Approvers can approve invoices', 'error');
      return;
    }
    setApprovingId(inv.id);
    try {
      const res = await approveAndAutoSendInvoice(inv);
      if (res.success) {
        if (res.emailDispatched) {
          showToast(
            `Invoice ${inv.invoiceNumber} approved & automatically emailed to ${
              res.invoice?.recipientEmail || 'client'
            }`,
            'success'
          );
        } else {
          showToast(
            `Invoice ${inv.invoiceNumber} approved (configure RESEND_API_KEY or N8N_API_KEY for auto-email)`,
            'warning'
          );
        }
      }
    } finally {
      setApprovingId(null);
    }
  };

  const statusTabs: { key: 'all' | InvoiceStatus; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'awaiting_approval', label: 'Awaiting Approval' },
    { key: 'sent', label: 'Sent' },
    { key: 'partially_paid', label: 'Partial' },
    { key: 'paid', label: 'Paid' },
    { key: 'overdue', label: 'Overdue' },
  ];

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-5 animate-in fade-in duration-200">
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-neutral-200 dark:border-neutral-800">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
            <Receipt className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>Invoices & Billing</span>
          </h1>
          <p className="text-xs text-neutral-500 mt-0.5">
            Draft itemized trade invoices, convert approved quotations, and auto-email clients on sign-off.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setBuilderMode('from_quote');
              setIsBuilderOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 text-neutral-800 dark:text-neutral-200 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-neutral-500" />
            <span>From Quote</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setBuilderMode('ai');
              setIsBuilderOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold shadow-2xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Smart Invoice</span>
          </button>
        </div>
      </div>

      {/* Executive 4-Card KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-neutral-500 text-[11px] font-medium">
            <span>Total Invoiced</span>
            <Calculator className="w-3.5 h-3.5 text-neutral-400" />
          </div>
          <div className="mt-1.5 text-lg sm:text-xl font-bold font-mono tabular-nums text-neutral-900 dark:text-neutral-100">
            <CurrencyAmount amount={metrics.totalInvoiced} currency={quoteDefaults.currency} />
          </div>
          <p className="text-[11px] text-neutral-400 mt-0.5">{invoices.length} total invoices</p>
        </div>

        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-neutral-500 text-[11px] font-medium">
            <span>Collected</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
          </div>
          <div className="mt-1.5 text-lg sm:text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            <CurrencyAmount amount={metrics.totalCollected} currency={quoteDefaults.currency} />
          </div>
          <p className="text-[11px] text-neutral-400 mt-0.5">Settled receivables</p>
        </div>

        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-neutral-500 text-[11px] font-medium">
            <span>Outstanding</span>
            <CircleDollarSign className="w-3.5 h-3.5 text-blue-600" />
          </div>
          <div className="mt-1.5 text-lg sm:text-xl font-bold font-mono tabular-nums text-neutral-900 dark:text-neutral-100">
            <CurrencyAmount amount={metrics.totalOutstanding} currency={quoteDefaults.currency} />
          </div>
          <p className="text-[11px] text-neutral-400 mt-0.5">Open balance due</p>
        </div>

        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-neutral-500 text-[11px] font-medium">
            <span>Pending Sign-Off</span>
            <Clock className="w-3.5 h-3.5 text-amber-500" />
          </div>
          <div className="mt-1.5 text-lg sm:text-xl font-bold font-mono tabular-nums text-neutral-900 dark:text-neutral-100">
            {metrics.pendingApproval}
          </div>
          <p className="text-[11px] text-neutral-400 mt-0.5">Auto-emails on approval</p>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
          {statusTabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                statusFilter === tab.key
                  ? 'bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 font-semibold'
                  : 'bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72 shrink-0">
          <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search invoice #, quote #, client..."
            className="w-full pl-8 pr-3 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-lg text-xs text-neutral-900 dark:text-neutral-100 focus:outline-hidden focus:border-blue-600"
          />
        </div>
      </div>

      {/* Desktop Table */}
      <div className="hidden md:block bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-neutral-50 dark:bg-neutral-800/50 border-b border-neutral-200 dark:border-neutral-800 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
              <tr>
                <th className="px-4 py-3">Invoice</th>
                <th className="px-4 py-3">Client & Project</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Due Date</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3 text-right">Balance</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {filteredInvoices.map((inv) => {
                const cust = customers.find((c) => c.id === inv.customerId);
                return (
                  <tr
                    key={inv.id}
                    className="hover:bg-neutral-50/70 dark:hover:bg-neutral-800/40 transition-colors"
                  >
                    <td className="px-4 py-3 align-middle whitespace-nowrap">
                      <Link
                        to={`/app/invoices/${inv.id}`}
                        className="font-mono font-bold text-blue-600 dark:text-blue-400 hover:underline block"
                      >
                        {inv.invoiceNumber}
                      </Link>
                      {inv.quoteNumber && (
                        <span className="font-mono text-[10px] text-neutral-400">
                          Ref {inv.quoteNumber}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 align-middle max-w-xs">
                      <Link
                        to={`/app/invoices/${inv.id}`}
                        className="font-semibold text-neutral-900 dark:text-neutral-100 hover:text-blue-600 truncate block"
                      >
                        {inv.title}
                      </Link>
                      <span className="text-[11px] text-neutral-500 truncate block">
                        {cust?.companyName || cust?.name || 'Client'}
                      </span>
                    </td>
                    <td className="px-4 py-3 align-middle whitespace-nowrap">
                      <InvoiceStatusBadge status={inv.status} />
                    </td>
                    <td className="px-4 py-3 align-middle font-mono tabular-nums text-neutral-600 dark:text-neutral-400 whitespace-nowrap">
                      {formatDate(inv.dueDate)}
                    </td>
                    <td className="px-4 py-3 align-middle text-right font-mono tabular-nums font-semibold text-neutral-900 dark:text-neutral-100 whitespace-nowrap">
                      <CurrencyAmount amount={inv.grandTotal} currency={inv.currency} />
                    </td>
                    <td className="px-4 py-3 align-middle text-right font-mono tabular-nums whitespace-nowrap">
                      <CurrencyAmount
                        amount={inv.balanceDue}
                        currency={inv.currency}
                        className={
                          inv.balanceDue <= 0
                            ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                            : 'text-neutral-800 dark:text-neutral-200 font-semibold'
                        }
                      />
                    </td>
                    <td className="px-4 py-3 align-middle text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {canApprove && inv.status === 'awaiting_approval' && (
                          <button
                            type="button"
                            disabled={approvingId === inv.id}
                            onClick={() => handleQuickApproveAndEmail(inv)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-md text-[11px] font-semibold cursor-pointer"
                            title="Approve and automatically email client"
                          >
                            {approvingId === inv.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Send className="w-3 h-3" />
                            )}
                            <span>Approve & Email</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setShareInvoice(inv)}
                          className="p-1.5 text-neutral-500 hover:text-blue-600 dark:hover:text-blue-400 rounded-md hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                          title="Share via WhatsApp, LinkedIn, or Email"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                        </button>
                        <Link
                          to={`/app/invoices/${inv.id}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 rounded-md text-[11px] font-semibold transition-colors"
                        >
                          <span>Open</span>
                        </Link>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredInvoices.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-neutral-400">
                    No invoices match your filter. Create a Smart Invoice or convert an approved quotation.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Cards (< md) */}
      <div className="md:hidden space-y-2.5">
        {filteredInvoices.map((inv) => {
          const cust = customers.find((c) => c.id === inv.customerId);
          return (
            <div
              key={inv.id}
              className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-3.5 space-y-2.5 text-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Link
                      to={`/app/invoices/${inv.id}`}
                      className="font-mono font-bold text-blue-600 dark:text-blue-400"
                    >
                      {inv.invoiceNumber}
                    </Link>
                    <InvoiceStatusBadge status={inv.status} />
                  </div>
                  <Link
                    to={`/app/invoices/${inv.id}`}
                    className="font-semibold text-neutral-900 dark:text-neutral-100 mt-1 block truncate"
                  >
                    {inv.title}
                  </Link>
                  <p className="text-[11px] text-neutral-500 truncate">
                    {cust?.companyName || cust?.name} · Due {formatDate(inv.dueDate)}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <CurrencyAmount
                    amount={inv.grandTotal}
                    currency={inv.currency}
                    className="font-bold font-mono text-sm text-neutral-900 dark:text-neutral-100 block"
                  />
                  <span className="text-[10px] font-mono text-neutral-500">
                    Due: <CurrencyAmount amount={inv.balanceDue} currency={inv.currency} />
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                <button
                  type="button"
                  onClick={() => setShareInvoice(inv)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-neutral-700 dark:text-neutral-300 bg-neutral-100 dark:bg-neutral-800 rounded-md"
                >
                  <Share2 className="w-3 h-3" />
                  <span>Share</span>
                </button>
                <div className="flex items-center gap-1.5">
                  {canApprove && inv.status === 'awaiting_approval' && (
                    <button
                      type="button"
                      disabled={approvingId === inv.id}
                      onClick={() => handleQuickApproveAndEmail(inv)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 text-white rounded-md text-[11px] font-semibold"
                    >
                      <Send className="w-3 h-3" />
                      <span>Approve & Email</span>
                    </button>
                  )}
                  <Link
                    to={`/app/invoices/${inv.id}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 rounded-md text-[11px] font-semibold"
                  >
                    <span>Open</span>
                    <ArrowRight className="w-3 h-3" />
                  </Link>
                </div>
              </div>
            </div>
          );
        })}

        {filteredInvoices.length === 0 && (
          <div className="py-10 text-center text-xs text-neutral-400 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-6">
            No invoices found for this filter.
          </div>
        )}
      </div>

      {/* Smart Invoice Builder Modal */}
      {isBuilderOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl shadow-xl max-w-lg w-full overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-100 dark:border-neutral-800">
              <div className="flex items-center gap-2">
                <Receipt className="w-4 h-4 text-blue-600" />
                <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                  Create Commercial Invoice
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsBuilderOpen(false)}
                className="p-1 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Mode Switcher */}
            <div className="px-5 pt-4">
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-neutral-100 dark:bg-neutral-800 rounded-lg text-xs">
                <button
                  type="button"
                  onClick={() => setBuilderMode('ai')}
                  className={`py-2 px-3 rounded-md font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    builderMode === 'ai'
                      ? 'bg-white dark:bg-neutral-900 text-blue-600 dark:text-blue-400 shadow-2xs'
                      : 'text-neutral-600 dark:text-neutral-400'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Smart AI Draft</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBuilderMode('from_quote')}
                  className={`py-2 px-3 rounded-md font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    builderMode === 'from_quote'
                      ? 'bg-white dark:bg-neutral-900 text-blue-600 dark:text-blue-400 shadow-2xs'
                      : 'text-neutral-600 dark:text-neutral-400'
                  }`}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>From Quotation</span>
                </button>
              </div>
            </div>

            {builderMode === 'ai' ? (
              <form onSubmit={handleGenerateSmartInvoice} className="p-5 space-y-4 text-xs">
                <div className="space-y-1">
                  <label className="font-semibold text-neutral-700 dark:text-neutral-300 block">
                    Client Account
                  </label>
                  <select
                    value={selectedCustomerId}
                    onChange={(e) => setSelectedCustomerId(e.target.value)}
                    className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-neutral-100"
                  >
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.companyName ? `${c.companyName} (${c.name})` : c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-neutral-700 dark:text-neutral-300 block">
                    Describe Billable Work, Quantities, or Milestone
                  </label>
                  <textarea
                    value={promptText}
                    onChange={(e) => setPromptText(e.target.value)}
                    rows={4}
                    placeholder="e.g. Bill 120 linear meters of industrial perimeter security fencing installed at Bay 4, plus 1 automated slide gate controller and 8 hours commissioning labor. Net 14 days."
                    className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg text-xs leading-relaxed text-neutral-900 dark:text-neutral-100 focus:outline-hidden focus:border-blue-600"
                  />
                  <p className="text-[11px] text-neutral-500">
                    Matches your active price catalogue, computes line totals and tax, and drafts payment terms automatically.
                  </p>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                  <button
                    type="button"
                    onClick={() => setIsBuilderOpen(false)}
                    className="px-3 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 text-xs font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isGenerating}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg text-xs font-semibold shadow-2xs cursor-pointer"
                  >
                    {isGenerating ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Generating Draft...</span>
                      </>
                    ) : (
                      <>
                        <Calculator className="w-3.5 h-3.5" />
                        <span>Generate Smart Invoice</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleConvertFromQuote} className="p-5 space-y-4 text-xs">
                <div className="space-y-1">
                  <label className="font-semibold text-neutral-700 dark:text-neutral-300 block">
                    Source Quotation
                  </label>
                  <select
                    value={selectedQuoteId}
                    onChange={(e) => setSelectedQuoteId(e.target.value)}
                    className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-neutral-100"
                  >
                    {quotes.map((q) => (
                      <option key={q.id} value={q.id}>
                        {q.quoteNumber} — {q.title} ({q.currency} {q.grandTotal.toLocaleString()})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="font-semibold text-neutral-700 dark:text-neutral-300 block">
                    Billing Draw Type
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {(['full', 'deposit', 'milestone', 'final'] as const).map((bt) => (
                      <button
                        key={bt}
                        type="button"
                        onClick={() => {
                          setBillingType(bt);
                          if (bt === 'deposit') setCustomPercent(30);
                          if (bt === 'milestone') setCustomPercent(40);
                          if (bt === 'final') setCustomPercent(70);
                        }}
                        className={`py-2 px-2 rounded-lg border text-xs font-semibold capitalize cursor-pointer transition-colors ${
                          billingType === bt
                            ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                            : 'border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-400'
                        }`}
                      >
                        {bt}
                      </button>
                    ))}
                  </div>
                </div>

                {billingType !== 'full' && (
                  <div className="space-y-1">
                    <label className="font-semibold text-neutral-700 dark:text-neutral-300 block">
                      Billing Percentage (%)
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={100}
                      value={customPercent}
                      onChange={(e) => setCustomPercent(Number(e.target.value))}
                      className="w-32 px-3 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg font-mono text-xs text-neutral-900 dark:text-neutral-100"
                    />
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                  <button
                    type="button"
                    onClick={() => setIsBuilderOpen(false)}
                    className="px-3 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 text-xs font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:text-neutral-900 text-white rounded-lg text-xs font-semibold shadow-2xs cursor-pointer"
                  >
                    <Receipt className="w-3.5 h-3.5" />
                    <span>Convert to Invoice</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Share Invoice Modal */}
      {shareInvoice && (
        <ShareDocumentModal
          isOpen={Boolean(shareInvoice)}
          onClose={() => setShareInvoice(null)}
          document={{
            id: shareInvoice.id,
            publicToken: shareInvoice.publicToken,
            type: 'invoice',
            number: shareInvoice.invoiceNumber,
            title: shareInvoice.title,
            grandTotal: shareInvoice.grandTotal,
            balanceDue: shareInvoice.balanceDue,
            currency: shareInvoice.currency,
            dateLabel: 'Due Date',
            dateValue: formatDate(shareInvoice.dueDate),
            status: shareInvoice.status,
            summary: shareInvoice.summary,
          }}
          customer={customers.find((c) => c.id === shareInvoice.customerId)}
          business={business}
          onDirectEmailSend={async (payload) => {
            const res = await approveAndAutoSendInvoice(shareInvoice, payload);
            return Boolean(res.emailDispatched);
          }}
        />
      )}
    </div>
  );
};
