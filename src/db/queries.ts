import crypto from 'crypto';
import { db } from './index.ts';
import {
  users,
  businesses,
  customers,
  catalogueItems,
  quotes,
  quoteLineItems,
  quoteRevisions,
  activityLogs,
  n8nWebhookEvents,
  invoices,
  invoiceLineItems,
} from './schema.ts';
import { eq, desc, asc, and } from 'drizzle-orm';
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
} from '../types/index.ts';

export const generatePublicToken = (): string => crypto.randomBytes(18).toString('hex');

const isPastDueDate = (dueDate?: string): boolean => {
  if (!dueDate) return false;
  const due = new Date(`${dueDate}T23:59:59Z`);
  if (Number.isNaN(due.getTime())) return false;
  return due.getTime() < Date.now();
};

/**
 * Helper to fetch or seed a default workspace user
 */
export async function ensureUser(
  uid: string,
  email = 'owner@quotivo.io',
  name = 'Workspace Owner',
  role: 'owner' | 'approver' | 'staff' = 'owner'
) {
  const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
  if (existing.length > 0) return existing[0];

  const [created] = await db
    .insert(users)
    .values({
      uid,
      email,
      name,
      role,
    })
    .returning();
  return created;
}

export async function getUserByUid(uid: string) {
  const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
  return existing[0] || null;
}

/**
 * Business & Full Workspace Configuration Queries
 */
export interface WorkspaceConfigPayload {
  business: BusinessSettings;
  quoteDefaults: QuoteDefaults;
  team: TeamMember[];
  templates: TemplateConfig[];
  notifications: AppNotification[];
  subscriptionPlan: 'basic' | 'pro' | 'enterprise';
  billingInterval: 'monthly' | 'annual';
}

export async function getBusinessRow(userId: string) {
  const rows = await db.select().from(businesses).where(eq(businesses.userId, userId)).limit(1);
  if (rows.length > 0) return rows[0];
  const anyRow = await db.select().from(businesses).limit(1);
  return anyRow[0] || null;
}

export function formatBusinessRow(b: typeof businesses.$inferSelect): BusinessSettings {
  return {
    name: b.name,
    legalName: b.legalName || '',
    industry: b.industry || 'Civil Engineering & Construction',
    logoUrl: b.logoUrl || '',
    email: b.email || '',
    phone: b.phone || '',
    website: b.website || '',
    address: {
      street: b.street || '',
      city: b.city || '',
      state: b.state || '',
      postalCode: b.postalCode || '',
      country: b.country || 'United States',
    },
    taxRegistrationNumber: b.taxRegistrationNumber || '',
    companyNumber: b.companyNumber || '',
    bankDetails: b.bankDetails || '',
  };
}

export async function getBusinessSettings(userId: string): Promise<BusinessSettings | null> {
  const b = await getBusinessRow(userId);
  if (!b) return null;
  return formatBusinessRow(b);
}

export async function getWorkspaceConfig(userId: string): Promise<WorkspaceConfigPayload | null> {
  const b = await getBusinessRow(userId);
  if (!b) return null;
  return {
    business: formatBusinessRow(b),
    quoteDefaults: {
      currency: b.currency || 'USD',
      quoteNumberPrefix: b.quoteNumberPrefix || 'Q-2027-',
      nextNumberSequence: b.nextNumberSequence ?? 105,
      defaultValidityDays: b.defaultValidityDays ?? 30,
      defaultTaxRate: b.defaultTaxRate ?? 10,
      defaultTaxCategory: 'standard',
      defaultPaymentTerms:
        b.defaultPaymentTerms || '30% deposit upon award; balance net 14 days post-completion.',
      defaultFooterNotes:
        b.defaultFooterNotes ||
        'All works guaranteed under trade compliance standards. Valid for specified duration.',
      requireApprovalBeforeSending: b.requireApprovalBeforeSending ?? true,
      defaultDepositPercent: b.defaultDepositPercent ?? 30,
    },
    team: Array.isArray(b.teamJson) ? (b.teamJson as TeamMember[]) : [],
    templates: Array.isArray(b.templatesJson) ? (b.templatesJson as TemplateConfig[]) : [],
    notifications: Array.isArray(b.notificationsJson)
      ? (b.notificationsJson as AppNotification[])
      : [],
    subscriptionPlan:
      b.subscriptionPlan === 'basic' ||
      b.subscriptionPlan === 'pro' ||
      b.subscriptionPlan === 'enterprise'
        ? b.subscriptionPlan
        : 'pro',
    billingInterval: b.billingInterval === 'annual' ? 'annual' : 'monthly',
  };
}

