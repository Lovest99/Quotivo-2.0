import express from 'express';
import {
  optionalAuth,
  requireAuth,
  requireApproverRole,
  requireApiKeyOrAuth,
  AuthRequest,
} from '../middleware/auth.ts';
import {
  ensureUser,
  getBusinessSettings,
  upsertBusinessSettings,
  getWorkspaceConfig,
  updateWorkspaceConfig,
  getCustomers,
  getCustomerById,
  upsertCustomer,
  deleteCustomer,
  getCatalogueItems,
  upsertCatalogueItem,
  bulkUpsertCatalogue,
  deleteCatalogueItem,
  getQuotes,
  getQuoteById,
  getQuoteByPublicToken,
  upsertQuote,
  deleteQuote,
  recordPublicQuoteDecision,
  getActivityLogs,
  insertActivityLog,
  logN8nEvent,
  getInvoices,
  getInvoiceById,
  getInvoiceByPublicToken,
  upsertInvoice,
  deleteInvoice,
  voidInvoice,
} from '../db/queries.ts';
import {
  analyzeTradeScopeWithGemini,
  rewriteDescriptionWithGemini,
  clarifyScopeWithGemini,
  generateSmartInvoiceWithGemini,
  draftShareMessageWithGemini,
} from '../lib/gemini.ts';

const DEFAULT_USER_ID = 'default_owner';

const getN8nCreateWebhook = () =>
  process.env.N8N_CREATE_DRAFT_WEBHOOK ||
  'https://mawaahtsham.app.n8n.cloud/webhook/quotivo/quote-request';

const getN8nApproveWebhook = () =>
  process.env.N8N_APPROVE_WEBHOOK ||
  'https://mawaahtsham.app.n8n.cloud/webhook/quotivo/quote-approve';

const getN8nApiKey = () => (process.env.N8N_API_KEY || '').trim();
const getResendApiKey = () => (process.env.RESEND_API_KEY || '').trim();
const getEmailFrom = () => process.env.EMAIL_FROM || 'Quotivo <onboarding@resend.dev>';

const getPublicBaseUrl = (req: express.Request): string => {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '');
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
  const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
};

const escapeHtml = (str: string): string =>
  String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

interface EmailDispatchResult {
  dispatched: boolean;
  provider: 'n8n' | 'resend' | 'none';
  deliveryStatus: 'delivered' | 'failed';
  error?: string;
}

/**
 * Truthful outbound email dispatcher:
 * 1. Tries n8n Approve/Dispatch webhook when N8N_API_KEY is configured.
 * 2. Falls back to direct Resend REST API when RESEND_API_KEY is configured.
 * 3. Returns deliveryStatus: 'failed' if no provider succeeds (never fakes delivery).
 */
