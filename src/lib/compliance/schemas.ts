import { z } from 'zod';
import { validateSaudiIdentity } from './ksa-validators';
import {
  validateChassisVin,
  validateSaudiPlate,
  validateSaudiSequenceNumber,
} from './ksa-plates';

export const identityTypeSchema = z.enum([
  'NATIONAL_ID',
  'IQAMA',
  'BORDER_NUMBER',
  'PASSPORT',
]);

export const driverComplianceSchema = z
  .object({
    fullNameAr: z.string().trim().min(2, 'validation.required'),
    fullNameEn: z.string().trim().min(2, 'validation.required'),
    identityType: identityTypeSchema,
    identityNumber: z.string().trim().min(6, 'validation.required'),
    nationality: z.string().trim().min(2, 'validation.nationalityRequired'),
    mobileNumber: z
      .string()
      .trim()
      .regex(/^\+?[0-9]{9,15}$/, 'validation.invalidMobile'),
    licenseNumber: z.string().trim().min(4, 'validation.required'),
    licenseExpiryDate: z.string().trim().min(8, 'validation.required'),
    iqamaExpiryDate: z.string().trim().nullable().optional(),
  })
  .superRefine((data, ctx) => {
    const result = validateSaudiIdentity(
      data.identityType,
      data.identityNumber,
      data.nationality
    );
    if (!result.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['identityNumber'],
        message: result.errorKey ?? 'validation.required',
      });
    }
  });

export const vehicleComplianceSchema = z
  .object({
    plateNumberAr: z.string().trim().min(3, 'validation.invalidPlate'),
    plateNumberEn: z.string().trim().min(3, 'validation.invalidPlate'),
    plateType: z.string().trim().min(2, 'validation.required'),
    chassisNumber: z
      .string()
      .trim()
      .refine((val) => validateChassisVin(val), {
        message: 'validation.invalidVin',
      }),
    sequenceNumber: z
      .string()
      .trim()
      .refine((val) => validateSaudiSequenceNumber(val), {
        message: 'validation.invalidSequenceNumber',
      }),
    status: z.enum(['ACTIVE', 'MAINTENANCE', 'INACTIVE']).default('ACTIVE'),
  })
  .superRefine((data, ctx) => {
    const plateCheck = validateSaudiPlate(data.plateNumberEn, data.plateNumberAr);
    if (!plateCheck.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['plateNumberEn'],
        message: plateCheck.errorKey ?? 'validation.invalidPlate',
      });
    }
  });

export const manifestComplianceSchema = z.object({
  manifestNumber: z
    .string()
    .trim()
    .regex(/^KSH-\d{8}-\d{5}$/, 'validation.invalidManifestNumber'),
  driverId: z.string().uuid('validation.required'),
  vehicleId: z.string().uuid('validation.required'),
  originCity: z.string().trim().min(2, 'validation.required'),
  destinationCity: z.string().trim().min(2, 'validation.required'),
  borderCrossing: z.string().trim().nullable().optional(),
  cargoDescriptionAr: z.string().trim().min(3, 'validation.required'),
  cargoDescriptionEn: z.string().trim().nullable().optional(),
  totalWeightKg: z
    .number()
    .positive('validation.invalidWeight')
    .max(120000, 'validation.invalidWeight'),
  sealNumber: z.string().trim().nullable().optional(),
});

export type DriverComplianceInput = z.infer<typeof driverComplianceSchema>;
export type VehicleComplianceInput = z.infer<typeof vehicleComplianceSchema>;
export type ManifestComplianceInput = z.infer<typeof manifestComplianceSchema>;