export async function upsertBusinessSettings(userId: string, data: Partial<BusinessSettings>) {
  const existing = await db.select().from(businesses).where(eq(businesses.userId, userId)).limit(1);
  if (existing.length > 0) {
    const [updated] = await db
      .update(businesses)
      .set({
        name: data.name ?? existing[0].name,
        legalName: data.legalName ?? existing[0].legalName,
        industry: data.industry ?? existing[0].industry,
        logoUrl: data.logoUrl ?? existing[0].logoUrl,
        email: data.email ?? existing[0].email,
        phone: data.phone ?? existing[0].phone,
        website: data.website ?? existing[0].website,
        street: data.address?.street ?? existing[0].street,
        city: data.address?.city ?? existing[0].city,
        state: data.address?.state ?? existing[0].state,
        postalCode: data.address?.postalCode ?? existing[0].postalCode,
        country: data.address?.country ?? existing[0].country,
        taxRegistrationNumber: data.taxRegistrationNumber ?? existing[0].taxRegistrationNumber,
        companyNumber: data.companyNumber ?? existing[0].companyNumber,
        bankDetails: data.bankDetails !== undefined ? data.bankDetails : existing[0].bankDetails,
        updatedAt: new Date(),
      })
      .where(eq(businesses.id, existing[0].id))
      .returning();
    return formatBusinessRow(updated);
  } else {
    const [created] = await db
      .insert(businesses)
      .values({
        userId,
        name: data.name || 'Apex Civil & Building Services',
        legalName: data.legalName || '',
        industry: data.industry || 'Civil Engineering & Construction',
        logoUrl: data.logoUrl || '',
        email: data.email || 'quotes@apexcivil.com',
        phone: data.phone || '',
        website: data.website || '',
        street: data.address?.street || '',
        city: data.address?.city || '',
        state: data.address?.state || '',
        postalCode: data.address?.postalCode || '',
        country: data.address?.country || 'United States',
        taxRegistrationNumber: data.taxRegistrationNumber || '',
        companyNumber: data.companyNumber || '',
        bankDetails: data.bankDetails || '',
      })
      .returning();
    return formatBusinessRow(created);
  }
}

export async function updateWorkspaceConfig(
  userId: string,
  patch: Partial<{
    business: Partial<BusinessSettings>;
    quoteDefaults: Partial<QuoteDefaults>;
    team: TeamMember[];
    templates: TemplateConfig[];
    notifications: AppNotification[];
    subscriptionPlan: string;
    billingInterval: string;
  }>
) {
  let existing = await db.select().from(businesses).where(eq(businesses.userId, userId)).limit(1);
  if (existing.length === 0) {
    await upsertBusinessSettings(userId, patch.business || {});
    existing = await db.select().from(businesses).where(eq(businesses.userId, userId)).limit(1);
  }
  const cur = existing[0];
  const b = patch.business;
  const qd = patch.quoteDefaults;

  await db
    .update(businesses)
    .set({
      name: b?.name ?? cur.name,
      legalName: b?.legalName ?? cur.legalName,
      industry: b?.industry ?? cur.industry,
      logoUrl: b?.logoUrl ?? cur.logoUrl,
      email: b?.email ?? cur.email,
      phone: b?.phone ?? cur.phone,
      website: b?.website ?? cur.website,
      street: b?.address?.street ?? cur.street,
      city: b?.address?.city ?? cur.city,
      state: b?.address?.state ?? cur.state,
      postalCode: b?.address?.postalCode ?? cur.postalCode,
      country: b?.address?.country ?? cur.country,
      taxRegistrationNumber: b?.taxRegistrationNumber ?? cur.taxRegistrationNumber,
      companyNumber: b?.companyNumber ?? cur.companyNumber,
      bankDetails: b?.bankDetails !== undefined ? b.bankDetails : cur.bankDetails,
      currency: qd?.currency ?? cur.currency,
      quoteNumberPrefix: qd?.quoteNumberPrefix ?? cur.quoteNumberPrefix,
      nextNumberSequence: qd?.nextNumberSequence ?? cur.nextNumberSequence,
      defaultValidityDays: qd?.defaultValidityDays ?? cur.defaultValidityDays,
      defaultTaxRate: qd?.defaultTaxRate ?? cur.defaultTaxRate,
      defaultPaymentTerms: qd?.defaultPaymentTerms ?? cur.defaultPaymentTerms,
      defaultFooterNotes: qd?.defaultFooterNotes ?? cur.defaultFooterNotes,
      defaultDepositPercent: qd?.defaultDepositPercent ?? cur.defaultDepositPercent,
      requireApprovalBeforeSending:
        qd?.requireApprovalBeforeSending ?? cur.requireApprovalBeforeSending,
      teamJson: patch.team !== undefined ? patch.team : cur.teamJson,
      templatesJson: patch.templates !== undefined ? patch.templates : cur.templatesJson,
      notificationsJson:
        patch.notifications !== undefined ? patch.notifications : cur.notificationsJson,
      subscriptionPlan: patch.subscriptionPlan ?? cur.subscriptionPlan,
      billingInterval: patch.billingInterval ?? cur.billingInterval,
      updatedAt: new Date(),
    })
    .where(eq(businesses.id, cur.id));

  return getWorkspaceConfig(userId);
}

