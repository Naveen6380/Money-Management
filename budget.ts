export const categories = ['Transportation', 'Food', 'Bills', 'Shopping', 'Other'] as const;
export type Category = string;
export type Expense = { id: string; amount: number; category: Category; note: string; date: string; paidTo?: string };
export type Plan = { income: number; budget: number; limits: Partial<Record<Category, number>> };
export type Goal = { id: string; name: string; target: number; saved: number; monthlyTarget?: number; deposits?: { month: string; amount: number }[] };
export type Borrowing = { id: string; lender: string; reason: string; amount: number; date: string };
export type Ledger = { plans: Record<string, Plan>; expenses: Expense[]; customCategories?: Category[]; categoryEmojis?: Record<string, string>; goals?: Goal[]; borrowings?: Borrowing[] };
export const emptyPlan: Plan = { income: 0, budget: 0, limits: {} };
export const emptyLedger: Ledger = { plans: {}, expenses: [] };

export function localDate(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map(value => String(value).padStart(2, '0')).join('-');
}

export function moveMonth(month: string, offset: number) {
  const [year, number] = month.split('-').map(Number);
  return localDate(new Date(year, number - 1 + offset, 1)).slice(0, 7);
}

export function parseMoney(value: string) {
  const normalized = value.trim();
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(normalized)) return null;
  const [rupees, paise = ''] = normalized.split('.');
  return Number(rupees) * 100 + Number(paise.padEnd(2, '0'));
}

export function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  return year >= 1900 && localDate(new Date(year, month - 1, day)) === value;
}
