import {
  pgTable,
  uuid,
  varchar,
  text,
  numeric,
  integer,
  jsonb,
  date,
  timestamp,
  boolean,
} from 'drizzle-orm/pg-core';
import {
  relations,
  type InferSelectModel,
  type InferInsertModel,
} from 'drizzle-orm';

// Domain union types for strict TypeScript ergonomics
export type UserRole = 'ADMIN' | 'DRIVER';
export type VehicleStatus = 'ACTIVE' | 'MAINTENANCE' | 'INACTIVE';
export type VehicleCategory = 'BUS_49' | 'COASTER_28' | 'H1_VAN' | 'GMC_VIP';
export type UmrahTripType =
  | 'AIRPORT_PICKUP'
  | 'MAKKAH_MADINAH'
  | 'ZIYARAH'
  | 'HARAM_SHUTTLE'
  | 'AIRPORT_DROPOFF';
export type IdentityType = 'IQAMA' | 'NATIONAL_ID' | 'BORDER_NUMBER' | 'PASSPORT';
export type ManifestStatus =
  | 'DRAFT'
  | 'ISSUED'
  | 'IN_TRANSIT'
  | 'CHECKPOINT_PASSED'
  | 'COMPLETED'
  | 'CANCELLED';
export type AuditAction =
  | 'CREATED'
  | 'SIGNED'
  | 'SYNCED'
  | 'CHECKPOINT_SCANNED';
export type TrackingStatus = 'MOVING' | 'IDLE' | 'OFFLINE';
export type LocationSourceMode = 'REALTIME' | 'OFFLINE_SYNC';

export interface InspectionChecklist {
  inspFuelGauge: boolean;
  inspTempGauge: boolean;
  inspOilPressure: boolean;
  inspEngineLight: boolean;
  inspAbsLight: boolean;
  inspWarningLights: boolean;
  inspTires: boolean;
  inspHeadlights: boolean;
  inspSignals: boolean;
  inspGlassMirrors: boolean;
  inspNoLeaks: boolean;
  inspFireExtinguisher: boolean;
  inspWarningTriangle: boolean;
  inspFirstAid: boolean;
  inspHammer: boolean;
  inspSeatbelts: boolean;
}

export const DEFAULT_INSPECTION_CHECKLIST: InspectionChecklist = {
  inspFuelGauge: true,
  inspTempGauge: true,
  inspOilPressure: true,
  inspEngineLight: true,
  inspAbsLight: true,
  inspWarningLights: true,
  inspTires: true,
  inspHeadlights: true,
  inspSignals: true,
  inspGlassMirrors: true,
  inspNoLeaks: true,
  inspFireExtinguisher: true,
  inspWarningTriangle: true,
  inspFirstAid: true,
  inspHammer: true,
  inspSeatbelts: true,
};