/**
 * Customer Queries
 */
export async function getCustomers(userId?: string): Promise<Customer[]> {
  const rows = userId
    ? await db
        .select()
        .from(customers)
        .where(eq(customers.userId, userId))
        .orderBy(desc(customers.createdAt))
    : await db.select().from(customers).orderBy(desc(customers.createdAt));

  return rows.map((c) => ({
    id: c.id,
    type: c.companyName ? 'business' : 'individual',
    name: c.name,
    email: c.email,
    phone: c.phone || '',
    companyName: c.companyName || '',
    billingAddress: {
      street: c.billingStreet || '',
      city: c.billingCity || '',
      state: c.billingState || '',
      postalCode: c.billingPostal || '',
      country: 'United States',
    },
    siteAddress: c.siteAddress
      ? {
          street: c.siteAddress,
          city: c.billingCity || '',
          state: c.billingState || '',
          postalCode: c.billingPostal || '',
          country: 'United States',
        }
      : undefined,
    notes: c.notes || '',
    createdAt: c.createdAt ? c.createdAt.toISOString() : new Date().toISOString(),
    updatedAt: c.updatedAt ? c.updatedAt.toISOString() : new Date().toISOString(),
  }));
}

export async function getCustomerById(id: string): Promise<Customer | null> {
  const rows = await db.select().from(customers).where(eq(customers.id, id)).limit(1);
  if (rows.length === 0) return null;
  const c = rows[0];
  return {
    id: c.id,
    type: c.companyName ? 'business' : 'individual',
    name: c.name,
    email: c.email,
    phone: c.phone || '',
    companyName: c.companyName || '',
    billingAddress: {
      street: c.billingStreet || '',
      city: c.billingCity || '',
      state: c.billingState || '',
      postalCode: c.billingPostal || '',
      country: 'United States',
    },
    siteAddress: c.siteAddress
      ? {
          street: c.siteAddress,
          city: c.billingCity || '',
          state: c.billingState || '',
          postalCode: c.billingPostal || '',
          country: 'United States',
        }
      : undefined,
    notes: c.notes || '',
    createdAt: c.createdAt ? c.createdAt.toISOString() : new Date().toISOString(),
    updatedAt: c.updatedAt ? c.updatedAt.toISOString() : new Date().toISOString(),
  };
}

export async function upsertCustomer(userId: string, customer: Customer) {
  const existing = await db.select().from(customers).where(eq(customers.id, customer.id)).limit(1);

  const siteAddressStr =
    typeof customer.siteAddress === 'string'
      ? customer.siteAddress
      : customer.siteAddress?.street || '';

  const payload = {
    id: customer.id,
    userId,
    name: customer.name,
    email: customer.email,
    phone: customer.phone || '',
    companyName: customer.companyName || '',
    billingStreet: customer.billingAddress?.street || '',
    billingCity: customer.billingAddress?.city || '',
    billingState: customer.billingAddress?.state || '',
    billingPostal: customer.billingAddress?.postalCode || '',
    siteAddress: siteAddressStr,
    notes: customer.notes || '',
    updatedAt: new Date(),
  };

  if (existing.length > 0) {
    await db.update(customers).set(payload).where(eq(customers.id, customer.id));
  } else {
    await db.insert(customers).values(payload);
  }
  return customer;
}

export async function deleteCustomer(id: string): Promise<boolean> {
  const res = await db.delete(customers).where(eq(customers.id, id)).returning({ id: customers.id });
  return res.length > 0;
}

/**
 * Catalogue Items Queries
 */
export async function getCatalogueItems(userId?: string): Promise<CatalogueItem[]> {
  const rows = userId
    ? await db
        .select()
        .from(catalogueItems)
        .where(eq(catalogueItems.userId, userId))
        .orderBy(asc(catalogueItems.code))
    : await db.select().from(catalogueItems).orderBy(asc(catalogueItems.code));

  return rows.map((item) => ({
    id: item.id,
    code: item.code,
    name: item.name,
    description: item.description,
    category: item.category,
    unit: item.unit,
    unitPrice: item.unitPrice,
    currency: item.currency,
    taxCategory: 'standard',
    isActive: true,
    createdAt: item.createdAt ? item.createdAt.toISOString() : new Date().toISOString(),
  }));
}

export async function upsertCatalogueItem(userId: string, item: CatalogueItem) {
  const existing = await db
    .select()
    .from(catalogueItems)
    .where(eq(catalogueItems.id, item.id))
    .limit(1);
  const payload = {
    id: item.id,
    userId,
    code: item.code || `SKU-${Date.now().toString().slice(-4)}`,
    name: item.name,
    description: item.description || '',
    category: item.category || 'General Works',
    unit: item.unit || 'item',
    unitPrice: Number(item.unitPrice) || 0,
    currency: item.currency || 'USD',
    isCustom: false,
    updatedAt: new Date(),
  };

  if (existing.length > 0) {
    await db.update(catalogueItems).set(payload).where(eq(catalogueItems.id, item.id));
  } else {
    await db.insert(catalogueItems).values(payload);
  }
  return item;
}

