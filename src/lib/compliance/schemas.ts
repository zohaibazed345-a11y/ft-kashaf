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
    vehicleType: z
      .enum(['BUS_49', 'COASTER_28', 'H1_VAN', 'GMC_VIP'])
      .default('BUS_49'),
    seatCapacity: z.coerce.number().int().min(4).max(70).default(49),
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
  tripType: z
    .enum([
      'AIRPORT_PICKUP',
      'MAKKAH_MADINAH',
      'ZIYARAH',
      'HARAM_SHUTTLE',
      'AIRPORT_DROPOFF',
    ])
    .default('AIRPORT_PICKUP'),
  umrahGroupName: z.string().trim().min(2, 'validation.required'),
  mutamerCount: z.coerce
    .number()
    .int()
    .min(1, 'validation.invalidMutamerCount')
    .max(70, 'validation.invalidMutamerCount'),
  groupNationality: z.string().trim().min(2, 'validation.nationalityRequired'),
  hotelName: z.string().trim().nullable().optional(),
  flightNumber: z.string().trim().nullable().optional(),
  nusukPermitNumber: z.string().trim().nullable().optional(),
  luggageCount: z.coerce.number().int().min(0).max(500).default(0),
  checkpointName: z.string().trim().nullable().optional(),
  // Legacy optional fields
  cargoDescriptionAr: z.string().trim().optional().default(''),
  cargoDescriptionEn: z.string().trim().nullable().optional(),
  totalWeightKg: z.coerce.number().min(0).max(120000).optional().default(0),
  sealNumber: z.string().trim().nullable().optional(),
});

export type DriverComplianceInput = z.infer<typeof driverComplianceSchema>;
export type VehicleComplianceInput = z.infer<typeof vehicleComplianceSchema>;
export type ManifestComplianceInput = z.infer<typeof manifestComplianceSchema>;
