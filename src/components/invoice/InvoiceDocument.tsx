import React, { forwardRef } from 'react';
import { Invoice, Customer, BusinessSettings } from '../../types';
import { CurrencyAmount } from '../ui/CurrencyAmount';
import { formatDate } from '../../utils/formatters';

interface InvoiceDocumentProps {
  invoice: Invoice;
  customer?: Customer;
  business: BusinessSettings;
  showWatermark?: boolean;
}

export const InvoiceDocument = forwardRef<HTMLDivElement, InvoiceDocumentProps>(
  ({ invoice, customer, business, showWatermark = false }, ref) => {
    const isPaid = invoice.status === 'paid' || invoice.balanceDue <= 0;
    const isDraft = invoice.status === 'draft' || invoice.status === 'awaiting_approval';

    return (
      <div
        ref={ref}
        className="quote-document-container relative bg-white text-neutral-900 border border-neutral-200 rounded-xl shadow-xs p-6 sm:p-10 max-w-4xl mx-auto text-xs leading-relaxed overflow-hidden"
      >
        {/* Subtle Status Stamp */}
        {isPaid && (
          <div className="pointer-events-none select-none absolute top-8 right-8 border-2 border-emerald-600/35 text-emerald-700/45 font-mono font-bold tracking-[0.2em] text-lg px-3 py-1 rounded uppercase -rotate-12">
            PAID IN FULL
          </div>
        )}
        {!isPaid && (showWatermark || isDraft) && (
          <div className="pointer-events-none select-none absolute top-10 right-10 border-2 border-amber-500/30 text-amber-600/35 font-mono font-bold tracking-[0.18em] text-sm px-3 py-1 rounded uppercase -rotate-12">
            {invoice.status === 'awaiting_approval' ? 'AWAITING APPROVAL' : 'DRAFT INVOICE'}
          </div>
        )}

        {/* Header Row */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-6 pb-6 border-b border-neutral-200">
          <div className="space-y-1.5">
            <h2 className="text-xl font-bold tracking-tight text-neutral-900">
              {business.name || 'Quotivo Commercial'}
            </h2>
            {business.legalName && business.legalName !== business.name && (
              <p className="text-[11px] text-neutral-500">{business.legalName}</p>
            )}
            <div className="text-[11px] text-neutral-600 space-y-0.5 pt-1">
              {business.address?.street && <p>{business.address.street}</p>}
              {(business.address?.city || business.address?.state) && (
                <p>
                  {[business.address?.city, business.address?.state, business.address?.postalCode]
                    .filter(Boolean)
                    .join(', ')}
                </p>
              )}
              <p>
                {[business.email, business.phone].filter(Boolean).join(' · ')}
              </p>
              {business.taxRegistrationNumber && (
                <p className="font-mono text-[10px] text-neutral-500">
                  Tax ID: {business.taxRegistrationNumber}
                </p>
              )}
            </div>
          </div>

          <div className="sm:text-right space-y-1.5 shrink-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-blue-600">
              Commercial Tax Invoice
            </p>
            <p className="font-mono text-2xl font-bold text-neutral-900 tracking-tight">
              {invoice.invoiceNumber}
            </p>
            <div className="text-[11px] text-neutral-600 space-y-0.5 pt-1 font-mono tabular-nums">
              <p>
                <span className="text-neutral-400">Issued:</span> {formatDate(invoice.issueDate)}
              </p>
              <p>
                <span className="text-neutral-400">Due Date:</span>{' '}
                <strong className="text-neutral-900">{formatDate(invoice.dueDate)}</strong>
              </p>
              {invoice.quoteNumber && (
                <p>
                  <span className="text-neutral-400">Ref Quote:</span> {invoice.quoteNumber}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Bill To & Project Summary */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 py-6 border-b border-neutral-100">
          <div className="space-y-1">
            <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">
              Bill To
            </p>
            <p className="text-sm font-bold text-neutral-900">
              {customer?.companyName || customer?.name || 'Client Account'}
            </p>
            {customer?.companyName && customer?.name && (
              <p className="text-neutral-700 font-medium">Attn: {customer.name}</p>
            )}
            {customer?.billingAddress?.street && (
              <p className="text-neutral-600">{customer.billingAddress.street}</p>
            )}
            {(customer?.billingAddress?.city || customer?.billingAddress?.state) && (
              <p className="text-neutral-600">
                {[
                  customer?.billingAddress?.city,
                  customer?.billingAddress?.state,
                  customer?.billingAddress?.postalCode,
                ]
                  .filter(Boolean)
                  .join(', ')}
              </p>
            )}
            {(invoice.recipientEmail || customer?.email) && (
              <p className="font-mono text-[11px] text-neutral-600">
                {invoice.recipientEmail || customer?.email}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">
              Project / Billing Scope
            </p>
            <p className="text-sm font-semibold text-neutral-900">{invoice.title}</p>
            {invoice.summary && (
              <p className="text-[11px] text-neutral-600 leading-relaxed">{invoice.summary}</p>
            )}
            <p className="text-[11px] text-neutral-500">
              Billing Type: <span className="capitalize font-medium text-neutral-800">{invoice.billingType}</span>
            </p>
          </div>
        </div>

        {/* Line Items Table */}
        <div className="py-6">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b-2 border-neutral-900 text-[10px] font-bold uppercase tracking-wider text-neutral-500">
                <th className="py-2.5 pr-3">Description</th>
                <th className="py-2.5 px-2 text-right">Qty</th>
                <th className="py-2.5 px-2 text-right">Unit Rate</th>
                <th className="py-2.5 pl-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {invoice.lineItems.map((item) => (
                <tr key={item.id}>
                  <td className="py-3 pr-3 align-top">
                    <p className="font-semibold text-neutral-900">{item.name}</p>
                    {item.description && (
                      <p className="text-[11px] text-neutral-500 mt-0.5 leading-snug">
                        {item.description}
                      </p>
                    )}
                  </td>
                  <td className="py-3 px-2 text-right font-mono tabular-nums text-neutral-700 align-top whitespace-nowrap">
                    {item.quantity} {item.unit}
                  </td>
                  <td className="py-3 px-2 text-right font-mono tabular-nums text-neutral-700 align-top whitespace-nowrap">
                    <CurrencyAmount amount={item.unitPrice} currency={invoice.currency} />
                  </td>
                  <td className="py-3 pl-2 text-right font-mono tabular-nums font-semibold text-neutral-900 align-top whitespace-nowrap">
                    <CurrencyAmount
                      amount={item.amount ?? item.quantity * item.unitPrice}
                      currency={invoice.currency}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Totals Block */}
        <div className="flex flex-col sm:flex-row justify-between gap-6 pt-4 border-t border-neutral-200">
          {/* Remittance & Terms */}
          <div className="sm:max-w-sm space-y-3 text-[11px]">
            {invoice.paymentTerms && (
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 mb-0.5">
                  Payment Terms
                </p>
                <p className="text-neutral-700">{invoice.paymentTerms}</p>
              </div>
            )}
            {invoice.bankDetails && (
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 mb-0.5">
                  Remittance / Bank Instructions
                </p>
                <p className="font-mono text-[10.5px] text-neutral-700 bg-neutral-50 p-2.5 rounded border border-neutral-200">
                  {invoice.bankDetails}
                </p>
              </div>
            )}
            {invoice.notes && (
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 mb-0.5">
                  Notes
                </p>
                <p className="text-neutral-600">{invoice.notes}</p>
              </div>
            )}
          </div>

          {/* Financial Ledger */}
          <div className="sm:w-72 space-y-2 font-mono tabular-nums text-xs">
            <div className="flex justify-between text-neutral-600">
              <span className="font-sans">Subtotal</span>
              <CurrencyAmount amount={invoice.subtotal} currency={invoice.currency} />
            </div>
            {(invoice.discountTotal || 0) > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span className="font-sans">Discount</span>
                <span>
                  -<CurrencyAmount amount={invoice.discountTotal || 0} currency={invoice.currency} />
                </span>
              </div>
            )}
            <div className="flex justify-between text-neutral-600">
              <span className="font-sans">Tax ({invoice.taxRate}%)</span>
              <CurrencyAmount amount={invoice.taxTotal} currency={invoice.currency} />
            </div>
            <div className="flex justify-between pt-2 border-t border-neutral-200 font-bold text-sm text-neutral-900">
              <span className="font-sans">Invoice Total</span>
              <CurrencyAmount amount={invoice.grandTotal} currency={invoice.currency} />
            </div>
            {invoice.amountPaid > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span className="font-sans">Amount Paid</span>
                <span>
                  -<CurrencyAmount amount={invoice.amountPaid} currency={invoice.currency} />
                </span>
              </div>
            )}
            <div className="flex justify-between pt-2 border-t-2 border-neutral-900 font-bold text-base text-neutral-900">
              <span className="font-sans">Balance Due</span>
              <CurrencyAmount amount={invoice.balanceDue} currency={invoice.currency} />
            </div>
          </div>
        </div>

        {/* Sign-off Footer */}
        <div className="mt-8 pt-4 border-t border-neutral-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[10px] text-neutral-400">
          <span>
            {invoice.approvedByName
              ? `Approved by ${invoice.approvedByName} · ${invoice.approvedAt ? formatDate(invoice.approvedAt) : ''}`
              : `Prepared by ${invoice.createdByName}`}
          </span>
          <span className="font-mono">{business.name} · Official Commercial Invoice</span>
        </div>
      </div>
    );
  }
);

InvoiceDocument.displayName = 'InvoiceDocument';