export async function bulkUpsertCatalogue(userId: string, items: CatalogueItem[]) {
  for (const item of items) {
    await upsertCatalogueItem(userId, item);
  }
  return items;
}

export async function deleteCatalogueItem(id: string): Promise<boolean> {
  const res = await db
    .delete(catalogueItems)
    .where(eq(catalogueItems.id, id))
    .returning({ id: catalogueItems.id });
  return res.length > 0;
}

/**
 * Quotes Queries (Full Round-Trip Fidelity + Public Share Token)
 */
export async function getQuotes(userId?: string): Promise<Quote[]> {
  const rows = await db.query.quotes.findMany({
    where: userId ? eq(quotes.userId, userId) : undefined,
    with: {
      lineItems: {
        orderBy: [asc(quoteLineItems.orderIndex)],
      },
      revisions: {
        orderBy: [desc(quoteRevisions.revisionNumber)],
      },
    },
    orderBy: [desc(quotes.createdAt)],
  });

  const formatted: Quote[] = [];
  for (const row of rows) {
    let publicToken = row.publicToken || '';
    if (!publicToken) {
      publicToken = generatePublicToken();
      await db.update(quotes).set({ publicToken }).where(eq(quotes.id, row.id)).catch(() => {});
    }
    formatted.push(formatQuoteToDomain({ ...row, publicToken }));
  }
  return formatted;
}

export async function getQuoteById(quoteId: string): Promise<Quote | null> {
  const row = await db.query.quotes.findFirst({
    where: eq(quotes.id, quoteId),
    with: {
      lineItems: {
        orderBy: [asc(quoteLineItems.orderIndex)],
      },
      revisions: {
        orderBy: [desc(quoteRevisions.revisionNumber)],
      },
    },
  });

  if (!row) return null;
  let publicToken = row.publicToken || '';
  if (!publicToken) {
    publicToken = generatePublicToken();
    await db.update(quotes).set({ publicToken }).where(eq(quotes.id, row.id)).catch(() => {});
  }
  return formatQuoteToDomain({ ...row, publicToken });
}

export async function getQuoteByPublicToken(token: string): Promise<Quote | null> {
  if (!token || token.length < 12) return null;
  const row = await db.query.quotes.findFirst({
    where: eq(quotes.publicToken, token),
    with: {
      lineItems: {
        orderBy: [asc(quoteLineItems.orderIndex)],
      },
      revisions: {
        orderBy: [desc(quoteRevisions.revisionNumber)],
      },
    },
  });
  return row ? formatQuoteToDomain(row) : null;
}

