export interface DefaultCategorySeed {
  readonly name: string;
  readonly systemCode: string | null;
}

export const DEFAULT_INCOME_CATEGORIES: readonly DefaultCategorySeed[] = [
  { name: 'Daily Counter Sales', systemCode: 'DAILY_SALES' },
  { name: 'Service Income', systemCode: 'SERVICE_INCOME' },
  { name: 'Wholesale & B2B', systemCode: 'WHOLESALE_INCOME' },
  { name: 'Other Income', systemCode: 'OTHER_INCOME' },
] as const;

export const DEFAULT_EXPENSE_CATEGORIES: readonly DefaultCategorySeed[] = [
  { name: 'Salary Payments', systemCode: 'SALARY_PAYMENTS' },
  { name: 'Rent & Lease', systemCode: 'RENT' },
  { name: 'Electricity & Utilities', systemCode: 'UTILITIES' },
  { name: 'Inventory & Purchases', systemCode: 'INVENTORY' },
  { name: 'Transport & Fuel', systemCode: 'TRANSPORT' },
  { name: 'Maintenance & Repairs', systemCode: 'MAINTENANCE' },
  { name: 'Internet & Telecom', systemCode: 'INTERNET' },
  { name: 'Miscellaneous Expense', systemCode: 'MISC_EXPENSE' },
] as const;

export const PROTECTED_EXPENSE_SYSTEM_CODES = new Set<string>(['SALARY_PAYMENTS']);
