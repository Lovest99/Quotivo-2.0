/**
 * Application Context - Global State, Firebase Auth Sync, Cloud SQL Hydration & Reactive Data Provider
 */

import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { onAuthStateChanged, signOut as firebaseSignOut } from 'firebase/auth';
import { auth } from '../lib/firebase';
import {
  UserProfile,
  UserRole,
  BusinessSettings,
  QuoteDefaults,
  Customer,
  CatalogueItem,
  Quote,
  Invoice,
  AppNotification,
  ActivityEvent,
  TemplateConfig,
  TeamMember,
} from '../types';
import { StorageService } from '../services/storage';
import { ApiService } from '../services/api';
import { quoteAdapter } from '../services/quoteAdapter';

export interface Toast {
  id: string;
  message: string;
  type: 'success' | 'info' | 'warning' | 'error';
}

interface AppContextType {
  currentUser: UserProfile;
  isFirebaseAuthenticated: boolean;
  signOutUser: () => Promise<void>;
  availableUsers: UserProfile[];
  switchRole: (role: UserRole) => void;
  switchUser: (userId: string) => void;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  business: BusinessSettings;
  updateBusiness: (settings: Partial<BusinessSettings>) => void;
  quoteDefaults: QuoteDefaults;
  updateQuoteDefaults: (defaults: Partial<QuoteDefaults>) => void;
  team: TeamMember[];
  addTeamMember: (member: Omit<TeamMember, 'id' | 'joinedAt'>) => void;
  customers: Customer[];
  refreshCustomers: () => void;
  saveCustomer: (customer: Partial<Customer> & { name: string; email: string }) => Customer;
  deleteCustomer: (customerId: string) => Promise<boolean>;
  catalogue: CatalogueItem[];
  refreshCatalogue: () => void;
  saveCatalogueItem: (item: Partial<CatalogueItem> & { name: string; unitPrice: number }) => CatalogueItem;
  deleteCatalogueItem: (itemId: string) => Promise<boolean>;
  quotes: Quote[];
  refreshQuotes: () => void;
  saveQuote: (quote: Quote) => Quote;
  deleteQuote: (quoteId: string) => Promise<boolean>;
  invoices: Invoice[];
  refreshInvoices: () => void;
  saveInvoice: (invoice: Invoice) => Invoice;
  deleteInvoice: (invoiceId: string) => Promise<boolean>;
  voidInvoice: (invoiceId: string) => Promise<Invoice | null>;
  sendInvoiceReminder: (
    invoiceId: string,
    payload?: { recipientEmail?: string; subject?: string; message?: string }
  ) => Promise<{ success: boolean; invoice?: Invoice; error?: string; provider?: string }>;
  createInvoiceFromQuote: (
    quote: Quote,
    billingType?: 'full' | 'deposit' | 'milestone' | 'final',
    customPercent?: number
  ) => Invoice;
  approveAndAutoSendQuote: (
    quote: Quote,
    comment?: string
  ) => Promise<{ success: boolean; quote?: Quote; emailSent?: boolean; error?: string }>;
  approveAndAutoSendInvoice: (
    invoice: Invoice,
    customEmail?: { recipientEmail?: string; subject?: string; message?: string }
  ) => Promise<{
    success: boolean;
    invoice?: Invoice;
    emailDispatched?: boolean;
    emailDispatchedViaN8n?: boolean;
    emailProvider?: string;
    deliveryError?: string;
    error?: string;
  }>;
  templates: TemplateConfig[];
  saveTemplate: (template: TemplateConfig) => void;
  notifications: AppNotification[];
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  activities: ActivityEvent[];
  refreshActivities: () => void;
  toasts: Toast[];
  showToast: (message: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
  dismissToast: (id: string) => void;
  isCommandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;
  resetAllDemoData: () => void;
  isOnboardingCompleted: boolean;
  completeOnboarding: () => void;
  currentPlan: 'basic' | 'pro' | 'enterprise';
  billingInterval: 'monthly' | 'annual';
  quotesUsedThisMonth: number;
  quotesMonthlyLimit: number;
  changePlan: (plan: 'basic' | 'pro' | 'enterprise', interval?: 'monthly' | 'annual') => void;
  isUpgradeModalOpen: boolean;
  setUpgradeModalOpen: (open: boolean) => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [isFirebaseAuthenticated, setIsFirebaseAuthenticated] = useState(false);

  const [currentUser, setCurrentUserState] = useState<UserProfile>(() =>
    StorageService.getCurrentUser()
  );
  const [theme, setThemeState] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('aqg_theme_v1');
    return saved === 'dark' ? 'dark' : 'light';
  });

  const [business, setBusinessState] = useState<BusinessSettings>(() =>
    StorageService.getBusiness()
  );
  const [quoteDefaults, setQuoteDefaultsState] = useState<QuoteDefaults>(() =>
    StorageService.getQuoteDefaults()
  );
  const [team, setTeamState] = useState<TeamMember[]>(() => StorageService.getTeam());
  const [customers, setCustomers] = useState<Customer[]>(() => StorageService.getCustomers());
  const [catalogue, setCatalogue] = useState<CatalogueItem[]>(() =>
    StorageService.getCatalogue()
  );
  const [quotes, setQuotes] = useState<Quote[]>(() => StorageService.getQuotes());
  const [invoices, setInvoices] = useState<Invoice[]>(() => StorageService.getInvoices());
  const [templates, setTemplates] = useState<TemplateConfig[]>(() =>
    StorageService.getTemplates()
  );
  const [notifications, setNotifications] = useState<AppNotification[]>(() =>
    StorageService.getNotifications()
  );
  const [activities, setActivities] = useState<ActivityEvent[]>(() =>
    StorageService.getActivities()
  );
  const [isOnboardingCompleted, setIsOnboardingCompleted] = useState<boolean>(() =>
    StorageService.isOnboardingCompleted()
  );

  const [currentPlan, setCurrentPlanState] = useState<'basic' | 'pro' | 'enterprise'>(() => {
    return (localStorage.getItem('aqg_plan_v1') as any) || 'pro';
  });
  const [billingInterval, setBillingIntervalState] = useState<'monthly' | 'annual'>(() => {
    return (localStorage.getItem('aqg_interval_v1') as any) || 'monthly';
  });
  const [isUpgradeModalOpen, setUpgradeModalOpen] = useState(false);

  const nowDate = new Date();
  const quotesUsedThisMonth = quotes.filter((q) => {
    const d = new Date(q.createdAt || q.issueDate);
    return d.getFullYear() === nowDate.getFullYear() && d.getMonth() === nowDate.getMonth();
  }).length;
  const quotesMonthlyLimit = currentPlan === 'basic' ? 50 : Infinity;

  const [toasts, setToasts] = useState<Toast[]>([]);
  const [isCommandPaletteOpen, setCommandPaletteOpen] = useState(false);

  const hydrateFromBackend = useCallback(async () => {
    try {
      const [qRes, iRes, cRes, catRes, cfgRes, aRes] = await Promise.allSettled([
        ApiService.getQuotes(),
        ApiService.getInvoices(),
        ApiService.getCustomers(),
        ApiService.getCatalogue(),
        ApiService.getWorkspaceConfig(),
        ApiService.getActivityLogs(),
      ]);

      if (qRes.status === 'fulfilled' && qRes.value && qRes.value.length > 0) {
        setQuotes(qRes.value);
        qRes.value.forEach((q) => StorageService.saveQuote(q));
      }
      if (iRes.status === 'fulfilled' && iRes.value && iRes.value.length > 0) {
        setInvoices(iRes.value);
        iRes.value.forEach((inv) => StorageService.saveInvoice(inv));
      }
      if (cRes.status === 'fulfilled' && cRes.value && cRes.value.length > 0) {
        setCustomers(cRes.value);
        cRes.value.forEach((c) => StorageService.saveCustomer(c));
      }
      if (catRes.status === 'fulfilled' && catRes.value && catRes.value.length > 0) {
        setCatalogue(catRes.value);
        StorageService.saveCatalogue(catRes.value);
      }
      if (cfgRes.status === 'fulfilled' && cfgRes.value) {
        const cfg = cfgRes.value;
        if (cfg.business) {
          const validBusiness: BusinessSettings = {
            ...cfg.business,
            address: cfg.business.address || {
              street: '',
              city: '',
              state: '',
              postalCode: '',
              country: 'United States',
            },
          };
          setBusinessState(validBusiness);
          StorageService.updateBusiness(validBusiness);
        }
        if (cfg.quoteDefaults) {
          setQuoteDefaultsState(cfg.quoteDefaults);
          StorageService.updateQuoteDefaults(cfg.quoteDefaults);
        }
        if (cfg.team && cfg.team.length > 0) {
          setTeamState(cfg.team);
        }
        if (cfg.templates && cfg.templates.length > 0) {
          setTemplates(cfg.templates);
        }
        if (cfg.notifications && cfg.notifications.length > 0) {
          setNotifications(cfg.notifications);
        }
        if (cfg.subscriptionPlan) {
          setCurrentPlanState(cfg.subscriptionPlan);
          localStorage.setItem('aqg_plan_v1', cfg.subscriptionPlan);
        }
        if (cfg.billingInterval) {
          setBillingIntervalState(cfg.billingInterval);
          localStorage.setItem('aqg_interval_v1', cfg.billingInterval);
        }
      }
      if (aRes.status === 'fulfilled' && aRes.value && aRes.value.length > 0) {
        setActivities(aRes.value);
      }
    } catch (err) {
      console.warn('Initial Cloud SQL sync skipped, operating in cached mode:', err);
    }
  }, []);

  // Initialize local cache, subscribe to Firebase Auth state, and hydrate from Cloud SQL
  useEffect(() => {
    StorageService.initialize();
    hydrateFromBackend();

    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        setIsFirebaseAuthenticated(true);
        const backendUser = await ApiService.getMe();
        const resolvedProfile: UserProfile = backendUser || {
          id: fbUser.uid,
          name: fbUser.displayName || fbUser.email?.split('@')[0] || 'Workspace User',
          email: fbUser.email || '',
          role: 'owner',
          avatarUrl: fbUser.photoURL || '',
          businessId: `biz_${fbUser.uid}`,
        };
        StorageService.setCurrentUser(resolvedProfile);
        setCurrentUserState(resolvedProfile);
        hydrateFromBackend();
      } else {
        setIsFirebaseAuthenticated(false);
      }
    });

    return () => unsubscribe();
  }, [hydrateFromBackend]);

  // Apply dark theme class
  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    localStorage.setItem('aqg_theme_v1', theme);
  }, [theme]);

  // Command palette shortcut (Cmd+K / Ctrl+K)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const showToast = useCallback(
    (message: string, type: 'success' | 'info' | 'warning' | 'error' = 'info') => {
      const id = `toast_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`;
      setToasts((prev) => [...prev, { id, message, type }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const signOutUser = useCallback(async () => {
    try {
      await firebaseSignOut(auth);
    } catch {
      // Ignore if not signed into Firebase
    }
    setIsFirebaseAuthenticated(false);
    showToast('Signed out cleanly', 'info');
  }, [showToast]);

  const changePlan = useCallback(
    (newPlan: 'basic' | 'pro' | 'enterprise', newInterval?: 'monthly' | 'annual') => {
      setCurrentPlanState(newPlan);
      localStorage.setItem('aqg_plan_v1', newPlan);
      if (newInterval) {
        setBillingIntervalState(newInterval);
        localStorage.setItem('aqg_interval_v1', newInterval);
      }
      ApiService.updateWorkspaceConfig({
        subscriptionPlan: newPlan,
        billingInterval: newInterval || billingInterval,
      }).catch(() => {});
      const planNames = {
        basic: 'Basic ($10/mo)',
        pro: 'Pro ($29/mo)',
        enterprise: 'Enterprise ($79/mo)',
      };
      showToast(`Active subscription updated to ${planNames[newPlan]}`, 'success');
    },
    [billingInterval, showToast]
  );

  const switchRole = useCallback(
    (role: UserRole) => {
      const users = StorageService.getAvailableUsers();
      const match = users.find((u) => u.role === role) || {
        ...currentUser,
        role,
      };
      StorageService.setCurrentUser(match);
      setCurrentUserState(match);
      showToast(`Switched active role to ${role.toUpperCase()}`, 'info');
    },
    [currentUser, showToast]
  );

  const switchUser = useCallback(
    (userId: string) => {
      const users = StorageService.getAvailableUsers();
      const user = users.find((u) => u.id === userId);
      if (user) {
        StorageService.setCurrentUser(user);
        setCurrentUserState(user);
        showToast(`Logged in as ${user.name} (${user.role.toUpperCase()})`, 'info');
      }
    },
    [showToast]
  );

  const refreshQuotes = useCallback(async () => {
    setQuotes(StorageService.getQuotes());
    const remote = await ApiService.getQuotes();
    if (remote && remote.length > 0) {
      setQuotes(remote);
      remote.forEach((q) => StorageService.saveQuote(q));
    }
  }, []);

  const refreshInvoices = useCallback(async () => {
    setInvoices(StorageService.getInvoices());
    const remote = await ApiService.getInvoices();
    if (remote && remote.length > 0) {
      setInvoices(remote);
      remote.forEach((inv) => StorageService.saveInvoice(inv));
    }
  }, []);

  const refreshCustomers = useCallback(async () => {
    setCustomers(StorageService.getCustomers());
    const remote = await ApiService.getCustomers();
    if (remote && remote.length > 0) {
      setCustomers(remote);
      remote.forEach((c) => StorageService.saveCustomer(c));
    }
  }, []);

  const refreshCatalogue = useCallback(async () => {
    setCatalogue(StorageService.getCatalogue());
    const remote = await ApiService.getCatalogue();
    if (remote && remote.length > 0) {
      setCatalogue(remote);
      StorageService.saveCatalogue(remote);
    }
  }, []);

  const refreshActivities = useCallback(async () => {
    setActivities(StorageService.getActivities());
    const remote = await ApiService.getActivityLogs();
    if (remote && remote.length > 0) {
      setActivities(remote);
    }
  }, []);

  const updateBusiness = useCallback(
    (newSettings: Partial<BusinessSettings>) => {
      const updated = StorageService.updateBusiness(newSettings);
      setBusinessState(updated);
      ApiService.updateBusiness(updated).catch((err) =>
        console.warn('Cloud SQL business sync error:', err)
      );
      showToast('Business profile saved to Cloud SQL', 'success');
    },
    [showToast]
  );

  const updateQuoteDefaults = useCallback(
    (newDefaults: Partial<QuoteDefaults>) => {
      const updated = StorageService.updateQuoteDefaults(newDefaults);
      setQuoteDefaultsState(updated);
      ApiService.updateWorkspaceConfig({ quoteDefaults: updated }).catch(() => {});
      showToast('Quotation defaults saved to Cloud SQL', 'success');
    },
    [showToast]
  );

  const addTeamMember = useCallback(
    (member: Omit<TeamMember, 'id' | 'joinedAt'>) => {
      const created = StorageService.addTeamMember(member);
      const nextTeam = StorageService.getTeam();
      setTeamState(nextTeam);
      ApiService.updateWorkspaceConfig({ team: nextTeam }).catch(() => {});
      showToast(`Invitation sent to ${created.email}`, 'success');
    },
    [showToast]
  );

  const saveCustomer = useCallback(
    (customer: Partial<Customer> & { name: string; email: string }) => {
      const saved = StorageService.saveCustomer(customer);
      setCustomers(StorageService.getCustomers());
      ApiService.saveCustomer(saved).catch((err) =>
        console.warn('Cloud SQL customer sync error:', err)
      );
      showToast(`Customer "${saved.name}" saved`, 'success');
      return saved;
    },
    [showToast]
  );

  const deleteCustomer = useCallback(
    async (customerId: string): Promise<boolean> => {
      StorageService.deleteCustomer(customerId);
      setCustomers(StorageService.getCustomers());
      const ok = await ApiService.deleteCustomer(customerId);
      showToast('Customer removed', 'info');
      return ok;
    },
    [showToast]
  );

  const saveCatalogueItem = useCallback(
    (item: Partial<CatalogueItem> & { name: string; unitPrice: number }) => {
      const saved = StorageService.saveCatalogueItem(item);
      setCatalogue(StorageService.getCatalogue());
      ApiService.saveCatalogueItem(saved).catch((err) =>
        console.warn('Cloud SQL catalogue item sync error:', err)
      );
      showToast(`Item "${saved.name}" saved to catalogue`, 'success');
      return saved;
    },
    [showToast]
  );

  const deleteCatalogueItem = useCallback(
    async (itemId: string): Promise<boolean> => {
      StorageService.deleteCatalogueItem(itemId);
      setCatalogue(StorageService.getCatalogue());
      const ok = await ApiService.deleteCatalogueItem(itemId);
      showToast('Catalogue item removed', 'info');
      return ok;
    },
    [showToast]
  );

  const saveQuote = useCallback((quote: Quote) => {
    const saved = StorageService.saveQuote(quote);
    setQuotes(StorageService.getQuotes());
    ApiService.saveQuote(saved)
      .then((persisted) => {
        if (persisted?.publicToken && persisted.publicToken !== saved.publicToken) {
          StorageService.saveQuote(persisted);
          setQuotes(StorageService.getQuotes());
        }
      })
      .catch((err) => console.warn('Cloud SQL quote sync error:', err));
    return saved;
  }, []);

  const deleteQuote = useCallback(
    async (quoteId: string): Promise<boolean> => {
      StorageService.deleteQuote(quoteId);
      setQuotes(StorageService.getQuotes());
      const ok = await ApiService.deleteQuote(quoteId);
      showToast('Quotation deleted', 'info');
      return ok;
    },
    [showToast]
  );

  const saveInvoice = useCallback((invoice: Invoice) => {
    const saved = StorageService.saveInvoice(invoice);
    setInvoices(StorageService.getInvoices());
    ApiService.saveInvoice(saved)
      .then((persisted) => {
        if (persisted?.publicToken && persisted.publicToken !== saved.publicToken) {
          StorageService.saveInvoice(persisted);
          setInvoices(StorageService.getInvoices());
        }
      })
      .catch((err) => console.warn('Cloud SQL invoice sync error:', err));
    return saved;
  }, []);

  const deleteInvoice = useCallback(
    async (invoiceId: string): Promise<boolean> => {
      StorageService.deleteInvoice(invoiceId);
      setInvoices(StorageService.getInvoices());
      const ok = await ApiService.deleteInvoice(invoiceId);
      showToast('Invoice deleted', 'info');
      return ok;
    },
    [showToast]
  );

  const voidInvoice = useCallback(
    async (invoiceId: string): Promise<Invoice | null> => {
      const existing = invoices.find((i) => i.id === invoiceId);
      const remote = await ApiService.voidInvoice(invoiceId, currentUser.name);
      const updated: Invoice | null =
        remote ||
        (existing
          ? { ...existing, status: 'void', balanceDue: 0, updatedAt: new Date().toISOString() }
          : null);
      if (updated) {
        StorageService.saveInvoice(updated);
        setInvoices(StorageService.getInvoices());
        showToast(`Invoice ${updated.invoiceNumber} voided`, 'warning');
      }
      return updated;
    },
    [invoices, currentUser.name, showToast]
  );

  const sendInvoiceReminder = useCallback(
    async (
      invoiceId: string,
      payload?: { recipientEmail?: string; subject?: string; message?: string }
    ) => {
      const res = await ApiService.sendInvoiceReminder(invoiceId, payload);
      if (res.success && res.invoice) {
        StorageService.saveInvoice(res.invoice);
        setInvoices(StorageService.getInvoices());
      }
      return res;
    },
    []
  );

  const createInvoiceFromQuote = useCallback(
    (
      quote: Quote,
      billingType: 'full' | 'deposit' | 'milestone' | 'final' = 'full',
      customPercent?: number
    ): Invoice => {
      const cust = customers.find((c) => c.id === quote.customerId);
      const invoiceNumber = StorageService.getNextInvoiceNumber();
      const now = new Date();
      const issueDate = now.toISOString().split('T')[0];
      const dueDate = new Date(now.getTime() + 14 * 86400000).toISOString().split('T')[0];
      const factor =
        billingType === 'deposit'
          ? (customPercent ?? quote.depositPercent ?? 30) / 100
          : billingType === 'milestone'
          ? (customPercent ?? 40) / 100
          : billingType === 'final'
          ? (customPercent ?? 100 - (quote.depositPercent || 30)) / 100
          : 1;

      const labelPrefix =
        billingType === 'deposit'
          ? `${Math.round(factor * 100)}% Mobilization Deposit — `
          : billingType === 'milestone'
          ? `${Math.round(factor * 100)}% Milestone Draw — `
          : billingType === 'final'
          ? 'Final Settlement — '
          : '';

      const lineItems =
        billingType === 'full'
          ? quote.lineItems.map((li, idx) => ({
              id: `invli_${Date.now()}_${idx}`,
              catalogueItemId: li.catalogueItemId,
              name: li.name,
              description: li.description,
              quantity: li.quantity,
              unit: li.unit,
              unitPrice: li.unitPrice,
              taxRate: li.taxRate,
              amount: Number((li.quantity * li.unitPrice).toFixed(2)),
            }))
          : [
              {
                id: `invli_${Date.now()}_0`,
                name: `${labelPrefix}${quote.title}`,
                description: `${Math.round(factor * 100)}% billing draw against approved quotation ${quote.quoteNumber} (Rev ${quote.currentRevision}).`,
                quantity: 1,
                unit: 'lump sum',
                unitPrice: Number((quote.subtotal * factor).toFixed(2)),
                taxRate:
                  quote.subtotal > 0
                    ? Number(((quote.taxTotal / quote.subtotal) * 100).toFixed(2))
                    : quoteDefaults.defaultTaxRate,
                amount: Number((quote.subtotal * factor).toFixed(2)),
              },
            ];

      const subtotal = Number(lineItems.reduce((s, li) => s + li.amount, 0).toFixed(2));
      const effectiveTaxRate =
        quote.subtotal > 0
          ? Number(((quote.taxTotal / quote.subtotal) * 100).toFixed(2))
          : quoteDefaults.defaultTaxRate;
      const taxTotal = Number((subtotal * (effectiveTaxRate / 100)).toFixed(2));
      const grandTotal = Number((subtotal + taxTotal).toFixed(2));

      const newInvoice: Invoice = {
        id: `inv_${Date.now()}`,
        invoiceNumber,
        quoteId: quote.id,
        quoteNumber: quote.quoteNumber,
        title: `${labelPrefix}${quote.title}`,
        customerId: quote.customerId,
        currency: quote.currency,
        status: 'awaiting_approval',
        deliveryStatus: 'not_sent',
        billingType,
        createdById: currentUser.id,
        createdByName: currentUser.name,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
        issueDate,
        dueDate,
        paymentTerms: quote.paymentTerms || 'Net 14 Days from invoice date.',
        bankDetails:
          business.bankDetails ||
          `Payable to ${business.legalName || business.name}. Reference Invoice #${invoiceNumber}.`,
        notes: `Generated from Quotation ${quote.quoteNumber} (Rev ${quote.currentRevision}).`,
        summary: quote.scopeSummary,
        lineItems,
        subtotal,
        discountTotal: 0,
        taxRate: effectiveTaxRate,
        taxTotal,
        grandTotal,
        amountPaid: 0,
        balanceDue: grandTotal,
        payments: [],
        recipientEmail: cust?.email || '',
      };

      const saved = saveInvoice(newInvoice);
      StorageService.addActivity({
        quoteId: quote.id,
        customerId: quote.customerId,
        type: 'invoice_created',
        title: `Invoice ${saved.invoiceNumber} created from ${quote.quoteNumber}`,
        description: `Created ${billingType} invoice for ${quote.currency} ${grandTotal.toLocaleString()}.`,
        performedBy: currentUser.id,
        performedByName: currentUser.name,
        timestamp: now.toISOString(),
      });
      setActivities(StorageService.getActivities());
      return saved;
    },
    [customers, currentUser, quoteDefaults.defaultTaxRate, business, saveInvoice]
  );

  const approveAndAutoSendQuote = useCallback(
    async (quote: Quote, comment?: string) => {
      const result = StorageService.approveRevision(
        quote.id,
        quote.currentRevision,
        currentUser,
        comment || 'Approved and queued for automatic client email dispatch.'
      );

      if (!result.success || !result.quote) {
        return { success: false, error: result.error || 'Approval failed' };
      }

      const approvedQuote = result.quote;
      const customer = customers.find((c) => c.id === approvedQuote.customerId);
      let emailSent = false;
      let emailError: string | undefined;

      if (customer?.email) {
        try {
          const sendRes = await quoteAdapter.sendApprovedQuotation(
            {
              quoteId: approvedQuote.id,
              revisionNumber: approvedQuote.currentRevision,
              recipientEmail: customer.email,
              subject: `Approved Quotation ${approvedQuote.quoteNumber}: ${approvedQuote.title}`,
              message: `Dear ${customer.name},\n\nYour quotation ${approvedQuote.quoteNumber} (Rev ${approvedQuote.currentRevision}) for "${approvedQuote.title}" has been approved and is ready for your review.\n\nTotal Value: ${approvedQuote.currency} ${approvedQuote.grandTotal.toLocaleString()}\nValid Until: ${approvedQuote.validUntil}\n\nBest regards,\n${business.name}`,
              idempotencyKey: `auto_approve_send_${approvedQuote.id}_r${approvedQuote.currentRevision}_${Date.now()}`,
            },
            currentUser
          );
          emailSent = sendRes.status === 'delivered';
          emailError = sendRes.error;
        } catch (err: any) {
          emailError = err?.message;
        }
      }

      const finalQuote = StorageService.getQuoteById(approvedQuote.id) || approvedQuote;
      setQuotes(StorageService.getQuotes());
      setActivities(StorageService.getActivities());
      ApiService.saveQuote(finalQuote).catch((err) => console.warn('Cloud SQL sync error:', err));

      return { success: true, quote: finalQuote, emailSent, error: emailError };
    },
    [currentUser, customers, business.name]
  );

  const approveAndAutoSendInvoice = useCallback(
    async (
      invoice: Invoice,
      customEmail?: { recipientEmail?: string; subject?: string; message?: string }
    ) => {
      const customer = customers.find((c) => c.id === invoice.customerId);
      const recipientEmail =
        customEmail?.recipientEmail || invoice.recipientEmail || customer?.email || '';
      const subject = customEmail?.subject || `Invoice ${invoice.invoiceNumber}: ${invoice.title}`;
      const message =
        customEmail?.message ||
        `Dear ${customer?.name || 'Client'},\n\nPlease find approved Invoice ${invoice.invoiceNumber} for "${invoice.title}".\nAmount Due: ${invoice.currency} ${invoice.balanceDue.toLocaleString()} · Due Date: ${invoice.dueDate}.\n\nPayment Terms: ${invoice.paymentTerms}\n\nThank you,\n${business.name}`;

      const now = new Date().toISOString();
      const res = await ApiService.approveAndSendInvoice(invoice, {
        recipientEmail,
        subject,
        message,
        approvedByName: currentUser.name,
      });

      const emailDispatched = Boolean(res?.emailDispatched);
      const isPaid = invoice.amountPaid >= invoice.grandTotal && invoice.grandTotal > 0;

      const updatedInvoice: Invoice = res?.invoice
        ? res.invoice
        : {
            ...invoice,
            status: isPaid ? 'paid' : emailDispatched ? 'sent' : 'approved',
            deliveryStatus: emailDispatched ? 'delivered' : 'failed',
            approvedById: currentUser.id,
            approvedByName: currentUser.name,
            approvedAt: invoice.approvedAt || now,
            sentAt: emailDispatched ? now : invoice.sentAt,
            recipientEmail,
            updatedAt: now,
          };

      StorageService.saveInvoice(updatedInvoice);
      setInvoices(StorageService.getInvoices());

      StorageService.addActivity({
        quoteId: updatedInvoice.quoteId || '',
        customerId: updatedInvoice.customerId,
        type: emailDispatched ? 'invoice_sent' : 'invoice_approved',
        title: emailDispatched
          ? `Invoice ${updatedInvoice.invoiceNumber} Approved & Emailed`
          : `Invoice ${updatedInvoice.invoiceNumber} Approved (Email Delivery Failed)`,
        description: emailDispatched
          ? `Approved by ${currentUser.name} and emailed to ${recipientEmail || 'client'}.`
          : `Approved by ${currentUser.name}. Email failed: ${res?.deliveryError || 'Configure N8N_API_KEY or RESEND_API_KEY'}.`,
        performedBy: currentUser.id,
        performedByName: currentUser.name,
        timestamp: now,
      });
      setActivities(StorageService.getActivities());

      return {
        success: true,
        invoice: updatedInvoice,
        emailDispatched,
        emailDispatchedViaN8n: Boolean(res?.emailDispatchedViaN8n),
        emailProvider: res?.emailProvider,
        deliveryError: res?.deliveryError,
      };
    },
    [currentUser, customers, business.name]
  );

  const saveTemplate = useCallback(
    (template: TemplateConfig) => {
      StorageService.saveTemplate(template);
      const nextTemplates = StorageService.getTemplates();
      setTemplates(nextTemplates);
      ApiService.updateWorkspaceConfig({ templates: nextTemplates }).catch(() => {});
      showToast(`Template "${template.name}" saved to Cloud SQL`, 'success');
    },
    [showToast]
  );

  const markNotificationRead = useCallback((id: string) => {
    StorageService.markNotificationAsRead(id);
    const next = StorageService.getNotifications();
    setNotifications(next);
    ApiService.updateWorkspaceConfig({ notifications: next }).catch(() => {});
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    StorageService.markAllNotificationsAsRead();
    const next = StorageService.getNotifications();
    setNotifications(next);
    ApiService.updateWorkspaceConfig({ notifications: next }).catch(() => {});
    showToast('All notifications marked as read', 'info');
  }, [showToast]);

  const resetAllDemoData = useCallback(() => {
    StorageService.resetAllDemoData();
    setCurrentUserState(StorageService.getCurrentUser());
    setBusinessState(StorageService.getBusiness());
    setQuoteDefaultsState(StorageService.getQuoteDefaults());
    setTeamState(StorageService.getTeam());
    setCustomers(StorageService.getCustomers());
    setCatalogue(StorageService.getCatalogue());
    setQuotes(StorageService.getQuotes());
    setInvoices(StorageService.getInvoices());
    setTemplates(StorageService.getTemplates());
    setNotifications(StorageService.getNotifications());
    setActivities(StorageService.getActivities());
    setIsOnboardingCompleted(true);
    showToast('Workspace reset to initial seed state', 'success');
  }, [showToast]);

  const completeOnboarding = useCallback(() => {
    StorageService.setOnboardingCompleted(true);
    setIsOnboardingCompleted(true);
  }, []);

  return (
    <AppContext.Provider
      value={{
        currentUser,
        isFirebaseAuthenticated,
        signOutUser,
        availableUsers: StorageService.getAvailableUsers(),
        switchRole,
        switchUser,
        theme,
        toggleTheme,
        business,
        updateBusiness,
        quoteDefaults,
        updateQuoteDefaults,
        team,
        addTeamMember,
        customers,
        refreshCustomers,
        saveCustomer,
        deleteCustomer,
        catalogue,
        refreshCatalogue,
        saveCatalogueItem,
        deleteCatalogueItem,
        quotes,
        refreshQuotes,
        saveQuote,
        deleteQuote,
        invoices,
        refreshInvoices,
        saveInvoice,
        deleteInvoice,
        voidInvoice,
        sendInvoiceReminder,
        createInvoiceFromQuote,
        approveAndAutoSendQuote,
        approveAndAutoSendInvoice,
        templates,
        saveTemplate,
        notifications,
        markNotificationRead,
        markAllNotificationsRead,
        activities,
        refreshActivities,
        toasts,
        showToast,
        dismissToast,
        isCommandPaletteOpen,
        setCommandPaletteOpen,
        resetAllDemoData,
        isOnboardingCompleted,
        completeOnboarding,
        currentPlan,
        billingInterval,
        quotesUsedThisMonth,
        quotesMonthlyLimit,
        changePlan,
        isUpgradeModalOpen,
        setUpgradeModalOpen,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = (): AppContextType => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
