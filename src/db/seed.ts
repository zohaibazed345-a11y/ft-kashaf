import { eq } from 'drizzle-orm';
import { db } from './index';
import { appUsers, companies, drivers, vehicles } from './schema';
import { hashPassword } from '@/lib/auth/session';
import {
  FT_OFFICIAL_COMPANY,
  FT_OFFICIAL_VEHICLES,
} from '@/lib/compliance/ft-official-fleet';

const FLEET_SEED_DRIVERS: ReadonlyArray<{
  pin: string | null;
  fullNameEn: string;
  fullNameAr: string;
  vehiclePlateEn: string;
  identityNumber: string;
  driverCardNumber?: string | null;
  licenseNumber: string;
  mobileNumber: string;
  email: string;
}> = [
  {
    pin: null,
    fullNameEn: 'Asif Khan Tanoli Abdul Hannan',
    fullNameAr: 'آصف خان تنولي عبدالمنان',
    vehiclePlateEn: '6845-STA',
    identityNumber: '2625590191',
    driverCardNumber: '2625590191',
    licenseNumber: 'DL-FT-0001',
    mobileNumber: '0535529206',
    email: 'driver1@ftinternational.sa',
  },
  {
    pin: '2',
    fullNameEn: 'Muhammad Asghar Sher Muhammad',
    fullNameAr: 'محمد أصغر شير محمد',
    vehiclePlateEn: '2670-NTA',
    identityNumber: '2594266401',
    driverCardNumber: '2594266401',
    licenseNumber: 'DL-FT-0002',
    mobileNumber: '0567429627',
    email: 'driver2@ftinternational.sa',
  },
  {
    pin: null,
    fullNameEn: 'Sheraz Kayani',
    fullNameAr: 'شيراز كياني',
    vehiclePlateEn: '3957-ATA',
    identityNumber: '2588729703',
    driverCardNumber: '2588729703',
    licenseNumber: 'DL-FT-0003',
    mobileNumber: '0590808893',
    email: 'driver3@ftinternational.sa',
  },
  {
    pin: null,
    fullNameEn: 'Muhammad Talha Abdullah',
    fullNameAr: 'محمد طلحة عبدالله',
    vehiclePlateEn: '6846-STA',
    identityNumber: '2549946610',
    driverCardNumber: '2549946610',
    licenseNumber: 'DL-FT-0004',
    mobileNumber: '0540649138',
    email: 'driver4@ftinternational.sa',
  },
  {
    pin: '5',
    fullNameEn: 'Jamshed Ahsan Muhammad Ahsan',
    fullNameAr: 'جمشيد أحسن محمد أحسن',
    vehiclePlateEn: '8117-SXA',
    identityNumber: '2550780056',
    driverCardNumber: '2550780056',
    licenseNumber: 'DL-FT-0005',
    mobileNumber: '0531216225',
    email: 'driver5@ftinternational.sa',
  },
  {
    pin: '6',
    fullNameEn: 'Zain Ul Abedin Muhammad Ahsan',
    fullNameAr: 'زين العابدين محمد احسان',
    vehiclePlateEn: '6677-KDA',
    identityNumber: '2602169514',
    driverCardNumber: '2602169514',
    licenseNumber: 'DL-FT-0006',
    mobileNumber: '0537617561',
    email: 'driver6@ftinternational.sa',
  },
];

/**
 * Operator & Fleet Bootstrap Script
 * Idempotently upserts FT International Services (CR 7054629014 / TGA 35/00009764),
 * the ADMIN account, all 6 official TGA Hyundai STARIA fleet vehicles, and the
 * fleet drivers mapped to their official Operation Cards.
 */