export async function upsertQuote(userId: string, quote: Quote): Promise<Quote> {
  const existing = await db.select().from(quotes).where(eq(quotes.id, quote.id)).limit(1);
  const publicToken = quote.publicToken || existing[0]?.publicToken || generatePublicToken();

  const taxRate =
    quote.subtotal > 0 ? Number(((quote.taxTotal / quote.subtotal) * 100).toFixed(2)) : 0;

  const quoteData = {
    id: quote.id,
    userId,
    customerId: quote.customerId || '',
    quoteNumber: quote.quoteNumber,
    publicToken,
    title: quote.title,
    scopeSummary: quote.scopeSummary || '',
    introduction: quote.introduction || '',
    currency: quote.currency || 'USD',
    subtotal: Number(quote.subtotal) || 0,
    discountTotal: Number(quote.discountTotal) || 0,
    taxRate,
    taxAmount: Number(quote.taxTotal) || 0,
    grandTotal: Number(quote.grandTotal) || 0,
    depositPercent: Number(quote.depositPercent) || 0,
    depositAmount: Number(quote.depositAmount) || 0,
    paymentTerms: quote.paymentTerms || '',
    validityDays: 30,
    issueDate: quote.issueDate || new Date().toISOString().split('T')[0],
    validUntil: quote.validUntil || new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
    exclusions: quote.exclusions || '',
    footerNotes: quote.notes || '',
    status: quote.status || 'draft',
    currentRevision: quote.currentRevision || 1,
    deliveryStatus: quote.deliveryStatus || 'not_sent',
    n8nQuoteId: quote.n8nQuoteId ? String(quote.n8nQuoteId) : '',
    createdById: quote.createdById || userId,
    createdByName: quote.createdByName || 'Authorized Estimator',
    approvalHistoryJson: quote.approvalHistory || [],
    changeRequestsJson: quote.changeRequests || [],
    deliveryHistoryJson: quote.deliveryHistory || [],
    customerResponseJson: quote.customerResponse || null,
    flagsJson: quote.flags || null,
    unmatchedItemsJson: quote.unmatchedItems || [],
    updatedAt: new Date(),
  };

  if (existing.length > 0) {
    await db.update(quotes).set(quoteData).where(eq(quotes.id, quote.id));
  } else {
    await db.insert(quotes).values(quoteData);
  }

  // Replace line items cleanly with full field fidelity
  await db.delete(quoteLineItems).where(eq(quoteLineItems.quoteId, quote.id));

  if (quote.lineItems && quote.lineItems.length > 0) {
    const itemsToInsert = quote.lineItems.map((li, idx) => ({
      id: li.id || `li_${quote.id}_${idx}_${Date.now()}`,
      quoteId: quote.id,
      catalogueItemId: li.catalogueItemId || '',
      code: li.category || '',
      name: li.name,
      description: li.description || '',
      quantity: Number(li.quantity) || 1,
      unit: li.unit || 'item',
      unitPrice: Number(li.unitPrice) || 0,
      discountPercent: Number(li.discountPercent) || 0,
      taxRate: Number(li.taxRate ?? taxRate) || 0,
      taxCategory: li.taxCategory || 'standard',
      subtotal: Number(
        (
          (Number(li.quantity) || 1) *
          (Number(li.unitPrice) || 0) *
          (1 - (Number(li.discountPercent) || 0) / 100)
        ).toFixed(2)
      ),
      isCustom: Boolean(li.isCustom),
      isAssumedQuantity: Boolean(li.isAssumedQuantity),
      isPriceRequired: Boolean(li.isPriceRequired || Number(li.unitPrice) === 0),
      notes: li.notes || '',
      category: li.category || '',
      orderIndex: idx,
    }));
    await db.insert(quoteLineItems).values(itemsToInsert);
  }

  // Sync revision snapshots
  if (quote.revisions && quote.revisions.length > 0) {
    for (const rev of quote.revisions) {
      const existingRev = await db
        .select()
        .from(quoteRevisions)
        .where(
          and(
            eq(quoteRevisions.quoteId, quote.id),
            eq(quoteRevisions.revisionNumber, rev.revisionNumber)
          )
        )
        .limit(1);

      if (existingRev.length === 0) {
        await db.insert(quoteRevisions).values({
          quoteId: quote.id,
          revisionNumber: rev.revisionNumber,
          snapshotData: rev as any,
          changeSummary: rev.changeSummary || `Revision ${rev.revisionNumber}`,
          createdBy: rev.createdBy || userId,
          createdByName: rev.createdByName || 'System',
        });
      }
    }
  }

  return { ...quote, publicToken };
}

export async function deleteQuote(quoteId: string): Promise<boolean> {
  const res = await db.delete(quotes).where(eq(quotes.id, quoteId)).returning({ id: quotes.id });
  return res.length > 0;
}

export async function recordPublicQuoteDecision(
  token: string,
  decision: 'accepted' | 'declined',
  note: string,
  clientName?: string
): Promise<Quote | null> {
  const quote = await getQuoteByPublicToken(token);
  if (!quote) return null;

  const now = new Date().toISOString();
  const updatedResponse = {
    status: decision,
    recordedAt: now,
    recordedBy: clientName || 'Client Portal',
    note: note || '',
  };

  await db
    .update(quotes)
    .set({
      status: decision,
      customerResponseJson: updatedResponse,
      updatedAt: new Date(),
    })
    .where(eq(quotes.id, quote.id));

  await insertActivityLog({
    id: `act_pub_${Date.now()}`,
    quoteId: quote.id,
    customerId: quote.customerId,
    type: decision === 'accepted' ? 'customer_accepted' : 'customer_declined',
    title:
      decision === 'accepted'
        ? `Quotation ${quote.quoteNumber} Accepted via Client Portal`
        : `Quotation ${quote.quoteNumber} Declined via Client Portal`,
    description: note
      ? `Client feedback: "${note}"`
      : `Client marked ${quote.quoteNumber} as ${decision.toUpperCase()} via public share link.`,
    performedBy: 'client_portal',
    performedByName: clientName || 'Client',
    timestamp: now,
  });

  return getQuoteById(quote.id);
}

