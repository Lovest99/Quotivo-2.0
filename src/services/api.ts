import {
  Quote,
  Customer,
  CatalogueItem,
  BusinessSettings,
  QuoteDefaults,
  ActivityEvent,
  Invoice,
  TeamMember,
  TemplateConfig,
  AppNotification,
  UserProfile,
} from '../types';
import { auth } from '../lib/firebase';

export async function getAuthHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...(extra || {}) };
  try {
    const user = auth.currentUser;
    if (user) {
      const token = await user.getIdToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    }
  } catch {
    // Proceed without token if Firebase Auth is not signed in
  }
  return headers;
}

export const ApiService = {
  /**
   * Health & Backend Status Check
   */
  async getHealth() {
    try {
      const res = await fetch('/api/n8n/health');
      if (!res.ok) throw new Error(`Health check returned ${res.status}`);
      return await res.json();
    } catch (err) {
      console.warn('Backend API health check failed:', err);
      return null;
    }
  },

  /**
   * Fetch authenticated user profile from backend
   */
  async getMe(): Promise<UserProfile | null> {
    try {
      const headers = await getAuthHeaders();
      if (!headers.Authorization) return null;
      const res = await fetch('/api/auth/me', { headers });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  },

  /**
   * Full Workspace Configuration (business, defaults, team, templates, notifications, plan)
   */
  async getWorkspaceConfig(): Promise<{
    business: BusinessSettings;
    quoteDefaults: QuoteDefaults;
    team: TeamMember[];
    templates: TemplateConfig[];
    notifications: AppNotification[];
    subscriptionPlan: 'basic' | 'pro' | 'enterprise';
    billingInterval: 'monthly' | 'annual';
  } | null> {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/workspace/config', { headers });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  },

  async updateWorkspaceConfig(patch: Record<string, any>): Promise<boolean> {
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/workspace/config', {
        method: 'PUT',
        headers,
        body: JSON.stringify(patch),
      });
      return res.ok;
    } catch {
      return false;
    }
  },

  /**
   * Fetch quotes from Cloud SQL
   */
  async getQuotes(): Promise<Quote[] | null> {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/quotes', { headers });
      if (!res.ok) throw new Error(`Failed to fetch quotes: ${res.status}`);
      return await res.json();
    } catch (err) {
      console.warn('Cloud SQL quotes fetch failed, using local cache:', err);
      return null;
    }
  },

  /**
   * Save a quote into Cloud SQL
   */
  async saveQuote(quote: Quote): Promise<Quote | null> {
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/quotes', {
        method: 'POST',
        headers,
        body: JSON.stringify(quote),
      });
      if (!res.ok) throw new Error(`Failed to save quote: ${res.status}`);
      return await res.json();
    } catch (err) {
      console.warn('Cloud SQL quote save failed:', err);
      return null;
    }
  },

  async deleteQuote(quoteId: string): Promise<boolean> {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/quotes/${encodeURIComponent(quoteId)}`, {
        method: 'DELETE',
        headers,
      });
      return res.ok;
    } catch {
      return false;
    }
  },

  /**
   * Fetch customers from Cloud SQL
   */
  async getCustomers(): Promise<Customer[] | null> {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/customers', { headers });
      if (!res.ok) throw new Error(`Failed to fetch customers: ${res.status}`);
      return await res.json();
    } catch (err) {
      console.warn('Cloud SQL customers fetch failed, using local cache:', err);
      return null;
    }
  },

  /**
   * Save a customer into Cloud SQL
   */
  async saveCustomer(customer: Customer): Promise<Customer | null> {
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/customers', {
        method: 'POST',
        headers,
        body: JSON.stringify(customer),
      });
      if (!res.ok) throw new Error(`Failed to save customer: ${res.status}`);
      return await res.json();
    } catch (err) {
      console.warn('Cloud SQL customer save failed:', err);
      return null;
    }
  },

  async deleteCustomer(customerId: string): Promise<boolean> {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/customers/${encodeURIComponent(customerId)}`, {
        method: 'DELETE',
        headers,
      });
      return res.ok;
    } catch {
      return false;
    }
  },

  /**
   * Fetch catalogue from Cloud SQL
   */
  async getCatalogue(): Promise<CatalogueItem[] | null> {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/catalogue', { headers });
      if (!res.ok) throw new Error(`Failed to fetch catalogue: ${res.status}`);
      return await res.json();
    } catch (err) {
      console.warn('Cloud SQL catalogue fetch failed, using local cache:', err);
      return null;
    }
  },

  /**
   * Save a single catalogue item to Cloud SQL
   */
  async saveCatalogueItem(item: CatalogueItem): Promise<CatalogueItem | null> {
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/catalogue', {
        method: 'POST',
        headers,
        body: JSON.stringify(item),
      });
      if (!res.ok) throw new Error(`Failed to save catalogue item: ${res.status}`);
      return await res.json();
    } catch (err) {
      console.warn('Cloud SQL catalogue item save failed:', err);
      return null;
    }
  },

  /**
   * Save catalogue batch to Cloud SQL
   */
  async saveCatalogue(items: CatalogueItem[]): Promise<boolean> {
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/catalogue/bulk', {
        method: 'POST',
        headers,
        body: JSON.stringify({ items }),
      });
      return res.ok;
    } catch (err) {
      console.warn('Cloud SQL catalogue bulk save failed:', err);
      return false;
    }
  },

  async deleteCatalogueItem(itemId: string): Promise<boolean> {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/catalogue/${encodeURIComponent(itemId)}`, {
        method: 'DELETE',
        headers,
      });
      return res.ok;
    } catch {
      return false;
    }
  },

  /**
   * Fetch business profile from Cloud SQL
   */
  async getBusiness(): Promise<BusinessSettings | null> {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/business', { headers });
      if (!res.ok) throw new Error(`Failed to fetch business: ${res.status}`);
      return await res.json();
    } catch (err) {
      console.warn('Cloud SQL business fetch failed, using local cache:', err);
      return null;
    }
  },

  /**
   * Update business profile in Cloud SQL
   */
  async updateBusiness(settings: Partial<BusinessSettings>): Promise<BusinessSettings | null> {
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/business', {
        method: 'PUT',
        headers,
        body: JSON.stringify(settings),
      });
      if (!res.ok) throw new Error(`Failed to update business: ${res.status}`);
      return await res.json();
    } catch (err) {
      console.warn('Cloud SQL business update failed:', err);
      return null;
    }
  },

  /**
   * Fetch activity timeline from Cloud SQL
   */
  async getActivityLogs(): Promise<ActivityEvent[] | null> {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/activity', { headers });
      if (!res.ok) throw new Error(`Failed to fetch activities: ${res.status}`);
      return await res.json();
    } catch (err) {
      console.warn('Cloud SQL activity fetch failed, using local cache:', err);
      return null;
    }
  },

  /**
   * Fetch invoices from Cloud SQL
   */
  async getInvoices(): Promise<Invoice[] | null> {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/invoices', { headers });
      if (!res.ok) throw new Error(`Failed to fetch invoices: ${res.status}`);
      return await res.json();
    } catch (err) {
      console.warn('Cloud SQL invoices fetch failed, using local cache:', err);
      return null;
    }
  },

  /**
   * Save invoice into Cloud SQL
   */
  async saveInvoice(invoice: Invoice): Promise<Invoice | null> {
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/invoices', {
        method: 'POST',
        headers,
        body: JSON.stringify(invoice),
      });
      if (!res.ok) throw new Error(`Failed to save invoice: ${res.status}`);
      return await res.json();
    } catch (err) {
      console.warn('Cloud SQL invoice save failed:', err);
      return null;
    }
  },

  async deleteInvoice(invoiceId: string): Promise<boolean> {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/invoices/${encodeURIComponent(invoiceId)}`, {
        method: 'DELETE',
        headers,
      });
      return res.ok;
    } catch {
      return false;
    }
  },

  async voidInvoice(invoiceId: string, performedByName: string): Promise<Invoice | null> {
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(`/api/invoices/${encodeURIComponent(invoiceId)}/void`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ performedByName }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      return data?.invoice || null;
    } catch {
      return null;
    }
  },

  /**
   * Approve invoice and automatically dispatch email via backend n8n/Resend pipeline
   */
  async approveAndSendInvoice(
    invoice: Invoice,
    params: { recipientEmail: string; subject: string; message: string; approvedByName: string }
  ): Promise<{
    success: boolean;
    invoice?: Invoice;
    emailDispatched?: boolean;
    emailDispatchedViaN8n?: boolean;
    emailProvider?: string;
    deliveryError?: string;
  }> {
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(`/api/invoices/${encodeURIComponent(invoice.id)}/approve-and-send`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...params, invoice }),
      });
      if (!res.ok) throw new Error(`Approve & send returned ${res.status}`);
      return await res.json();
    } catch (err) {
      console.warn('Backend approve-and-send invoice fallback:', err);
      return { success: false, emailDispatched: false };
    }
  },

  /**
   * Send overdue/unpaid payment reminder email
   */
  async sendInvoiceReminder(
    invoiceId: string,
    payload?: { recipientEmail?: string; subject?: string; message?: string }
  ): Promise<{
    success: boolean;
    invoice?: Invoice;
    provider?: string;
    error?: string;
    draftedSubject?: string;
    draftedBody?: string;
  }> {
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(`/api/invoices/${encodeURIComponent(invoiceId)}/send-reminder`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload || {}),
      });
      return await res.json();
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to dispatch reminder' };
    }
  },

  /**
   * Public Client Portal APIs (No auth required)
   */
  async getPublicQuote(token: string): Promise<{
    quote: Quote;
    customer: Customer | null;
    business: BusinessSettings | null;
  } | null> {
    try {
      const res = await fetch(`/api/public/quotes/${encodeURIComponent(token)}`);
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  },

  async respondPublicQuote(
    token: string,
    payload: { decision: 'accepted' | 'declined'; note?: string; clientName?: string }
  ): Promise<{ success: boolean; quote?: Quote; error?: string }> {
    try {
      const res = await fetch(`/api/public/quotes/${encodeURIComponent(token)}/respond`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      return await res.json();
    } catch (err: any) {
      return { success: false, error: err?.message || 'Could not submit response' };
    }
  },

  async getPublicInvoice(token: string): Promise<{
    invoice: Invoice;
    customer: Customer | null;
    business: BusinessSettings | null;
  } | null> {
    try {
      const res = await fetch(`/api/public/invoices/${encodeURIComponent(token)}`);
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  },

  /**
   * Smart AI Invoice Generation (Gemini)
   */
  async generateSmartInvoice(payload: {
    promptText: string;
    customerName?: string;
    currency?: string;
    defaultTaxRate?: number;
    catalogueItems?: Array<{ id: string; name: string; unit: string; unitPrice: number }>;
    sourceQuote?: Quote;
  }) {
    const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch('/api/ai/generate-invoice', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error('Smart invoice generation failed');
    return await res.json();
  },

  /**
   * AI Multi-Channel Share & Reminder Copy Drafter
   */
  async draftShareMessage(payload: {
    channel: 'email' | 'whatsapp' | 'linkedin' | 'reminder';
    docType: 'quotation' | 'invoice';
    docNumber: string;
    title: string;
    customerName: string;
    businessName: string;
    formattedTotal: string;
    dateLabel: string;
    dateValue: string;
    shareUrl?: string;
  }): Promise<{ subject?: string; body: string }> {
    const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch('/api/ai/draft-share-message', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error('Draft share message failed');
    return await res.json();
  },
};
