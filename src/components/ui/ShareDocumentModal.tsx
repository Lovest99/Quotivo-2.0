import React, { useState, useEffect } from 'react';
import { Customer, BusinessSettings } from '../../types';
import { ApiService } from '../../services/api';
import { StorageService } from '../../services/storage';
import { useApp } from '../../context/AppContext';
import { formatCurrency } from '../../utils/formatters';
import {
  X,
  Share2,
  Mail,
  MessageCircle,
  Linkedin,
  Copy,
  Check,
  Send,
  PenLine,
  Loader2,
  ExternalLink,
  CheckCircle2,
  Phone,
} from 'lucide-react';

export interface ShareableDocument {
  id: string;
  publicToken?: string;
  type: 'quotation' | 'invoice';
  number: string;
  title: string;
  grandTotal: number;
  balanceDue?: number;
  currency: string;
  dateLabel: string;
  dateValue: string;
  status: string;
  summary?: string;
}

interface ShareDocumentModalProps {
  isOpen: boolean;
  onClose: () => void;
  document: ShareableDocument;
  customer?: Customer;
  business: BusinessSettings;
  onDirectEmailSend?: (payload: {
    recipientEmail: string;
    subject: string;
    message: string;
  }) => Promise<boolean>;
}

type ShareChannel = 'whatsapp' | 'linkedin' | 'email';

