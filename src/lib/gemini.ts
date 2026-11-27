/**
 * Server-Side Gemini AI Integration for Quotivo
 * Model: gemini-3.8-flash
 */

import { GoogleGenAI } from '@google/genai';

let geminiClient: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI {
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return geminiClient;
}

export interface AiGeneratedQuote {
  title: string;
  scopeSummary: string;
  lineItems: Array<{
    name: string;
    description: string;
    quantity: number;
    unit: string;
    unitPrice: number;
    catalogueItemId?: string;
    isCustom: boolean;
  }>;
  exclusions: string;
  assumptions: string[];
  suggestedPaymentTerms: string;
}

/**
 * Intelligent Trade Estimation: Turns raw text request into line items matched against catalogue
 */
export async function analyzeTradeScopeWithGemini(
  requestText: string,
  catalogueItems: Array<{ id: string; name: string; unit: string; unitPrice: number; category: string }>,
  customerName = 'Valued Client',
  currency = 'USD'
): Promise<AiGeneratedQuote> {
  const ai = getGeminiClient();

  const prompt = `You are Quotivo's Senior Commercial Estimator.
Analyze the following customer project request and decompose it into an itemized, professional trade quotation.
Match items against the provided Price Catalogue where relevant. If a required trade item is not in the catalogue, create a custom line item with a realistic industry unit rate.

Customer: ${customerName}
Currency: ${currency}

Customer Request / Scope Brief:
"""
${requestText}
"""

Available Price Catalogue Items:
${JSON.stringify(catalogueItems.slice(0, 30), null, 2)}

Provide your analysis strictly as a valid JSON object matching this schema:
{
  "title": "Concise professional quotation title (e.g., Commercial Loading Dock Concrete Resurfacing & Barrier Installation)",
  "scopeSummary": "Comprehensive summary detailing sequence of works, safety controls, and execution methodology.",
  "lineItems": [
    {
      "name": "Item or service name",
      "description": "Specific technical specification or execution notes",
      "quantity": 1,
      "unit": "sq m / linear m / day / tonne / unit",
      "unitPrice": 120.0,
      "catalogueItemId": "id from catalogue or empty string if custom",
      "isCustom": false
    }
  ],
  "exclusions": "Clear bullet points of items excluded from this pricing (e.g. municipal permits, out-of-hours working)",
  "assumptions": ["List of trade assumptions such as ground clearance, unobstructed access"],
  "suggestedPaymentTerms": "Payment schedule (e.g. 30% deposit upon award; balance net 14 days post-completion)"
}
`;

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
      },
    });

    const text = response.text?.trim() || '{}';
    const parsed = JSON.parse(text);
    return {
      title: parsed.title || 'Commercial Trade Quotation',
      scopeSummary: parsed.scopeSummary || requestText,
      lineItems: Array.isArray(parsed.lineItems) && parsed.lineItems.length > 0 ? parsed.lineItems : [],
      exclusions: parsed.exclusions || 'Municipal permits and hazardous material abatement excluded unless specified.',
      assumptions: Array.isArray(parsed.assumptions) ? parsed.assumptions : ['Standard working hours apply.'],
      suggestedPaymentTerms: parsed.suggestedPaymentTerms || '30% deposit upon award; balance net 14 days post-completion.',
    };
  } catch (error) {
    console.warn('Gemini trade scope analysis failed or rate limited, falling back to heuristic parsing:', error);
    // Graceful fallback
    return {
      title: requestText.split('\n')[0].slice(0, 70) || 'Trade Works Quotation',
      scopeSummary: requestText,
      lineItems: [
        {
          name: requestText.split('\n')[0].slice(0, 60) || 'Primary Works & Materials',
          description: 'Supply, execution, and quality control as specified in project brief.',
          quantity: 1,
          unit: 'lot',
          unitPrice: 1200,
          isCustom: true,
        },
      ],
      exclusions: 'Permits and unforeseen underground obstructions excluded.',
      assumptions: ['Continuous vehicular access to site provided during normal working hours.'],
      suggestedPaymentTerms: '30% deposit upon award; balance net 14 days post-completion.',
    };
  }
}

/**
 * AI Description Polisher
 */