export async function bootstrapOperatorAccount(): Promise<void> {
  if (!process.env.POSTGRES_URL) {
    throw new Error(
      'POSTGRES_URL is not configured. Link Vercel Postgres before bootstrapping.'
    );
  }

  const requiredEnv = {
    companyNameAr:
      process.env.BOOTSTRAP_COMPANY_NAME_AR?.trim() || FT_OFFICIAL_COMPANY.nameAr,
    companyNameEn:
      process.env.BOOTSTRAP_COMPANY_NAME_EN?.trim() || FT_OFFICIAL_COMPANY.nameEn,
    crNumber:
      process.env.BOOTSTRAP_CR_NUMBER?.trim() || FT_OFFICIAL_COMPANY.crNumber,
    tgaLicenseNumber:
      process.env.BOOTSTRAP_TGA_LICENSE?.trim() ||
      FT_OFFICIAL_COMPANY.tgaLicenseNumber,
    adminEmail: process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase(),
    adminPassword: process.env.BOOTSTRAP_ADMIN_PASSWORD,
    adminMobile: process.env.BOOTSTRAP_ADMIN_MOBILE?.trim() ?? '+966500000000',
  };

  if (!requiredEnv.adminEmail || !requiredEnv.adminPassword) {
    throw new Error(
      'Missing required BOOTSTRAP_ADMIN_EMAIL or BOOTSTRAP_ADMIN_PASSWORD environment variables.'
    );
  }

  let [company] = await db
    .insert(companies)
    .values({
      nameAr: requiredEnv.companyNameAr,
      nameEn: requiredEnv.companyNameEn,
      crNumber: requiredEnv.crNumber,
      tgaLicenseNumber: requiredEnv.tgaLicenseNumber,
      tgaLicenseCity: FT_OFFICIAL_COMPANY.tgaLicenseCity,
      tgaLicenseIssueDate: FT_OFFICIAL_COMPANY.tgaLicenseIssueDate,
      tgaLicenseExpiryDate: FT_OFFICIAL_COMPANY.tgaLicenseExpiryDate,
    })
    .onConflictDoUpdate({
      target: companies.crNumber,
      set: {
        nameAr: requiredEnv.companyNameAr,
        nameEn: requiredEnv.companyNameEn,
        tgaLicenseNumber: requiredEnv.tgaLicenseNumber,
        tgaLicenseCity: FT_OFFICIAL_COMPANY.tgaLicenseCity,
        tgaLicenseIssueDate: FT_OFFICIAL_COMPANY.tgaLicenseIssueDate,
        tgaLicenseExpiryDate: FT_OFFICIAL_COMPANY.tgaLicenseExpiryDate,
      },
    })
    .returning({ id: companies.id });

  if (!company) {
    [company] = await db
      .select({ id: companies.id })
      .from(companies)
      .where(eq(companies.crNumber, requiredEnv.crNumber))
      .limit(1);
  }

  if (!company) {
    throw new Error('Unable to resolve operator company record.');
  }

  await db
    .insert(appUsers)
    .values({
      companyId: company.id,
      driverId: null,
      email: requiredEnv.adminEmail,
      mobileNumber: requiredEnv.adminMobile,
      role: 'ADMIN',
      passwordHash: hashPassword(requiredEnv.adminPassword),
      isActive: true,
    })
    .onConflictDoNothing();

  // 1. Idempotently upsert all 6 official TGA Operation Card vehicles
  const vehicleByPlate = new Map<
    string,
    { id: string; operatingCardNumber: string }
  >();

  for (const v of FT_OFFICIAL_VEHICLES) {
    await db
      .insert(vehicles)
      .values({
        companyId: company.id,
        plateNumberEn: v.plateNumberEn,
        plateNumberAr: v.plateNumberAr,
        plateType: v.plateType,
        vehicleType: v.vehicleType,
        vehicleModel: v.vehicleModel,
        modelYear: v.modelYear,
        vehicleColor: v.vehicleColor,
        operatingCardNumber: v.operatingCardNumber,
        operatingCardIssueDate: v.operatingCardIssueDate,
        operatingCardExpiryDate: v.operatingCardExpiryDate,
        seatCapacity: v.seatCapacity,
        chassisNumber: v.chassisNumber,
        sequenceNumber: v.sequenceNumber,
        status: 'ACTIVE',
      })
      .onConflictDoUpdate({
        target: vehicles.chassisNumber,
        set: {
          plateNumberEn: v.plateNumberEn,
          plateNumberAr: v.plateNumberAr,
          plateType: v.plateType,
          vehicleType: v.vehicleType,
          vehicleModel: v.vehicleModel,
          modelYear: v.modelYear,
          vehicleColor: v.vehicleColor,
          operatingCardNumber: v.operatingCardNumber,
          operatingCardIssueDate: v.operatingCardIssueDate,
          operatingCardExpiryDate: v.operatingCardExpiryDate,
          seatCapacity: v.seatCapacity,
          sequenceNumber: v.sequenceNumber,
          status: 'ACTIVE',
        },
      });

    const [savedVehicle] = await db
      .select({ id: vehicles.id })
      .from(vehicles)
      .where(eq(vehicles.chassisNumber, v.chassisNumber))
      .limit(1);

    if (savedVehicle) {
      vehicleByPlate.set(v.plateNumberEn, {
        id: savedVehicle.id,
        operatingCardNumber: v.operatingCardNumber,
      });
    }
  }

  // 2. Idempotently upsert the fleet drivers with matching official Operation Cards
  for (const item of FLEET_SEED_DRIVERS) {
    const assigned = vehicleByPlate.get(item.vehiclePlateEn);

    await db
      .insert(drivers)
      .values({
        companyId: company.id,
        fullNameEn: item.fullNameEn,
        fullNameAr: item.fullNameAr,
        identityType: 'IQAMA',
        identityNumber: item.identityNumber,
        nationality: 'Pakistan',
        mobileNumber: item.mobileNumber,
        licenseNumber: item.licenseNumber,
        licenseExpiryDate: '2028-12-31',
        iqamaExpiryDate: '2028-12-31',
        driverPin: item.pin,
        driverCardNumber: item.driverCardNumber ?? null,
        operatingCardNumber: assigned?.operatingCardNumber ?? null,
        assignedVehicleId: assigned?.id ?? null,
        trackingStatus: 'OFFLINE',
      })
      .onConflictDoUpdate({
        target: drivers.identityNumber,
        set: {
          fullNameEn: item.fullNameEn,
          fullNameAr: item.fullNameAr,
          mobileNumber: item.mobileNumber,
          licenseNumber: item.licenseNumber,
          driverPin: item.pin,
          driverCardNumber: item.driverCardNumber ?? null,
          operatingCardNumber: assigned?.operatingCardNumber ?? null,
          assignedVehicleId: assigned?.id ?? null,
        },
      });

    const [driver] = await db
      .select({ id: drivers.id })
      .from(drivers)
      .where(eq(drivers.identityNumber, item.identityNumber))
      .limit(1);

    if (driver) {
      await db
        .insert(appUsers)
        .values({
          companyId: company.id,
          driverId: driver.id,
          email: item.email,
          mobileNumber: item.mobileNumber,
          role: 'DRIVER',
          passwordHash: hashPassword(`FTDriver${item.pin ?? '0'}!`),
          isActive: true,
        })
        .onConflictDoUpdate({
          target: appUsers.email,
          set: {
            driverId: driver.id,
            mobileNumber: item.mobileNumber,
            isActive: true,
          },
        });
    }
  }

  console.log(
    `Operator company (${FT_OFFICIAL_COMPANY.tgaLicenseNumber}), ADMIN account, and ${FT_OFFICIAL_VEHICLES.length} official Hyundai STARIA vehicles bootstrapped cleanly.`
  );
}

const isDirectRun =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  process.argv[1].endsWith('seed.ts');

if (isDirectRun) {
  bootstrapOperatorAccount()
    .then(() => process.exit(0))
    .catch((err: unknown) => {
      console.error('Bootstrap failed:', err);
      process.exit(1);
    });
}