export const ShareDocumentModal: React.FC<ShareDocumentModalProps> = ({
  isOpen,
  onClose,
  document: doc,
  customer,
  business,
  onDirectEmailSend,
}) => {
  const { currentUser, showToast, refreshActivities } = useApp();
  const [activeChannel, setActiveChannel] = useState<ShareChannel>('whatsapp');
  const [recipientEmail, setRecipientEmail] = useState(customer?.email || '');
  const [whatsappPhone, setWhatsappPhone] = useState(
    (customer?.phone || '').replace(/[^0-9]/g, '')
  );
  const [subject, setSubject] = useState(
    `${doc.type === 'invoice' ? 'Invoice' : 'Quotation'} ${doc.number}: ${doc.title}`
  );
  const [messageBody, setMessageBody] = useState('');
  const [isDraftingAi, setIsDraftingAi] = useState(false);
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [emailDispatched, setEmailDispatched] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://quotivo.app';
  const shareUrl = doc.publicToken
    ? `${origin}/p/${doc.type === 'invoice' ? 'invoice' : 'quote'}/${doc.publicToken}`
    : `${origin}/app/${doc.type === 'invoice' ? 'invoices' : 'quotes'}/${doc.id}`;

  const amountFormatted = formatCurrency(
    doc.type === 'invoice' && doc.balanceDue !== undefined && doc.balanceDue > 0
      ? doc.balanceDue
      : doc.grandTotal,
    doc.currency
  );

  const buildDefaultMessage = (channel: ShareChannel) => {
    const label = doc.type === 'invoice' ? 'Invoice' : 'Quotation';
    const clientName = customer?.name || 'Client';

    if (channel === 'whatsapp') {
      return `Hi ${clientName}, this is ${business.name}. Here is ${label} *${doc.number}* for "${doc.title}".\n\nTotal: *${amountFormatted}*\n${doc.dateLabel}: ${doc.dateValue}\nReference link: ${shareUrl}\n\nPlease reply here if you have any questions.`;
    }
    if (channel === 'linkedin') {
      return `Hi ${clientName}, sharing ${label} ${doc.number} (${doc.title}) from ${business.name} for your review. Value: ${amountFormatted} (${doc.dateLabel}: ${doc.dateValue}). View details: ${shareUrl}`;
    }
    return `Dear ${clientName},\n\nPlease find ${label} ${doc.number} for "${doc.title}" prepared by ${business.name}.\n\nAmount: ${amountFormatted}\n${doc.dateLabel}: ${doc.dateValue}\n\nPlease let us know if you need any revisions or have questions regarding the scope or commercial terms.\n\nBest regards,\n${currentUser.name}\n${business.name}`;
  };

  useEffect(() => {
    if (isOpen) {
      setRecipientEmail(customer?.email || '');
      setWhatsappPhone((customer?.phone || '').replace(/[^0-9]/g, ''));
      setSubject(`${doc.type === 'invoice' ? 'Invoice' : 'Quotation'} ${doc.number}: ${doc.title}`);
      setMessageBody(buildDefaultMessage(activeChannel));
      setEmailDispatched(false);
    }
  }, [isOpen, doc.id, activeChannel]);

  if (!isOpen) return null;

  const handleDraftWithAi = async () => {
    setIsDraftingAi(true);
    try {
      const draft = await ApiService.draftShareMessage({
        channel: activeChannel,
        docType: doc.type,
        docNumber: doc.number,
        title: doc.title,
        customerName: customer?.name || 'Client',
        businessName: business.name,
        formattedTotal: amountFormatted,
        dateLabel: doc.dateLabel,
        dateValue: doc.dateValue,
        shareUrl,
      });
      if (draft?.subject && activeChannel === 'email') {
        setSubject(draft.subject);
      }
      if (draft?.body) {
        const msgWithLink =
          activeChannel !== 'email' && !draft.body.includes('http')
            ? `${draft.body}\n\n${shareUrl}`
            : draft.body;
        setMessageBody(msgWithLink);
        showToast('Drafted message tailored for ' + activeChannel, 'success');
      }
    } catch {
      showToast('Using standard executive message template', 'info');
    } finally {
      setIsDraftingAi(false);
    }
  };

  const recordShareActivity = (channelLabel: string) => {
    StorageService.addActivity({
      quoteId: doc.type === 'quotation' ? doc.id : '',
      customerId: customer?.id,
      type: 'document_shared',
      title: `${doc.type === 'invoice' ? 'Invoice' : 'Quotation'} ${doc.number} Shared via ${channelLabel}`,
      description: `Shared ${doc.title} (${amountFormatted}) with ${customer?.name || 'recipient'} via ${channelLabel}.`,
      performedBy: currentUser.id,
      performedByName: currentUser.name,
      timestamp: new Date().toISOString(),
    });
    refreshActivities();
  };

  const handleCopy = async (text: string, key: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      showToast(`${label} copied to clipboard`, 'success');
      setTimeout(() => setCopiedKey(null), 2200);
    } catch {
      showToast('Unable to copy automatically — please copy manually', 'warning');
    }
  };

  const handleSendDirectEmail = async () => {
    if (!recipientEmail.trim()) {
      showToast('Please enter a recipient email address', 'error');
      return;
    }
    if (!onDirectEmailSend) return;
    setIsSendingEmail(true);
    try {
      const ok = await onDirectEmailSend({
        recipientEmail: recipientEmail.trim(),
        subject,
        message: messageBody,
      });
      if (ok) {
        setEmailDispatched(true);
        recordShareActivity('Email');
        showToast(`Email dispatched to ${recipientEmail}`, 'success');
      }
    } finally {
      setIsSendingEmail(false);
    }
  };

  const cleanPhone = whatsappPhone.replace(/[^0-9]/g, '');
  const whatsappHref = cleanPhone
    ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(messageBody)}`
    : `https://wa.me/?text=${encodeURIComponent(messageBody)}`;

  const linkedInShareHref = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(
    shareUrl
  )}`;

  const mailtoHref = `mailto:${encodeURIComponent(recipientEmail)}?subject=${encodeURIComponent(
    subject
  )}&body=${encodeURIComponent(messageBody)}`;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150">
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl shadow-xl max-w-lg w-full overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-100 dark:border-neutral-800">
          <div className="flex items-center gap-2 min-w-0">
            <Share2 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100 truncate">
                Share {doc.type === 'invoice' ? 'Invoice' : 'Quotation'} {doc.number}
              </h3>
              <p className="text-[11px] text-neutral-500 truncate">
                {customer?.companyName || customer?.name || 'Client'} · {amountFormatted}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors shrink-0"
            aria-label="Close share dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Channel Segmented Tabs */}
        <div className="px-5 pt-4">
          <div className="grid grid-cols-3 gap-1.5 p-1 bg-neutral-100 dark:bg-neutral-800/80 rounded-lg text-xs">
            <button
              type="button"
              onClick={() => setActiveChannel('whatsapp')}
              className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-md font-semibold transition-all cursor-pointer whitespace-nowrap ${
                activeChannel === 'whatsapp'
                  ? 'bg-white dark:bg-neutral-900 text-emerald-700 dark:text-emerald-400 shadow-2xs'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100'
              }`}
            >
              <MessageCircle className="w-3.5 h-3.5 shrink-0" />
              <span>WhatsApp</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveChannel('linkedin')}
              className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-md font-semibold transition-all cursor-pointer whitespace-nowrap ${
                activeChannel === 'linkedin'
                  ? 'bg-white dark:bg-neutral-900 text-blue-700 dark:text-blue-400 shadow-2xs'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100'
              }`}
            >
              <Linkedin className="w-3.5 h-3.5 shrink-0" />
              <span>LinkedIn</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveChannel('email')}
              className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-md font-semibold transition-all cursor-pointer whitespace-nowrap ${
                activeChannel === 'email'
                  ? 'bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 shadow-2xs'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100'
              }`}
            >
              <Mail className="w-3.5 h-3.5 shrink-0" />
              <span>Email</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 text-xs">
          {activeChannel === 'whatsapp' && (
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-400 flex items-center gap-1.5">
                <Phone className="w-3 h-3" />
                <span>Recipient WhatsApp Number (international format, optional)</span>
              </label>
              <input
                type="text"
                value={whatsappPhone}
                onChange={(e) => setWhatsappPhone(e.target.value)}
                placeholder="e.g. 15125550192 (leave blank to pick contact in WhatsApp)"
                className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg font-mono text-xs text-neutral-900 dark:text-neutral-100 focus:outline-hidden focus:border-blue-600"
              />
            </div>
          )}

          {activeChannel === 'email' && (
            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-400 block">
                  Recipient Email
                </label>
                <input
                  type="email"
                  value={recipientEmail}
                  onChange={(e) => setRecipientEmail(e.target.value)}
                  placeholder="client@company.com"
                  className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-neutral-100 focus:outline-hidden focus:border-blue-600"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-400 block">
                  Email Subject
                </label>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-neutral-100 focus:outline-hidden focus:border-blue-600"
                />
              </div>
            </div>
          )}

          {/* Message Editor with Smart Draft Assist */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-400">
                Message Copy
              </label>
              <button
                type="button"
                disabled={isDraftingAi}
                onClick={handleDraftWithAi}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50 cursor-pointer"
              >
                {isDraftingAi ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <PenLine className="w-3 h-3" />
                )}
                <span>{isDraftingAi ? 'Drafting...' : 'Smart Rewrite'}</span>
              </button>
            </div>
            <textarea
              value={messageBody}
              onChange={(e) => setMessageBody(e.target.value)}
              rows={5}
              className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg text-xs leading-relaxed text-neutral-900 dark:text-neutral-100 focus:outline-hidden focus:border-blue-600"
            />
          </div>

          {emailDispatched && activeChannel === 'email' && (
            <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-lg flex items-center gap-2 text-emerald-800 dark:text-emerald-200 text-[11px]">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Dispatched to {recipientEmail} and recorded in Cloud SQL audit trail.</span>
            </div>
          )}

          {/* Direct Link Copy Bar */}
          <div className="flex items-center gap-2 p-2 bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-200 dark:border-neutral-700 rounded-lg">
            <span className="font-mono text-[11px] text-neutral-500 truncate flex-1 pl-1">
              {shareUrl}
            </span>
            <button
              type="button"
              onClick={() => handleCopy(shareUrl, 'link', 'Document link')}
              className="inline-flex items-center gap-1 px-2.5 py-1 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 shrink-0 cursor-pointer"
            >
              {copiedKey === 'link' ? (
                <>
                  <Check className="w-3 h-3 text-emerald-600" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  <span>Copy Link</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 bg-neutral-50 dark:bg-neutral-900/60 border-t border-neutral-100 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => handleCopy(messageBody, 'msg', 'Message text')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-neutral-700 dark:text-neutral-300 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-700 transition-colors cursor-pointer"
          >
            {copiedKey === 'msg' ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>{copiedKey === 'msg' ? 'Message Copied' : 'Copy Message'}</span>
          </button>

          <div className="flex items-center gap-2">
            {activeChannel === 'whatsapp' && (
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => recordShareActivity('WhatsApp')}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold shadow-2xs transition-colors whitespace-nowrap"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>Open in WhatsApp</span>
                <ExternalLink className="w-3 h-3 opacity-80" />
              </a>
            )}

            {activeChannel === 'linkedin' && (
              <a
                href={linkedInShareHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  handleCopy(messageBody, 'li', 'LinkedIn note');
                  recordShareActivity('LinkedIn');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-xs font-semibold shadow-2xs transition-colors whitespace-nowrap"
              >
                <Linkedin className="w-3.5 h-3.5" />
                <span>Share on LinkedIn</span>
                <ExternalLink className="w-3 h-3 opacity-80" />
              </a>
            )}

            {activeChannel === 'email' && (
              <>
                <a
                  href={mailtoHref}
                  onClick={() => recordShareActivity('Mail Client')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 rounded-lg text-xs font-medium transition-colors whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Mail App</span>
                </a>
                {onDirectEmailSend && (
                  <button
                    type="button"
                    disabled={isSendingEmail || !recipientEmail.trim()}
                    onClick={handleSendDirectEmail}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg text-xs font-semibold shadow-2xs transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {isSendingEmail ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    <span>{isSendingEmail ? 'Sending...' : 'Send Email Now'}</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