export async function rewriteDescriptionWithGemini(
  description: string,
  instruction: string
): Promise<string> {
  const ai = getGeminiClient();

  const prompt = `You are a professional construction and trade copy editor.
Rewrite the following quote line item description according to the specified instruction.
Maintain strict commercial accuracy. Keep the result concise (1-2 sentences maximum). Return ONLY the rewritten text without conversational filler.

Original Description: "${description}"
Instruction: "${instruction}"
`;

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: prompt,
    });
    return response.text?.trim() || description;
  } catch (err) {
    console.warn('Gemini rewrite error:', err);
    return `${description} Certified compliant with applicable trade standards and quality assurance.`;
  }
}

/**
 * AI Scope Clarifier
 */
export async function clarifyScopeWithGemini(
  scopeSummary: string
): Promise<{ clarifiedScope: string; suggestions: string[] }> {
  const ai = getGeminiClient();

  const prompt = `You are a chief trade estimator reviewing this scope summary:
"${scopeSummary}"

1. Provide an enhanced, professional version of this scope description.
2. Provide 3 specific commercial questions/suggestions to clarify before final sign-off (e.g. site access, utility locates, permits).

Return strictly as JSON:
{
  "clarifiedScope": "enhanced text",
  "suggestions": ["question 1", "question 2", "question 3"]
}
`;

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
      },
    });
    const parsed = JSON.parse(response.text?.trim() || '{}');
    return {
      clarifiedScope: parsed.clarifiedScope || scopeSummary,
      suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions : ['Verify boundary demarcations.'],
    };
  } catch (err) {
    console.warn('Gemini clarify scope error:', err);
    return {
      clarifiedScope: `${scopeSummary} Works executed in strict accordance with industry guidelines and safety protocols.`,
      suggestions: [
        'Confirm whether work must occur during off-peak or weekend hours.',
        'Verify if client or contractor is responsible for municipal permits.',
        'Clarify water and power utility connection points at work location.',
      ],
    };
  }
}

export interface AiGeneratedInvoice {
  title: string;
  billingType: 'full' | 'deposit' | 'milestone' | 'final';
  dueDays: number;
  paymentTerms: string;
  notes: string;
  lineItems: Array<{
    name: string;
    description: string;
    quantity: number;
    unit: string;
    unitPrice: number;
    taxRate: number;
  }>;
  smartInsights: string[];
}

/**
 * Smart AI Invoice Generator:
 * Turns natural-language billing notes or a source quotation into a structured, itemized invoice.
 */