async function dispatchOutboundEmail(params: {
  recipientEmail: string;
  subject: string;
  textMessage: string;
  publicUrl?: string;
  docType: 'quotation' | 'invoice';
  docNumber: string;
  businessName: string;
  amountLabel?: string;
  n8nPayload?: Record<string, any>;
}): Promise<EmailDispatchResult> {
  const errors: string[] = [];

  // 1. n8n Webhook Dispatch (requires N8N_API_KEY in env)
  const n8nKey = getN8nApiKey();
  if (n8nKey && params.n8nPayload) {
    try {
      const response = await fetch(getN8nApproveWebhook(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': n8nKey,
        },
        body: JSON.stringify(params.n8nPayload),
      });
      if (response.ok) {
        return {
          dispatched: true,
          provider: 'n8n',
          deliveryStatus: 'delivered',
        };
      }
      errors.push(`n8n webhook returned HTTP ${response.status}`);
    } catch (err: any) {
      errors.push(`n8n webhook error: ${err?.message || 'unreachable'}`);
    }
  }

  // 2. Direct Resend Transactional Email Fallback (ideal for Vercel production)
  const resendKey = getResendApiKey();
  if (resendKey && params.recipientEmail) {
    try {
      const htmlBody = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; color: #171717; line-height: 1.6;">
          <div style="border-bottom: 2px solid #2563eb; padding-bottom: 12px; margin-bottom: 20px;">
            <strong style="font-size: 16px; color: #0f172a;">${escapeHtml(params.businessName)}</strong>
            <span style="float: right; font-family: monospace; font-size: 13px; color: #2563eb; font-weight: 700;">${escapeHtml(params.docNumber)}</span>
          </div>
          <p style="white-space: pre-line; font-size: 14px; color: #334155;">${escapeHtml(params.textMessage)}</p>
          ${
            params.amountLabel
              ? `<div style="margin: 18px 0; padding: 14px 16px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 14px;">
                  <strong>Amount:</strong> <span style="font-family: monospace; font-weight: 700;">${escapeHtml(params.amountLabel)}</span>
                </div>`
              : ''
          }
          ${
            params.publicUrl
              ? `<div style="margin: 24px 0;">
                  <a href="${escapeHtml(params.publicUrl)}" style="display: inline-block; background: #2563eb; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; padding: 11px 22px; border-radius: 8px;">
                    View ${params.docType === 'invoice' ? 'Invoice' : 'Quotation'} Online
                  </a>
                </div>`
              : ''
          }
          <p style="font-size: 12px; color: #64748b; border-top: 1px solid #e2e8f0; padding-top: 14px; margin-top: 24px;">
            Sent via ${escapeHtml(params.businessName)}
          </p>
        </div>
      `;

      const resendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${resendKey}`,
        },
        body: JSON.stringify({
          from: getEmailFrom(),
          to: [params.recipientEmail],
          subject: params.subject,
          text: params.publicUrl
            ? `${params.textMessage}\n\nView online: ${params.publicUrl}`
            : params.textMessage,
          html: htmlBody,
        }),
      });

      if (resendRes.ok) {
        return {
          dispatched: true,
          provider: 'resend',
          deliveryStatus: 'delivered',
        };
      }
      const errText = await resendRes.text();
      errors.push(`Resend returned HTTP ${resendRes.status}: ${errText.slice(0, 120)}`);
    } catch (err: any) {
      errors.push(`Resend error: ${err?.message || 'network failure'}`);
    }
  }

  return {
    dispatched: false,
    provider: 'none',
    deliveryStatus: 'failed',
    error:
      errors.length > 0
        ? errors.join(' | ')
        : 'No email provider configured (set N8N_API_KEY or RESEND_API_KEY in environment variables).',
  };
}