// 1. Companies
export const companies = pgTable('companies', {
  id: uuid('id').defaultRandom().primaryKey(),
  nameAr: varchar('name_ar', { length: 255 }).notNull(),
  nameEn: varchar('name_en', { length: 255 }).notNull(),
  crNumber: varchar('cr_number', { length: 20 }).notNull().unique(),
  tgaLicenseNumber: varchar('tga_license_number', { length: 50 }).notNull().unique(),
  tgaLicenseCity: varchar('tga_license_city', { length: 80 }),
  tgaLicenseIssueDate: date('tga_license_issue_date'),
  tgaLicenseExpiryDate: date('tga_license_expiry_date'),
  logoUrl: text('logo_url'),
  officeAddress: text('office_address'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// 2. Vehicles (Umrah Buses, Coasters & VIP Fleet)
export const vehicles = pgTable('vehicles', {
  id: uuid('id').defaultRandom().primaryKey(),
  companyId: uuid('company_id')
    .notNull()
    .references(() => companies.id, { onDelete: 'cascade' }),
  plateNumberAr: varchar('plate_number_ar', { length: 20 }).notNull(),
  plateNumberEn: varchar('plate_number_en', { length: 20 }).notNull(),
  plateType: varchar('plate_type', { length: 30 }).notNull(),
  vehicleType: varchar('vehicle_type', { length: 30 }).default('BUS_49').notNull(),
  vehicleModel: varchar('vehicle_model', { length: 100 }),
  modelYear: integer('model_year'),
  vehicleColor: varchar('vehicle_color', { length: 60 }),
  operatingCardNumber: varchar('operating_card_number', { length: 80 }),
  operatingCardIssueDate: date('operating_card_issue_date'),
  operatingCardExpiryDate: date('operating_card_expiry_date'),
  seatCapacity: integer('seat_capacity').default(49).notNull(),
  chassisNumber: varchar('chassis_number', { length: 50 }).notNull().unique(),
  sequenceNumber: varchar('sequence_number', { length: 20 }).notNull(),
  status: varchar('status', { length: 20 }).default('ACTIVE').notNull(),
});

// 3. Drivers
export const drivers = pgTable('drivers', {
  id: uuid('id').defaultRandom().primaryKey(),
  companyId: uuid('company_id')
    .notNull()
    .references(() => companies.id, { onDelete: 'cascade' }),
  fullNameAr: varchar('full_name_ar', { length: 255 }).notNull(),
  fullNameEn: varchar('full_name_en', { length: 255 }).notNull(),
  identityType: varchar('identity_type', { length: 30 }).notNull(),
  identityNumber: varchar('identity_number', { length: 20 }).notNull().unique(),
  nationality: varchar('nationality', { length: 50 }).notNull(),
  mobileNumber: varchar('mobile_number', { length: 20 }).notNull(),
  licenseNumber: varchar('license_number', { length: 30 }).notNull(),
  licenseExpiryDate: date('license_expiry_date').notNull(),
  iqamaExpiryDate: date('iqama_expiry_date'),
  driverPin: varchar('driver_pin', { length: 20 }),
  driverCardNumber: varchar('driver_card_number', { length: 80 }),
  operatingCardNumber: varchar('operating_card_number', { length: 80 }),
  assignedVehicleId: uuid('assigned_vehicle_id').references(() => vehicles.id, {
    onDelete: 'set null',
  }),
  lastLat: numeric('last_lat', { precision: 10, scale: 7 }),
  lastLng: numeric('last_lng', { precision: 10, scale: 7 }),
  lastSpeedKmh: numeric('last_speed_kmh', { precision: 5, scale: 2 }),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  lastLocationAt: timestamp('last_location_at', { withTimezone: true }),
  gpsState: varchar('gps_state', { length: 30 }).default('ON').notNull(),
  locationOffSince: timestamp('location_off_since', { withTimezone: true }),
  trackingStatus: varchar('tracking_status', { length: 20 })
    .default('OFFLINE')
    .notNull(),
  membershipRateSar: integer('membership_rate_sar').default(50).notNull(),
  membershipExpiresAt: timestamp('membership_expires_at', { withTimezone: true }),
});

// 4. Manifests (Umrah Transport Kashaf)
export const manifests = pgTable('manifests', {
  id: uuid('id').defaultRandom().primaryKey(),
  manifestNumber: varchar('manifest_number', { length: 50 }).notNull().unique(),
  companyId: uuid('company_id')
    .notNull()
    .references(() => companies.id, { onDelete: 'cascade' }),
  driverId: uuid('driver_id')
    .notNull()
    .references(() => drivers.id, { onDelete: 'restrict' }),
  vehicleId: uuid('vehicle_id')
    .notNull()
    .references(() => vehicles.id, { onDelete: 'restrict' }),
  originCity: varchar('origin_city', { length: 100 }).notNull(),
  destinationCity: varchar('destination_city', { length: 100 }).notNull(),
  borderCrossing: varchar('border_crossing', { length: 100 }),
  // Umrah Transport & Pilgrim Group Fields
  tripType: varchar('trip_type', { length: 30 }).default('AIRPORT_PICKUP').notNull(),
  umrahGroupName: varchar('umrah_group_name', { length: 200 }),
  mutamerCount: integer('mutamer_count').default(0).notNull(),
  groupNationality: varchar('group_nationality', { length: 80 }),
  hotelName: varchar('hotel_name', { length: 200 }),
  flightNumber: varchar('flight_number', { length: 40 }),
  nusukPermitNumber: varchar('nusuk_permit_number', { length: 80 }),
  luggageCount: integer('luggage_count').default(0).notNull(),
  checkpointName: varchar('checkpoint_name', { length: 120 }),
  // Journey Manifest Database (Trips Sheet) Fields
  tripDate: varchar('trip_date', { length: 30 }),
  tripTime: varchar('trip_time', { length: 20 }),
  customerName: varchar('customer_name', { length: 200 }),
  operatingCardNumber: varchar('operating_card_number', { length: 80 }),
  driverCardNumber: varchar('driver_card_number', { length: 80 }),
  notes: text('notes'),
  manifestRequest: varchar('manifest_request', { length: 50 }).default('PENDING'),
  manifestStatus: varchar('manifest_status', { length: 50 }).default('PENDING'),
  manifestUrl: text('manifest_url'),
  inspectionChecklist: jsonb('inspection_checklist').$type<InspectionChecklist>(),
  // Legacy columns retained for backward compatibility
  cargoDescriptionAr: text('cargo_description_ar').default('').notNull(),
  cargoDescriptionEn: text('cargo_description_en'),
  totalWeightKg: numeric('total_weight_kg', { precision: 10, scale: 2 }).default('0').notNull(),
  sealNumber: varchar('seal_number', { length: 50 }),
  status: varchar('status', { length: 30 }).default('DRAFT').notNull(),
  sha256Hash: varchar('sha256_hash', { length: 64 }),
  pdfBlobUrl: text('pdf_blob_url'),
  signatureBlobUrl: text('signature_blob_url'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// 5. Audit Logs
export const auditLogs = pgTable('audit_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  manifestId: uuid('manifest_id')
    .notNull()
    .references(() => manifests.id, { onDelete: 'cascade' }),
  actorId: uuid('actor_id').notNull(),
  action: varchar('action', { length: 50 }).notNull(),
  ipAddress: varchar('ip_address', { length: 45 }),
  geoLocation: text('geo_location'),
  timestamp: timestamp('timestamp', { withTimezone: true }).defaultNow().notNull(),
});

// 6. App Users (Authentication & RBAC)
export const appUsers = pgTable('app_users', {
  id: uuid('id').defaultRandom().primaryKey(),
  companyId: uuid('company_id')
    .notNull()
    .references(() => companies.id, { onDelete: 'cascade' }),
  driverId: uuid('driver_id').references(() => drivers.id, {
    onDelete: 'set null',
  }),
  email: varchar('email', { length: 255 }).notNull().unique(),
  mobileNumber: varchar('mobile_number', { length: 20 }).notNull(),
  role: varchar('role', { length: 20 }).notNull(),
  passwordHash: text('password_hash').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// 7. Driver Locations (GPS Breadcrumbs & Live Telemetry)
export const driverLocations = pgTable('driver_locations', {
  id: uuid('id').defaultRandom().primaryKey(),
  driverId: uuid('driver_id')
    .notNull()
    .references(() => drivers.id, { onDelete: 'cascade' }),
  vehicleId: uuid('vehicle_id').references(() => vehicles.id, {
    onDelete: 'set null',
  }),
  manifestId: uuid('manifest_id').references(() => manifests.id, {
    onDelete: 'set null',
  }),
  latitude: numeric('latitude', { precision: 10, scale: 7 }).notNull(),
  longitude: numeric('longitude', { precision: 10, scale: 7 }).notNull(),
  speedKmh: numeric('speed_kmh', { precision: 5, scale: 2 }),
  heading: numeric('heading', { precision: 5, scale: 2 }),
  recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull(),
  sourceMode: varchar('source_mode', { length: 20 })
    .default('REALTIME')
    .notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// 9. Driver Sessions & Admin Login Approvals
export const driverSessions = pgTable('driver_sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  driverId: uuid('driver_id')
    .notNull()
    .references(() => drivers.id, { onDelete: 'cascade' }),
  companyId: uuid('company_id')
    .notNull()
    .references(() => companies.id, { onDelete: 'cascade' }),
  iqamaNumber: varchar('iqama_number', { length: 20 }).notNull(),
  status: varchar('status', { length: 20 }).default('PENDING').notNull(), // PENDING | APPROVED | REJECTED | CLOSED
  deviceId: varchar('device_id', { length: 120 }),
  deviceInfo: text('device_info'),
  requestedAt: timestamp('requested_at', { withTimezone: true }).defaultNow().notNull(),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  closedAt: timestamp('closed_at', { withTimezone: true }),
});

// 8. Manifest Passengers (Passengers Sheet — up to 45 passengers per trip)
export const manifestPassengers = pgTable('manifest_passengers', {
  id: uuid('id').defaultRandom().primaryKey(),
  manifestId: uuid('manifest_id')
    .notNull()
    .references(() => manifests.id, { onDelete: 'cascade' }),
  fullName: varchar('full_name', { length: 200 }).notNull(),
  passportNo: varchar('passport_no', { length: 50 }).notNull(),
  nationality: varchar('nationality', { length: 80 }).notNull(),
  visaType: varchar('visa_type', { length: 60 }).default('UMRAH').notNull(),
  sortOrder: integer('sort_order').default(1).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Drizzle Relations
export const companiesRelations = relations(companies, ({ many }) => ({
  vehicles: many(vehicles),
  drivers: many(drivers),
  manifests: many(manifests),
  users: many(appUsers),
}));

export const vehiclesRelations = relations(vehicles, ({ one, many }) => ({
  company: one(companies, {
    fields: [vehicles.companyId],
    references: [companies.id],
  }),
  manifests: many(manifests),
}));

export const driversRelations = relations(drivers, ({ one, many }) => ({
  company: one(companies, {
    fields: [drivers.companyId],
    references: [companies.id],
  }),
  manifests: many(manifests),
}));

export const manifestsRelations = relations(manifests, ({ one, many }) => ({
  company: one(companies, {
    fields: [manifests.companyId],
    references: [companies.id],
  }),
  driver: one(drivers, {
    fields: [manifests.driverId],
    references: [drivers.id],
  }),
  vehicle: one(vehicles, {
    fields: [manifests.vehicleId],
    references: [vehicles.id],
  }),
  auditLogs: many(auditLogs),
  passengers: many(manifestPassengers),
}));

export const manifestPassengersRelations = relations(
  manifestPassengers,
  ({ one }) => ({
    manifest: one(manifests, {
      fields: [manifestPassengers.manifestId],
      references: [manifests.id],
    }),
  })
);

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  manifest: one(manifests, {
    fields: [auditLogs.manifestId],
    references: [manifests.id],
  }),
}));

export const appUsersRelations = relations(appUsers, ({ one }) => ({
  company: one(companies, {
    fields: [appUsers.companyId],
    references: [companies.id],
  }),
  driver: one(drivers, {
    fields: [appUsers.driverId],
    references: [drivers.id],
  }),
}));

export const driverLocationsRelations = relations(driverLocations, ({ one }) => ({
  driver: one(drivers, {
    fields: [driverLocations.driverId],
    references: [drivers.id],
  }),
  vehicle: one(vehicles, {
    fields: [driverLocations.vehicleId],
    references: [vehicles.id],
  }),
  manifest: one(manifests, {
    fields: [driverLocations.manifestId],
    references: [manifests.id],
  }),
}));

// Exported Inferred Select & Insert Types
export type DriverLocation = InferSelectModel<typeof driverLocations>;
export type NewDriverLocation = InferInsertModel<typeof driverLocations>;
export type AppUser = InferSelectModel<typeof appUsers>;
export type NewAppUser = InferInsertModel<typeof appUsers>;
export type Company = InferSelectModel<typeof companies>;
export type NewCompany = InferInsertModel<typeof companies>;

export type Vehicle = InferSelectModel<typeof vehicles>;
export type NewVehicle = InferInsertModel<typeof vehicles>;

export type Driver = InferSelectModel<typeof drivers>;
export type NewDriver = InferInsertModel<typeof drivers>;

export type Manifest = InferSelectModel<typeof manifests>;
export type NewManifest = InferInsertModel<typeof manifests>;

export type AuditLog = InferSelectModel<typeof auditLogs>;
export type NewAuditLog = InferInsertModel<typeof auditLogs>;

export type ManifestPassenger = InferSelectModel<typeof manifestPassengers>;
export type NewManifestPassenger = InferInsertModel<typeof manifestPassengers>;