function formatQuoteToDomain(row: any): Quote {
  const mappedLineItems = (row.lineItems || []).map((li: any) => ({
    id: li.id,
    catalogueItemId: li.catalogueItemId || undefined,
    name: li.name,
    description: li.description || '',
    quantity: Number(li.quantity) || 1,
    unit: li.unit || 'item',
    unitPrice: Number(li.unitPrice) || 0,
    discountPercent: Number(li.discountPercent) || 0,
    taxRate: li.taxRate !== undefined && li.taxRate !== null ? Number(li.taxRate) : Number(row.taxRate || 0),
    taxCategory: (li.taxCategory || 'standard') as any,
    isCustom: Boolean(li.isCustom),
    isAssumedQuantity: Boolean(li.isAssumedQuantity),
    isPriceRequired: Boolean(li.isPriceRequired || Number(li.unitPrice) === 0),
    notes: li.notes || undefined,
    category: li.category || li.code || undefined,
  }));

  const savedFlags = row.flagsJson && typeof row.flagsJson === 'object' ? row.flagsJson : null;

  return {
    id: row.id,
    quoteNumber: row.quoteNumber,
    publicToken: row.publicToken || '',
    title: row.title,
    customerId: row.customerId,
    currency: row.currency || 'USD',
    currentRevision: row.currentRevision || 1,
    status: (row.status || 'draft') as any,
    deliveryStatus: (row.deliveryStatus || 'not_sent') as any,
    createdById: row.createdById || row.userId || 'usr_owner_01',
    createdByName: row.createdByName || 'Authorized Estimator',
    createdAt: row.createdAt ? row.createdAt.toISOString() : new Date().toISOString(),
    updatedAt: row.updatedAt ? row.updatedAt.toISOString() : new Date().toISOString(),
    issueDate: row.issueDate,
    validUntil: row.validUntil,
    scopeSummary: row.scopeSummary || '',
    introduction: row.introduction || '',
    exclusions: row.exclusions || '',
    paymentTerms: row.paymentTerms || '',
    notes: row.footerNotes || '',
    lineItems: mappedLineItems,
    subtotal: Number(row.subtotal) || 0,
    discountTotal: Number(row.discountTotal) || 0,
    taxTotal: Number(row.taxAmount) || 0,
    grandTotal: Number(row.grandTotal) || 0,
    depositPercent: Number(row.depositPercent) || 0,
    depositAmount: Number(row.depositAmount) || 0,
    remainingBalance: Math.max(0, (Number(row.grandTotal) || 0) - (Number(row.depositAmount) || 0)),
    revisions: (row.revisions || []).map((r: any) => ({
      ...(r.snapshotData || {}),
      revisionNumber: r.revisionNumber,
      changeSummary: r.changeSummary || '',
      createdBy: r.createdBy || '',
      createdByName: r.createdByName || '',
      createdAt: r.createdAt ? r.createdAt.toISOString() : new Date().toISOString(),
    })),
    approvalHistory: Array.isArray(row.approvalHistoryJson) ? row.approvalHistoryJson : [],
    changeRequests: Array.isArray(row.changeRequestsJson) ? row.changeRequestsJson : [],
    deliveryHistory: Array.isArray(row.deliveryHistoryJson) ? row.deliveryHistoryJson : [],
    customerResponse: row.customerResponseJson || undefined,
    n8nQuoteId: row.n8nQuoteId || undefined,
    unmatchedItems: Array.isArray(row.unmatchedItemsJson) ? row.unmatchedItemsJson : [],
    flags: savedFlags || {
      missingPrices: mappedLineItems.some((l: any) => l.unitPrice <= 0 || l.isPriceRequired),
      unmatchedItems: mappedLineItems.some((l: any) => l.isCustom),
      assumedQuantities: mappedLineItems.some((l: any) => l.isAssumedQuantity),
      incompleteScope: !row.scopeSummary,
      invalidDates: false,
      missingEmail: false,
    },
  };
}

/**
 * Activity Logs Queries
 */
export async function getActivityLogs(limitCount = 60): Promise<ActivityEvent[]> {
  const rows = await db
    .select()
    .from(activityLogs)
    .orderBy(desc(activityLogs.timestamp))
    .limit(limitCount);

  return rows.map((a) => ({
    id: a.id,
    quoteId: a.quoteId || '',
    customerId: a.customerId || '',
    type: a.type as any,
    title: a.title,
    description: a.description,
    performedBy: a.performedBy || 'system',
    performedByName: a.performedByName || 'System',
    timestamp: a.timestamp ? a.timestamp.toISOString() : new Date().toISOString(),
    metadata: a.metadata as any,
  }));
}

