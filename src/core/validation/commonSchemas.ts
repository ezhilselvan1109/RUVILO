import { z } from 'zod';
import { PAYMENT_METHODS } from '../domain/PaymentMethod';

export const uuidSchema = z.string().uuid('Expected canonical UUID string');
export const nonEmptyTrimmedSchema = z.string().trim().min(1, 'Value cannot be blank');
export const businessDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD local business date');
export const periodMonthSchema = z
  .string()
  .regex(/^\d{4}-\d{2}$/, 'Expected YYYY-MM period month');
export const paisePositiveSchema = z.number().int().positive();
export const paiseNonNegativeSchema = z.number().int().min(0);
export const paymentMethodSchema = z.enum(PAYMENT_METHODS);

export const tenantScopeSchema = z.object({
  ownerId: nonEmptyTrimmedSchema,
  businessId: nonEmptyTrimmedSchema,
});