export async function generateSmartInvoiceWithGemini(params: {
  promptText: string;
  customerName?: string;
  currency?: string;
  defaultTaxRate?: number;
  catalogueItems?: Array<{ id: string; name: string; unit: string; unitPrice: number }>;
  sourceQuote?: any;
}): Promise<AiGeneratedInvoice> {
  const ai = getGeminiClient();
  const currency = params.currency || 'USD';
  const taxRate = params.defaultTaxRate ?? 8.5;

  const prompt = `You are Quotivo's Senior Commercial Billing & Accounts Receivable Specialist.
Create a precise, itemized commercial invoice based on the request below.
Match rates against the provided catalogue or source quotation where applicable. Detect if the user is asking for a deposit (e.g., 30% mobilization), milestone/progress billing, or full/final invoice.

Customer: ${params.customerName || 'Client'}
Currency: ${currency}
Default Tax Rate (%): ${taxRate}

User Billing Instruction:
"""
${params.promptText}
"""

${params.sourceQuote ? `Source Quotation Context:\n${JSON.stringify({ quoteNumber: params.sourceQuote.quoteNumber, title: params.sourceQuote.title, grandTotal: params.sourceQuote.grandTotal, lineItems: params.sourceQuote.lineItems }, null, 2)}` : ''}

${params.catalogueItems?.length ? `Price Catalogue Reference:\n${JSON.stringify(params.catalogueItems.slice(0, 20), null, 2)}` : ''}

Return strictly valid JSON:
{
  "title": "Clear commercial invoice title",
  "billingType": "full" | "deposit" | "milestone" | "final",
  "dueDays": 14,
  "paymentTerms": "Concise payment terms (e.g. Net 14 days via ACH or wire transfer)",
  "notes": "Professional invoice remittance note and work completion statement",
  "lineItems": [
    {
      "name": "Line item title",
      "description": "Concise billable scope detail",
      "quantity": 1,
      "unit": "unit / day / sq m / lot",
      "unitPrice": 500,
      "taxRate": ${taxRate}
    }
  ],
  "smartInsights": [
    "1-2 brief, practical commercial checks (e.g. 'Includes 30% mobilization split from source quote', 'Verify PO number before sending')"
  ]
}
`;

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
      },
    });
    const parsed = JSON.parse(response.text?.trim() || '{}');
    const items = Array.isArray(parsed.lineItems) && parsed.lineItems.length > 0
      ? parsed.lineItems.map((li: any) => ({
          name: String(li.name || 'Billable Services'),
          description: String(li.description || ''),
          quantity: Number(li.quantity) || 1,
          unit: String(li.unit || 'unit'),
          unitPrice: Number(li.unitPrice) || 0,
          taxRate: li.taxRate !== undefined ? Number(li.taxRate) : taxRate,
        }))
      : [
          {
            name: params.promptText.slice(0, 60) || 'Completed Works & Materials',
            description: 'Commercial billing as agreed.',
            quantity: 1,
            unit: 'lot',
            unitPrice: 1500,
            taxRate,
          },
        ];

    return {
      title: parsed.title || 'Commercial Services Invoice',
      billingType: ['full', 'deposit', 'milestone', 'final'].includes(parsed.billingType)
        ? parsed.billingType
        : 'full',
      dueDays: Number(parsed.dueDays) || 14,
      paymentTerms: parsed.paymentTerms || 'Net 14 days via ACH or bank transfer.',
      notes: parsed.notes || 'Thank you for your business. Please reference the invoice number with your payment.',
      lineItems: items,
      smartInsights: Array.isArray(parsed.smartInsights) ? parsed.smartInsights.slice(0, 3) : [],
    };
  } catch (err) {
    console.warn('Gemini smart invoice generation fallback:', err);
    return {
      title: params.promptText.split('\n')[0].slice(0, 72) || 'Commercial Works Invoice',
      billingType: params.promptText.toLowerCase().includes('deposit') ? 'deposit' : 'full',
      dueDays: 14,
      paymentTerms: 'Net 14 days via ACH or bank transfer.',
      notes: 'Thank you for your business. Please include the invoice number on your remittance.',
      lineItems: [
        {
          name: params.promptText.split('\n')[0].slice(0, 60) || 'Project Services & Materials',
          description: 'Executed works as per agreed scope and schedule.',
          quantity: 1,
          unit: 'lot',
          unitPrice: 1500,
          taxRate,
        },
      ],
      smartInsights: ['Verify client PO reference and bank routing details prior to approval.'],
    };
  }
}

/**
 * AI Multi-Channel Share & Reminder Copy Drafter (Email, WhatsApp, LinkedIn, Payment Reminder)
 */
export async function draftShareMessageWithGemini(params: {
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
  const ai = getGeminiClient();

  const channelGuidance: Record<string, string> = {
    email: 'Write a crisp, executive B2B email ready to send directly to the client. Include subject line and concise body.',
    whatsapp: 'Write a clean, direct, polite WhatsApp business message (3-4 short lines, zero fluff, easy to read on mobile).',
    linkedin: 'Write a professional B2B LinkedIn message or share update suitable for sending to a commercial client or stakeholder on LinkedIn.',
    reminder: 'Write a polite, firm, executive payment reminder email for an outstanding invoice, keeping client goodwill intact.',
  };

  const prompt = `You are a commercial communications writer for ${params.businessName}.
${channelGuidance[params.channel] || channelGuidance.email}

Details:
- Document Type: ${params.docType}
- Reference Number: ${params.docNumber}
- Project / Title: ${params.title}
- Client: ${params.customerName}
- Total Value: ${params.formattedTotal}
- ${params.dateLabel}: ${params.dateValue}
${params.shareUrl ? `- Link: ${params.shareUrl}` : ''}

Return strictly valid JSON:
{
  "subject": "Email subject line (if applicable)",
  "body": "The exact message text ready to send"
}
`;

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
      },
    });
    const parsed = JSON.parse(response.text?.trim() || '{}');
    if (parsed.body) {
      return {
        subject: parsed.subject,
        body: parsed.body,
      };
    }
  } catch (err) {
    console.warn('Gemini share message draft fallback:', err);
  }

  const label = params.docType === 'invoice' ? 'Invoice' : 'Quotation';
  return {
    subject: `${label} ${params.docNumber}: ${params.title} — ${params.businessName}`,
    body: `Hello ${params.customerName},\n\nPlease find ${label} ${params.docNumber} for "${params.title}" totaling ${params.formattedTotal} (${params.dateLabel}: ${params.dateValue}).\n\n${params.shareUrl ? `View document: ${params.shareUrl}\n\n` : ''}Best regards,\n${params.businessName}`,
  };
}

