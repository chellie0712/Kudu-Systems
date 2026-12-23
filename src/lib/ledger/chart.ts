import type { LedgerType } from "@prisma/client";

// The starter chart of accounts for a South African service business (VAT vendor).
// Codes follow the usual SA layout: 1000s assets, 2000s liabilities, 3000s equity,
// 4000s income, 5000s cost of sales, 6000s+ expenses. Companies can rename, add and
// switch off accounts; the `system` ones are what the automatic postings use.

export type SystemKey =
  | "BANK"
  | "CASH"
  | "AR"
  | "VAT_INPUT"
  | "AP"
  | "CLAIMS"
  | "VAT_OUTPUT"
  | "OPENING"
  | "RETAINED"
  | "SALES_SERVICES"
  | "SALES_PRODUCTS"
  | "DISCOUNT"
  | "GENERAL_EXPENSE";

export type ChartRow = { code: string; name: string; type: LedgerType; system?: SystemKey; isBank?: boolean; category?: string; description?: string };

export const TYPE_LABELS: Record<LedgerType, string> = {
  ASSET: "Assets",
  LIABILITY: "Liabilities",
  EQUITY: "Equity",
  INCOME: "Income",
  EXPENSE: "Expenses",
};

/** Accounts whose normal balance is a debit. */
export const DEBIT_NORMAL: Record<LedgerType, boolean> = { ASSET: true, EXPENSE: true, LIABILITY: false, EQUITY: false, INCOME: false };

export const DEFAULT_CHART: ChartRow[] = [
  // Assets
  { code: "1000", name: "Bank – current account", type: "ASSET", system: "BANK", isBank: true, description: "Main business bank account. Payments received by EFT, card or debit order go here." },
  { code: "1010", name: "Cash on hand", type: "ASSET", system: "CASH", isBank: true, description: "Cash payments received and petty cash." },
  { code: "1100", name: "Trade debtors", type: "ASSET", system: "AR", description: "What customers owe on issued invoices." },
  { code: "1200", name: "Inventory", type: "ASSET" },
  { code: "1300", name: "VAT input", type: "ASSET", system: "VAT_INPUT", description: "VAT paid on purchases and expenses, claimed back from SARS." },
  { code: "1400", name: "Equipment and vehicles", type: "ASSET" },
  { code: "1410", name: "Accumulated depreciation", type: "ASSET" },
  { code: "1500", name: "Deposits and prepayments", type: "ASSET" },
  // Liabilities
  { code: "2000", name: "Trade creditors", type: "LIABILITY", system: "AP", description: "What the company owes suppliers." },
  { code: "2100", name: "Staff expense claims payable", type: "LIABILITY", system: "CLAIMS", description: "Approved staff claims not yet paid back." },
  { code: "2200", name: "VAT output", type: "LIABILITY", system: "VAT_OUTPUT", description: "VAT charged on invoices, owed to SARS." },
  { code: "2210", name: "VAT control (SARS)", type: "LIABILITY", description: "VAT201 settlements: move input and output VAT here when a return is filed, and pay SARS from it." },
  { code: "2300", name: "PAYE, UIF and SDL payable", type: "LIABILITY" },
  { code: "2400", name: "Income tax payable", type: "LIABILITY" },
  { code: "2500", name: "Loans", type: "LIABILITY" },
  { code: "2600", name: "Shareholder / member loan", type: "LIABILITY" },
  // Equity
  { code: "3000", name: "Share capital / members' contribution", type: "EQUITY" },
  { code: "3100", name: "Retained earnings", type: "EQUITY", system: "RETAINED", description: "Profit kept in the business from earlier years." },
  { code: "3200", name: "Opening balances", type: "EQUITY", system: "OPENING", description: "Balancing account for opening balances; should end at zero once they are all in." },
  { code: "3300", name: "Drawings", type: "EQUITY" },
  // Income
  { code: "4000", name: "Sales – services", type: "INCOME", system: "SALES_SERVICES" },
  { code: "4010", name: "Sales – products", type: "INCOME", system: "SALES_PRODUCTS" },
  { code: "4100", name: "Discount allowed", type: "INCOME", system: "DISCOUNT", description: "Invoice discounts (reduces sales)." },
  { code: "4200", name: "Interest received", type: "INCOME" },
  { code: "4900", name: "Other income", type: "INCOME" },
  // Cost of sales
  { code: "5000", name: "Chemicals and materials", type: "EXPENSE", category: "Chemicals & materials bought" },
  { code: "5100", name: "Subcontractors", type: "EXPENSE" },
  // Expenses
  { code: "6000", name: "Advertising", type: "EXPENSE", category: "Other advertising" },
  { code: "6010", name: "Bank charges", type: "EXPENSE", category: "Bank charges" },
  { code: "6020", name: "Fuel", type: "EXPENSE", category: "Fuel" },
  { code: "6030", name: "Vehicle costs", type: "EXPENSE", category: "Vehicle costs" },
  { code: "6040", name: "Insurance", type: "EXPENSE", category: "Insurance" },
  { code: "6050", name: "Rent and utilities", type: "EXPENSE", category: "Rent & utilities" },
  { code: "6060", name: "Salaries and wages", type: "EXPENSE", category: "Wages & salaries" },
  { code: "6070", name: "Telephone and internet", type: "EXPENSE", category: "Phone & internet" },
  { code: "6080", name: "Equipment and tools (small)", type: "EXPENSE", category: "Equipment" },
  { code: "6090", name: "Accounting and professional fees", type: "EXPENSE", category: "Professional fees" },
  { code: "6100", name: "Repairs and maintenance", type: "EXPENSE" },
  { code: "6110", name: "Stationery and printing", type: "EXPENSE" },
  { code: "6120", name: "Protective clothing", type: "EXPENSE" },
  { code: "6130", name: "Training", type: "EXPENSE" },
  { code: "6140", name: "Depreciation", type: "EXPENSE" },
  { code: "6150", name: "Interest paid", type: "EXPENSE" },
  { code: "6900", name: "General expenses", type: "EXPENSE", system: "GENERAL_EXPENSE", category: "Other", description: "Expenses whose category has no account of its own." },
];

/** Month names for the financial year-end picker. */
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** What made a journal. */
export const SOURCE_LABELS: Record<string, string> = {
  MANUAL: "Manual journal",
  OPENING: "Opening balances",
  REVERSAL: "Reversal",
  INVOICE: "Invoice",
  PAYMENT: "Payment received",
  EXPENSE: "Expense",
  CLAIM_PAID: "Claim paid back",
  BILL: "Supplier bill",
  SUPPLIER_PAYMENT: "Supplier payment",
  BANK: "Bank statement",
};