export async function insertActivityLog(event: ActivityEvent) {
  await db
    .insert(activityLogs)
    .values({
      id: event.id || `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      quoteId: event.quoteId || '',
      customerId: event.customerId || '',
      type: event.type,
      title: event.title,
      description: event.description || '',
      performedBy: event.performedBy || 'system',
      performedByName: event.performedByName || 'System',
      metadata: event.metadata || {},
      timestamp: event.timestamp ? new Date(event.timestamp) : new Date(),
    })
    .onConflictDoNothing();
}

/**
 * N8N Webhook Event Logger
 */
export async function logN8nEvent(params: {
  quoteId?: string;
  direction: 'inbound' | 'outbound';
  eventType: string;
  payload: any;
  status?: 'pending' | 'processed' | 'failed';
  errorMessage?: string;
}) {
  await db.insert(n8nWebhookEvents).values({
    quoteId: params.quoteId || '',
    direction: params.direction,
    eventType: params.eventType,
    payload: params.payload,
    status: params.status || 'processed',
    errorMessage: params.errorMessage || '',
  });
}

/**
 * Commercial Invoices Queries (with Auto-Overdue Detection + Public Tokens)
 */
export async function getInvoices(userId?: string): Promise<Invoice[]> {
  const rows = await db.query.invoices.findMany({
    where: userId ? eq(invoices.userId, userId) : undefined,
    with: {
      lineItems: {
        orderBy: [asc(invoiceLineItems.orderIndex)],
      },
    },
    orderBy: [desc(invoices.createdAt)],
  });

  const formatted: Invoice[] = [];
  for (const row of rows) {
    let publicToken = row.publicToken || '';
    let status = row.status || 'draft';
    const balanceDue = Number(row.balanceDue) || 0;

    // Auto-transition unpaid sent/partial invoices past due date to 'overdue'
    const shouldFlipOverdue =
      (status === 'sent' || status === 'partially_paid') &&
      balanceDue > 0 &&
      isPastDueDate(row.dueDate);

    if (shouldFlipOverdue) {
      status = 'overdue';
    }
    if (!publicToken) {
      publicToken = generatePublicToken();
    }

    if (shouldFlipOverdue || !row.publicToken) {
      await db
        .update(invoices)
        .set({ status, publicToken })
        .where(eq(invoices.id, row.id))
        .catch(() => {});
    }

    formatted.push(formatInvoiceToDomain({ ...row, status, publicToken }));
  }

  return formatted;
}

export async function getInvoiceById(invoiceId: string): Promise<Invoice | null> {
  const row = await db.query.invoices.findFirst({
    where: eq(invoices.id, invoiceId),
    with: {
      lineItems: {
        orderBy: [asc(invoiceLineItems.orderIndex)],
      },
    },
  });
  if (!row) return null;

  let publicToken = row.publicToken || '';
  let status = row.status || 'draft';
  if ((status === 'sent' || status === 'partially_paid') && Number(row.balanceDue) > 0 && isPastDueDate(row.dueDate)) {
    status = 'overdue';
  }
  if (!publicToken) {
    publicToken = generatePublicToken();
  }
  if (status !== row.status || !row.publicToken) {
    await db
      .update(invoices)
      .set({ status, publicToken })
      .where(eq(invoices.id, row.id))
      .catch(() => {});
  }

  return formatInvoiceToDomain({ ...row, status, publicToken });
}

export async function getInvoiceByPublicToken(token: string): Promise<Invoice | null> {
  if (!token || token.length < 12) return null;
  const row = await db.query.invoices.findFirst({
    where: eq(invoices.publicToken, token),
    with: {
      lineItems: {
        orderBy: [asc(invoiceLineItems.orderIndex)],
      },
    },
  });
  return row ? formatInvoiceToDomain(row) : null;
}

export async function upsertInvoice(userId: string, invoice: Invoice): Promise<Invoice> {
  const existing = await db.select().from(invoices).where(eq(invoices.id, invoice.id)).limit(1);
  const publicToken = invoice.publicToken || existing[0]?.publicToken || generatePublicToken();

  let status = invoice.status || 'draft';
  if (
    (status === 'sent' || status === 'partially_paid') &&
    Number(invoice.balanceDue) > 0 &&
    isPastDueDate(invoice.dueDate)
  ) {
    status = 'overdue';
  }

  const invoiceData = {
    id: invoice.id,
    userId,
    customerId: invoice.customerId || '',
    quoteId: invoice.quoteId || '',
    quoteNumber: invoice.quoteNumber || '',
    invoiceNumber: invoice.invoiceNumber,
    publicToken,
    title: invoice.title,
    summary: invoice.summary || '',
    billingType: invoice.billingType || 'full',
    currency: invoice.currency || 'USD',
    subtotal: Number(invoice.subtotal) || 0,
    discountTotal: Number(invoice.discountTotal) || 0,
    taxRate: Number(invoice.taxRate) || 0,
    taxTotal: Number(invoice.taxTotal) || 0,
    grandTotal: Number(invoice.grandTotal) || 0,
    amountPaid: Number(invoice.amountPaid) || 0,
    balanceDue: Number(invoice.balanceDue) ?? Number(invoice.grandTotal) ?? 0,
    paymentTerms: invoice.paymentTerms || 'Net 14 days via ACH or wire transfer.',
    bankDetails: invoice.bankDetails || '',
    notes: invoice.notes || '',
    issueDate: invoice.issueDate || new Date().toISOString().split('T')[0],
    dueDate: invoice.dueDate || new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0],
    status,
    deliveryStatus: invoice.deliveryStatus || 'not_sent',
    approvedById: invoice.approvedById || '',
    approvedByName: invoice.approvedByName || '',
    approvedAt: invoice.approvedAt || '',
    sentAt: invoice.sentAt || '',
    recipientEmail: invoice.recipientEmail || '',
    reminderCount: Number(invoice.reminderCount) || 0,
    lastRemindedAt: invoice.lastRemindedAt || '',
    createdById: invoice.createdById || userId,
    createdByName: invoice.createdByName || 'Authorized Estimator',
    paymentsJson: invoice.payments || [],
    updatedAt: new Date(),
  };

  if (existing.length > 0) {
    await db.update(invoices).set(invoiceData).where(eq(invoices.id, invoice.id));
  } else {
    await db.insert(invoices).values(invoiceData);
  }

  await db.delete(invoiceLineItems).where(eq(invoiceLineItems.invoiceId, invoice.id));

  if (invoice.lineItems && invoice.lineItems.length > 0) {
    const itemsToInsert = invoice.lineItems.map((li, idx) => ({
      id: li.id || `inv_li_${invoice.id}_${idx}_${Date.now()}`,
      invoiceId: invoice.id,
      catalogueItemId: li.catalogueItemId || '',
      name: li.name,
      description: li.description || '',
      quantity: Number(li.quantity) || 1,
      unit: li.unit || 'unit',
      unitPrice: Number(li.unitPrice) || 0,
      taxRate: Number(li.taxRate) || 0,
      amount: Number(li.amount ?? (Number(li.quantity) || 1) * (Number(li.unitPrice) || 0)),
      orderIndex: idx,
    }));
    await db.insert(invoiceLineItems).values(itemsToInsert);
  }

  return { ...invoice, status, publicToken };
}

export async function deleteInvoice(invoiceId: string): Promise<boolean> {
  const res = await db
    .delete(invoices)
    .where(eq(invoices.id, invoiceId))
    .returning({ id: invoices.id });
  return res.length > 0;
}

export async function voidInvoice(invoiceId: string, performedByName: string): Promise<Invoice | null> {
  const existing = await getInvoiceById(invoiceId);
  if (!existing) return null;

  await db
    .update(invoices)
    .set({
      status: 'void',
      balanceDue: 0,
      updatedAt: new Date(),
    })
    .where(eq(invoices.id, invoiceId));

  await insertActivityLog({
    id: `act_void_${Date.now()}`,
    quoteId: existing.quoteId || '',
    customerId: existing.customerId,
    type: 'invoice_sent',
    title: `Invoice ${existing.invoiceNumber} Voided`,
    description: `Voided by ${performedByName}. Open balance cleared.`,
    performedBy: 'user',
    performedByName,
    timestamp: new Date().toISOString(),
  });

  return getInvoiceById(invoiceId);
}

function formatInvoiceToDomain(row: any): Invoice {
  return {
    id: row.id,
    invoiceNumber: row.invoiceNumber,
    publicToken: row.publicToken || '',
    quoteId: row.quoteId || undefined,
    quoteNumber: row.quoteNumber || undefined,
    customerId: row.customerId,
    title: row.title,
    summary: row.summary || '',
    billingType: (row.billingType || 'full') as any,
    currency: row.currency || 'USD',
    status: (row.status || 'draft') as any,
    deliveryStatus: (row.deliveryStatus || 'not_sent') as any,
    issueDate: row.issueDate,
    dueDate: row.dueDate,
    paymentTerms: row.paymentTerms || 'Net 14 days via ACH or wire transfer.',
    bankDetails: row.bankDetails || '',
    notes: row.notes || '',
    lineItems: (row.lineItems || []).map((li: any) => ({
      id: li.id,
      catalogueItemId: li.catalogueItemId || undefined,
      name: li.name,
      description: li.description || '',
      quantity: Number(li.quantity) || 1,
      unit: li.unit || 'unit',
      unitPrice: Number(li.unitPrice) || 0,
      taxRate: Number(li.taxRate) || 0,
      amount: Number(li.amount) || 0,
    })),
    subtotal: Number(row.subtotal) || 0,
    discountTotal: Number(row.discountTotal) || 0,
    taxRate: Number(row.taxRate) || 0,
    taxTotal: Number(row.taxTotal) || 0,
    grandTotal: Number(row.grandTotal) || 0,
    amountPaid: Number(row.amountPaid) || 0,
    balanceDue: Number(row.balanceDue) || 0,
    payments: Array.isArray(row.paymentsJson) ? row.paymentsJson : [],
    approvedById: row.approvedById || undefined,
    approvedByName: row.approvedByName || undefined,
    approvedAt: row.approvedAt || undefined,
    sentAt: row.sentAt || undefined,
    recipientEmail: row.recipientEmail || undefined,
    reminderCount: Number(row.reminderCount) || 0,
    lastRemindedAt: row.lastRemindedAt || undefined,
    createdById: row.createdById || row.userId || 'usr_owner_01',
    createdByName: row.createdByName || 'Authorized Estimator',
    createdAt: row.createdAt ? row.createdAt.toISOString() : new Date().toISOString(),
    updatedAt: row.updatedAt ? row.updatedAt.toISOString() : new Date().toISOString(),
  };
}
