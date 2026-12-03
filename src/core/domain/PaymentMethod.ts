export const PAYMENT_METHODS = ['CASH', 'UPI', 'BANK', 'CARD'] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