export function createApp() {
  const app = express();

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    } else {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-API-Key, X-Requested-With'
    );
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true }));

  // =========================================================================
  // 0. HEALTH & AUTH IDENTITY ENDPOINTS
  // =========================================================================

  app.get('/api/n8n/health', async (_req, res) => {
    let dbConnected = false;
    try {
      await getBusinessSettings(DEFAULT_USER_ID);
      dbConnected = true;
    } catch {
      dbConnected = false;
    }

    res.json({
      status: 'connected',
      cloudSql: dbConnected ? 'connected' : 'disconnected',
      vercel: Boolean(process.env.VERCEL),
      authEnforced: process.env.REQUIRE_AUTH === 'true',
      emailProviders: {
        n8nConfigured: Boolean(getN8nApiKey()),
        resendConfigured: Boolean(getResendApiKey()),
      },
      aiConfigured: Boolean(process.env.GEMINI_API_KEY || process.env.API_KEY),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email || 'user@quotivo.io';
      const name = req.user!.name || email.split('@')[0];
      const user = await ensureUser(uid, email, name, 'owner');
      res.json({
        id: user.uid,
        name: user.name || name,
        email: user.email,
        role: user.role,
        avatarUrl: user.avatarUrl || req.user!.picture || '',
        businessId: `biz_${user.uid}`,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // =========================================================================
  // 1. PUBLIC CLIENT PORTAL ENDPOINTS (Token-Gated, No Workspace Login)
  // =========================================================================

  app.get('/api/public/quotes/:token', async (req, res) => {
    try {
      const quote = await getQuoteByPublicToken(req.params.token);
      if (!quote) {
        res.status(404).json({ error: 'Quotation link is invalid or expired.' });
        return;
      }
      const [customer, business] = await Promise.all([
        quote.customerId ? getCustomerById(quote.customerId) : Promise.resolve(null),
        getBusinessSettings(quote.createdById || DEFAULT_USER_ID),
      ]);

      // Strip internal-only fields before exposing publicly
      const sanitizedCustomer = customer
        ? {
            id: customer.id,
            type: customer.type,
            name: customer.name,
            companyName: customer.companyName,
            email: customer.email,
            phone: customer.phone,
            billingAddress: customer.billingAddress,
            siteAddress: customer.siteAddress,
            createdAt: customer.createdAt,
            updatedAt: customer.updatedAt,
          }
        : null;

      res.json({
        quote: {
          ...quote,
          changeRequests: [],
        },
        customer: sanitizedCustomer,
        business,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/public/quotes/:token/respond', async (req, res) => {
    try {
      const { decision, note, clientName } = req.body || {};
      if (decision !== 'accepted' && decision !== 'declined') {
        res.status(400).json({ error: 'Decision must be "accepted" or "declined".' });
        return;
      }

      const updated = await recordPublicQuoteDecision(
        req.params.token,
        decision,
        typeof note === 'string' ? note.slice(0, 1000) : '',
        typeof clientName === 'string' ? clientName.slice(0, 120) : undefined
      );

      if (!updated) {
        res.status(404).json({ error: 'Quotation not found for this link.' });
        return;
      }

      res.json({ success: true, quote: updated });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/public/invoices/:token', async (req, res) => {
    try {
      const invoice = await getInvoiceByPublicToken(req.params.token);
      if (!invoice) {
        res.status(404).json({ error: 'Invoice link is invalid or expired.' });
        return;
      }
      const [customer, business] = await Promise.all([
        invoice.customerId ? getCustomerById(invoice.customerId) : Promise.resolve(null),
        getBusinessSettings(invoice.createdById || DEFAULT_USER_ID),
      ]);

      const sanitizedCustomer = customer
        ? {
            id: customer.id,
            type: customer.type,
            name: customer.name,
            companyName: customer.companyName,
            email: customer.email,
            phone: customer.phone,
            billingAddress: customer.billingAddress,
            createdAt: customer.createdAt,
            updatedAt: customer.updatedAt,
          }
        : null;

      res.json({
        invoice,
        customer: sanitizedCustomer,
        business,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // =========================================================================
  // 2. WORKSPACE CLOUD SQL PERSISTENCE REST APIs
  // =========================================================================

  // Business & Full Workspace Settings
  app.get('/api/business', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid || DEFAULT_USER_ID;
      let settings = await getBusinessSettings(uid);
      if (!settings) {
        settings = await upsertBusinessSettings(uid, {});
      }
      res.json(settings);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.put('/api/business', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid || DEFAULT_USER_ID;
      const updated = await upsertBusinessSettings(uid, req.body);
      res.json(updated);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/workspace/config', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid || DEFAULT_USER_ID;
      let config = await getWorkspaceConfig(uid);
      if (!config) {
        await upsertBusinessSettings(uid, {});
        config = await getWorkspaceConfig(uid);
      }
      res.json(config);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.put('/api/workspace/config', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid || DEFAULT_USER_ID;
      const updated = await updateWorkspaceConfig(uid, req.body || {});
      res.json(updated);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Customers CRUD
  app.get('/api/customers', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const data = await getCustomers(req.user?.uid);
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/customers', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid || DEFAULT_USER_ID;
      const saved = await upsertCustomer(uid, req.body);
      res.json(saved);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.delete('/api/customers/:id', optionalAuth, requireApproverRole, async (req, res) => {
    try {
      const deleted = await deleteCustomer(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: 'Customer not found' });
        return;
      }
      res.json({ success: true, id: req.params.id });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Price Book Catalogue CRUD
  app.get('/api/catalogue', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const data = await getCatalogueItems(req.user?.uid);
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/catalogue', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid || DEFAULT_USER_ID;
      const saved = await upsertCatalogueItem(uid, req.body);
      res.json(saved);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/catalogue/bulk', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid || DEFAULT_USER_ID;
      const items = Array.isArray(req.body.items) ? req.body.items : [];
      const saved = await bulkUpsertCatalogue(uid, items);
      res.json(saved);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.delete('/api/catalogue/:id', optionalAuth, requireApproverRole, async (req, res) => {
    try {
      const deleted = await deleteCatalogueItem(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: 'Catalogue item not found' });
        return;
      }
      res.json({ success: true, id: req.params.id });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Quotations CRUD
  app.get('/api/quotes', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const data = await getQuotes(req.user?.uid);
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/quotes/:id', optionalAuth, async (req, res) => {
    try {
      const quote = await getQuoteById(req.params.id);
      if (!quote) {
        res.status(404).json({ error: 'Quote not found' });
        return;
      }
      res.json(quote);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/quotes', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid || DEFAULT_USER_ID;
      const saved = await upsertQuote(uid, req.body);
      res.json(saved);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.delete('/api/quotes/:id', optionalAuth, requireApproverRole, async (req: AuthRequest, res) => {
    try {
      const deleted = await deleteQuote(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: 'Quote not found' });
        return;
      }
      await insertActivityLog({
        id: `act_del_q_${Date.now()}`,
        quoteId: req.params.id,
        type: 'quote_archived',
        title: `Quotation Deleted`,
        description: `Removed quotation record ${req.params.id}.`,
        performedBy: req.user?.uid || 'owner',
        performedByName: req.user?.name || 'Owner',
        timestamp: new Date().toISOString(),
      }).catch(() => {});
      res.json({ success: true, id: req.params.id });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Activity Logs
  app.get('/api/activity', optionalAuth, async (_req, res) => {
    try {
      const logs = await getActivityLogs(60);
      res.json(logs);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Commercial Invoices CRUD, Approve & Auto-Email, Void, Delete & Reminders
  app.get('/api/invoices', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const data = await getInvoices(req.user?.uid);
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/invoices/:id', optionalAuth, async (req, res) => {
    try {
      const inv = await getInvoiceById(req.params.id);
      if (!inv) {
        res.status(404).json({ error: 'Invoice not found' });
        return;
      }
      res.json(inv);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/invoices', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid || DEFAULT_USER_ID;
      const saved = await upsertInvoice(uid, req.body);
      res.json(saved);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.delete('/api/invoices/:id', optionalAuth, requireApproverRole, async (req, res) => {
    try {
      const deleted = await deleteInvoice(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: 'Invoice not found' });
        return;
      }
      res.json({ success: true, id: req.params.id });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/invoices/:id/void', optionalAuth, requireApproverRole, async (req: AuthRequest, res) => {
    try {
      const performedByName = req.body?.performedByName || req.user?.name || 'Authorized Signatory';
      const updated = await voidInvoice(req.params.id, performedByName);
      if (!updated) {
        res.status(404).json({ error: 'Invoice not found' });
        return;
      }
      res.json({ success: true, invoice: updated });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post(
    '/api/invoices/:id/approve-and-send',
    optionalAuth,
    requireApproverRole,
    async (req: AuthRequest, res) => {
      try {
        const uid = req.user?.uid || DEFAULT_USER_ID;
        const invoiceId = req.params.id;
        const { recipientEmail, subject, message, approvedByName, invoice: payloadInvoice } =
          req.body || {};

        let inv = await getInvoiceById(invoiceId);
        if (!inv && payloadInvoice) {
          inv = await upsertInvoice(uid, { ...payloadInvoice, id: invoiceId });
        }
        if (!inv) {
          res.status(404).json({ error: 'Invoice not found' });
          return;
        }

        const business = await getBusinessSettings(uid);
        const now = new Date().toISOString();
        const targetEmail = recipientEmail || inv.recipientEmail || '';
        const publicUrl = inv.publicToken
          ? `${getPublicBaseUrl(req)}/p/invoice/${inv.publicToken}`
          : undefined;

        const emailSubject = subject || `Invoice ${inv.invoiceNumber}: ${inv.title}`;
        const emailBody =
          message ||
          `Please find your approved invoice ${inv.invoiceNumber} (${inv.title}).\nAmount Due: ${inv.currency} ${inv.balanceDue.toLocaleString()}\nDue Date: ${inv.dueDate}\nPayment Terms: ${inv.paymentTerms}`;

        const dispatch = targetEmail
          ? await dispatchOutboundEmail({
              recipientEmail: targetEmail,
              subject: emailSubject,
              textMessage: emailBody,
              publicUrl,
              docType: 'invoice',
              docNumber: inv.invoiceNumber,
              businessName: business?.name || 'Quotivo',
              amountLabel: `${inv.currency} ${inv.balanceDue.toLocaleString()} (Due ${inv.dueDate})`,
              n8nPayload: {
                document_type: 'invoice',
                invoice_id: inv.id,
                invoice_number: inv.invoiceNumber,
                recipient_email: targetEmail,
                subject: emailSubject,
                message: emailBody,
                public_url: publicUrl,
                currency: inv.currency,
                grand_total: inv.grandTotal,
                balance_due: inv.balanceDue,
                due_date: inv.dueDate,
                payment_terms: inv.paymentTerms,
                line_items: inv.lineItems,
                approved: true,
                approved_by: approvedByName || req.user?.name || 'Authorized Signatory',
                approved_at: now,
              },
            })
          : {
              dispatched: false,
              provider: 'none' as const,
              deliveryStatus: 'failed' as const,
              error: 'No recipient email address specified.',
            };

        const isFullyPaid = inv.amountPaid >= inv.grandTotal && inv.grandTotal > 0;
        const nextStatus = isFullyPaid
          ? 'paid'
          : dispatch.dispatched
          ? 'sent'
          : 'approved';

        const updatedInvoice = await upsertInvoice(uid, {
          ...inv,
          status: nextStatus,
          deliveryStatus: dispatch.deliveryStatus,
          approvedById: req.user?.uid || inv.approvedById,
          approvedByName: approvedByName || req.user?.name || 'Authorized Signatory',
          approvedAt: inv.approvedAt || now,
          sentAt: dispatch.dispatched ? now : inv.sentAt,
          recipientEmail: targetEmail,
          updatedAt: now,
        });

        await logN8nEvent({
          quoteId: inv.quoteId || inv.id,
          direction: 'outbound',
          eventType: 'invoice_approve_and_email',
          payload: {
            invoiceId: inv.id,
            recipientEmail: targetEmail,
            provider: dispatch.provider,
            dispatched: dispatch.dispatched,
          },
          status: dispatch.dispatched ? 'processed' : 'failed',
          errorMessage: dispatch.error || '',
        }).catch(() => {});

        await insertActivityLog({
          id: `act_inv_send_${Date.now()}`,
          quoteId: inv.quoteId || '',
          customerId: inv.customerId,
          type: dispatch.dispatched ? 'invoice_sent' : 'invoice_approved',
          title: dispatch.dispatched
            ? `Invoice ${inv.invoiceNumber} Approved & Emailed`
            : `Invoice ${inv.invoiceNumber} Approved (Email Pending Config)`,
          description: dispatch.dispatched
            ? `Approved by ${approvedByName || 'Authorized Signatory'} and dispatched via ${dispatch.provider} to ${targetEmail}.`
            : `Approved by ${approvedByName || 'Authorized Signatory'}. Email not sent: ${dispatch.error}`,
          performedBy: uid,
          performedByName: approvedByName || 'Authorized Signatory',
          timestamp: now,
        }).catch(() => {});

        res.json({
          success: true,
          invoice: updatedInvoice,
          emailDispatched: dispatch.dispatched,
          emailDispatchedViaN8n: dispatch.provider === 'n8n' && dispatch.dispatched,
          emailProvider: dispatch.provider,
          deliveryError: dispatch.error,
        });
      } catch (err: any) {
        console.error('Invoice approve-and-send error:', err);
        res.status(500).json({ error: err.message });
      }
    }
  );

  app.post('/api/invoices/:id/send-reminder', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid || DEFAULT_USER_ID;
      const inv = await getInvoiceById(req.params.id);
      if (!inv) {
        res.status(404).json({ error: 'Invoice not found' });
        return;
      }

      const customer = inv.customerId ? await getCustomerById(inv.customerId) : null;
      const business = await getBusinessSettings(uid);
      const targetEmail = req.body?.recipientEmail || inv.recipientEmail || customer?.email || '';
      const publicUrl = inv.publicToken
        ? `${getPublicBaseUrl(req)}/p/invoice/${inv.publicToken}`
        : undefined;

      if (!targetEmail) {
        res.status(400).json({ error: 'Customer email address is required to send a reminder.' });
        return;
      }

      // Draft a polite reminder with AI if custom message not provided
      let subject = req.body?.subject || `Payment Reminder: Invoice ${inv.invoiceNumber}`;
      let body = req.body?.message || '';
      if (!body) {
        const draft = await draftShareMessageWithGemini({
          channel: 'reminder',
          docType: 'invoice',
          docNumber: inv.invoiceNumber,
          title: inv.title,
          customerName: customer?.name || 'Client',
          businessName: business?.name || 'Quotivo',
          formattedTotal: `${inv.currency} ${inv.balanceDue.toLocaleString()}`,
          dateLabel: 'Due Date',
          dateValue: inv.dueDate,
          shareUrl: publicUrl,
        });
        subject = draft.subject || subject;
        body = draft.body;
      }

      const dispatch = await dispatchOutboundEmail({
        recipientEmail: targetEmail,
        subject,
        textMessage: body,
        publicUrl,
        docType: 'invoice',
        docNumber: inv.invoiceNumber,
        businessName: business?.name || 'Quotivo',
        amountLabel: `${inv.currency} ${inv.balanceDue.toLocaleString()} (Due ${inv.dueDate})`,
        n8nPayload: {
          document_type: 'invoice_reminder',
          invoice_id: inv.id,
          invoice_number: inv.invoiceNumber,
          recipient_email: targetEmail,
          subject,
          message: body,
          public_url: publicUrl,
          balance_due: inv.balanceDue,
          due_date: inv.dueDate,
        },
      });

      const now = new Date().toISOString();
      const updated = dispatch.dispatched
        ? await upsertInvoice(uid, {
            ...inv,
            reminderCount: (inv.reminderCount || 0) + 1,
            lastRemindedAt: now,
            updatedAt: now,
          })
        : inv;

      if (dispatch.dispatched) {
        await insertActivityLog({
          id: `act_inv_rem_${Date.now()}`,
          quoteId: inv.quoteId || '',
          customerId: inv.customerId,
          type: 'invoice_sent',
          title: `Payment Reminder Sent for ${inv.invoiceNumber}`,
          description: `Dispatched reminder #${(inv.reminderCount || 0) + 1} to ${targetEmail} via ${dispatch.provider}.`,
          performedBy: uid,
          performedByName: req.user?.name || 'Billing Team',
          timestamp: now,
        }).catch(() => {});
      }

      res.json({
        success: dispatch.dispatched,
        invoice: updated,
        provider: dispatch.provider,
        error: dispatch.error,
        draftedSubject: subject,
        draftedBody: body,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // =========================================================================
  // 3. GEMINI AI ENGINE APIs
  // =========================================================================

  app.post('/api/ai/generate-quote', optionalAuth, async (req, res) => {
    try {
      const { promptText, customerName, currency, catalogueItems } = req.body || {};
      const draft = await analyzeTradeScopeWithGemini(
        promptText || '',
        Array.isArray(catalogueItems) ? catalogueItems : [],
        customerName || 'Valued Client',
        currency || 'USD'
      );
      res.json(draft);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/ai/interpret-request', optionalAuth, async (req, res) => {
    try {
      const { rawText } = req.body || {};
      const result = await clarifyScopeWithGemini(rawText || '');
      res.json({
        scopeSummary: result.clarifiedScope,
        missingInfo: result.suggestions,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/ai/generate-invoice', optionalAuth, async (req, res) => {
    try {
      const { promptText, customerName, currency, defaultTaxRate, catalogueItems, sourceQuote } =
        req.body || {};
      const draft = await generateSmartInvoiceWithGemini({
        promptText: promptText || '',
        customerName,
        currency: currency || 'USD',
        defaultTaxRate: defaultTaxRate ?? 8.25,
        catalogueItems: Array.isArray(catalogueItems) ? catalogueItems : [],
        sourceQuote,
      });
      res.json(draft);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/ai/draft-share-message', optionalAuth, async (req, res) => {
    try {
      const {
        channel,
        docType,
        docNumber,
        title,
        customerName,
        businessName,
        formattedTotal,
        dateLabel,
        dateValue,
        shareUrl,
      } = req.body || {};
      const drafted = await draftShareMessageWithGemini({
        channel: channel || 'whatsapp',
        docType: docType || 'quotation',
        docNumber: docNumber || '',
        title: title || '',
        customerName: customerName || 'Client',
        businessName: businessName || 'Quotivo',
        formattedTotal: formattedTotal || '',
        dateLabel: dateLabel || 'Valid Until',
        dateValue: dateValue || '',
        shareUrl,
      });
      res.json(drafted);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/ai/analyze-scope', optionalAuth, async (req, res) => {
    try {
      const { requestText, catalogueItems, customerName, currency } = req.body || {};
      const draft = await analyzeTradeScopeWithGemini(
        requestText || '',
        Array.isArray(catalogueItems) ? catalogueItems : [],
        customerName || 'Valued Client',
        currency || 'USD'
      );
      res.json({
        title: draft.title,
        scopeSummary: draft.scopeSummary,
        lineItems: draft.lineItems || [],
        exclusions: draft.exclusions,
        assumptions: draft.assumptions || [],
        suggestedPaymentTerms: draft.suggestedPaymentTerms,
        missingFields: [],
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/ai/rewrite-description', optionalAuth, async (req, res) => {
    try {
      const { description, instruction } = req.body || {};
      const rewritten = await rewriteDescriptionWithGemini(
        description || '',
        instruction || 'Refine commercial line item description'
      );
      res.json({ description: rewritten || description });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/ai/clarify-scope', optionalAuth, async (req, res) => {
    try {
      const { scope } = req.body || {};
      const result = await clarifyScopeWithGemini(scope || '');
      res.json({
        clarifiedScope: result.clarifiedScope || scope,
        suggestions: result.suggestions || [],
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // =========================================================================
  // 4. N8N AUTOMATION & BIDIRECTIONAL WEBHOOK PROXY
  // =========================================================================

  app.post('/api/n8n/create-draft', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const n8nKey = getN8nApiKey();
      if (!n8nKey) {
        res.status(503).json({
          error: 'n8n webhook key is not configured on the server.',
          fallback: true,
        });
        return;
      }

      const response = await fetch(getN8nCreateWebhook(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': n8nKey,
        },
        body: JSON.stringify(req.body),
      });

      const responseText = await response.text();
      let data: any;
      try {
        data = JSON.parse(responseText);
      } catch {
        data = { raw: responseText };
      }

      await logN8nEvent({
        quoteId: data?.quote_id ? String(data.quote_id) : '',
        direction: 'outbound',
        eventType: 'quote_request',
        payload: { request: req.body, response: data },
        status: response.ok ? 'processed' : 'failed',
        errorMessage: response.ok ? '' : `HTTP ${response.status}`,
      }).catch(() => {});

      if (!response.ok) {
        res.status(response.status).json({
          error: 'n8n Create Draft webhook error',
          status: response.status,
          details: data,
        });
        return;
      }

      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: 'Failed to communicate with n8n Create Draft webhook' });
    }
  });

  app.post(
    '/api/n8n/approve-and-send',
    optionalAuth,
    requireApproverRole,
    async (req: AuthRequest, res) => {
      try {
        const uid = req.user?.uid || DEFAULT_USER_ID;
        const {
          quote_id,
          local_quote_id,
          recipient_email,
          subject,
          message,
          quote_number,
          grand_total,
          currency,
        } = req.body || {};

        const localQuote = local_quote_id ? await getQuoteById(local_quote_id) : null;
        const business = await getBusinessSettings(uid);
        const publicUrl = localQuote?.publicToken
          ? `${getPublicBaseUrl(req)}/p/quote/${localQuote.publicToken}`
          : undefined;

        const targetEmail = recipient_email || '';
        const dispatch = await dispatchOutboundEmail({
          recipientEmail: targetEmail,
          subject: subject || `Approved Quotation ${quote_number || localQuote?.quoteNumber || ''}`,
          textMessage:
            message ||
            `Your quotation ${quote_number || localQuote?.quoteNumber || ''} has been approved and is ready for review.`,
          publicUrl,
          docType: 'quotation',
          docNumber: quote_number || localQuote?.quoteNumber || 'QUOTATION',
          businessName: business?.name || 'Quotivo',
          amountLabel:
            grand_total && currency
              ? `${currency} ${Number(grand_total).toLocaleString()}`
              : localQuote
              ? `${localQuote.currency} ${localQuote.grandTotal.toLocaleString()}`
              : undefined,
          n8nPayload: {
            ...req.body,
            public_url: publicUrl,
          },
        });

        await logN8nEvent({
          quoteId: local_quote_id || String(quote_id || ''),
          direction: 'outbound',
          eventType: 'quote_approval',
          payload: {
            recipientEmail: targetEmail,
            provider: dispatch.provider,
            dispatched: dispatch.dispatched,
          },
          status: dispatch.dispatched ? 'processed' : 'failed',
          errorMessage: dispatch.error || '',
        }).catch(() => {});

        if (local_quote_id && dispatch.dispatched) {
          await insertActivityLog({
            id: `act_send_${Date.now()}`,
            quoteId: local_quote_id,
            type: 'delivered',
            title: `Quotation Emailed via ${dispatch.provider === 'resend' ? 'Resend' : 'n8n'}`,
            description: `Dispatched approved quotation to ${targetEmail}.`,
            performedBy: uid,
            performedByName: req.user?.name || 'Approver',
            timestamp: new Date().toISOString(),
          }).catch(() => {});
        }

        if (!dispatch.dispatched) {
          res.status(502).json({
            status: 'failed',
            error: dispatch.error || 'Email delivery failed.',
            provider: dispatch.provider,
          });
          return;
        }

        res.json({
          status: 'sent',
          deliveryStatus: 'delivered',
          provider: dispatch.provider,
          publicUrl,
        });
      } catch (err: any) {
        res.status(500).json({ error: 'Failed to dispatch approval email' });
      }
    }
  );

  // Inbound n8n Webhook Callbacks (strictly protected by X-API-Key or Bearer token)
  app.post('/api/webhooks/n8n/inbound', requireApiKeyOrAuth, async (req, res) => {
    try {
      const { eventType, quoteId, n8nQuoteId, status, deliveryStatus, customerEmail, payload } =
        req.body;

      await logN8nEvent({
        quoteId: quoteId || String(n8nQuoteId || ''),
        direction: 'inbound',
        eventType: eventType || 'status_sync',
        payload: req.body,
        status: 'processed',
      });

      if (quoteId) {
        const existingQuote = await getQuoteById(quoteId);
        if (existingQuote) {
          await upsertQuote(DEFAULT_USER_ID, {
            ...existingQuote,
            status: status || existingQuote.status,
            deliveryStatus: deliveryStatus || existingQuote.deliveryStatus,
            n8nQuoteId: n8nQuoteId ? String(n8nQuoteId) : existingQuote.n8nQuoteId,
          });
          await insertActivityLog({
            id: `act_n8n_in_${Date.now()}`,
            quoteId,
            customerId: existingQuote.customerId,
            type: 'quote_edited',
            title: `n8n Automation Sync: ${eventType || 'Status Updated'}`,
            description: `Status updated to ${status || existingQuote.status}. ${
              customerEmail ? `Recipient: ${customerEmail}` : ''
            }`,
            performedBy: 'n8n_bot',
            performedByName: 'n8n Cloud Engine',
            timestamp: new Date().toISOString(),
            metadata: payload || {},
          });
        }
      }

      res.json({ success: true, received: true, timestamp: new Date().toISOString() });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  return app;
}

const app = createApp();
export default app;
