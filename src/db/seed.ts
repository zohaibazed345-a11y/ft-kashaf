import { eq } from 'drizzle-orm';
import { db } from './index';
import { appUsers, companies, drivers, vehicles } from './schema';
import { hashPassword } from '@/lib/auth/session';

const FLEET_SEED_DRIVERS: ReadonlyArray<{
  pin: string | null;
  fullNameEn: string;
  fullNameAr: string;
  plateEn: string;
  plateAr: string;
  seatCapacity?: number;
  chassisNumber: string;
  sequenceNumber: string;
  identityNumber: string;
  driverCardNumber?: string | null;
  operatingCardNumber?: string | null;
  licenseNumber: string;
  mobileNumber: string;
  email: string;
}> = [
  {
    pin: null,
    fullNameEn: 'Asif Khan Tanoli Abdul Hannan',
    fullNameAr: 'آصف خان تنولي عبدالمنان',
    plateEn: '6845-STA',
    plateAr: '٦٨٤٥ أ ط س',
    chassisNumber: 'KMHSTARIA00006845',
    sequenceNumber: '1000684501',
    identityNumber: '2625590191',
    driverCardNumber: '2625590191',
    operatingCardNumber: '538241320',
    licenseNumber: 'DL-FT-0001',
    mobileNumber: '0535529206',
    email: 'driver1@ftinternational.sa',
  },
  {
    pin: '2',
    fullNameEn: 'Muhammad Asghar Sher Muhammad',
    fullNameAr: 'محمد أصغر شير محمد',
    plateEn: '2670-NTA',
    plateAr: '٢٦٧٠ أ ط ن',
    chassisNumber: 'KMHSTARIA00002670',
    sequenceNumber: '1000267002',
    identityNumber: '2594266401',
    driverCardNumber: '2594266401',
    operatingCardNumber: '240743320',
    licenseNumber: 'DL-FT-0002',
    mobileNumber: '0567429627',
    email: 'driver2@ftinternational.sa',
  },
  {
    pin: null,
    fullNameEn: 'Sheraz Kayani',
    fullNameAr: 'شيراز كياني',
    plateEn: '3957-ATA',
    plateAr: '٣٩٥٧ أ ط أ',
    chassisNumber: 'KMHSTARIA00003957',
    sequenceNumber: '1000395703',
    identityNumber: '2588729703',
    driverCardNumber: '2588729703',
    operatingCardNumber: '882355220',
    licenseNumber: 'DL-FT-0003',
    mobileNumber: '0590808893',
    email: 'driver3@ftinternational.sa',
  },
  {
    pin: null,
    fullNameEn: 'Muhammad Talha Abdullah',
    fullNameAr: 'محمد طلحة عبدالله',
    plateEn: '6846-STA',
    plateAr: '٦٨٤٦ أ ط س',
    chassisNumber: 'KMHSTARIA00006846',
    sequenceNumber: '1000684604',
    identityNumber: '2549946610',
    driverCardNumber: '2549946610',
    operatingCardNumber: '148241320',
    licenseNumber: 'DL-FT-0004',
    mobileNumber: '0540649138',
    email: 'driver4@ftinternational.sa',
  },
  {
    pin: '5',
    fullNameEn: 'Jamshed Ahsan Muhammad Ahsan',
    fullNameAr: 'جمشيد أحسن محمد أحسن',
    plateEn: 'SXA-8117',
    plateAr: '٨١١٧ أ ص س',
    chassisNumber: 'KMHSTARIA00008117',
    sequenceNumber: '1000811705',
    identityNumber: '2550780056',
    driverCardNumber: '2550780056',
    operatingCardNumber: null,
    licenseNumber: 'DL-FT-0005',
    mobileNumber: '0531216225',
    email: 'driver5@ftinternational.sa',
  },
  {
    pin: '6',
    fullNameEn: 'Zain Ul Abedin Muhammad Ahsan',
    fullNameAr: 'زين العابدين محمد احسان',
    plateEn: '7872-SXA',
    plateAr: '٧٨٧٢ أ ص س',
    seatCapacity: 11,
    chassisNumber: 'KMHYA811BNU044110',
    sequenceNumber: '116847120',
    identityNumber: '2602169514',
    driverCardNumber: '2602169514',
    operatingCardNumber: null,
    licenseNumber: 'DL-FT-0006',
    mobileNumber: '0537617561',
    email: 'driver6@ftinternational.sa',
  },
  {
    pin: '99',
    fullNameEn: 'Bilal Ahmed Tariq',
    fullNameAr: 'بلال أحمد طارق',
    plateEn: '9901-SXA',
    plateAr: '٩٩٠١ أ ص س',
    seatCapacity: 9,
    chassisNumber: 'KMHSTARIA00009901',
    sequenceNumber: '1000990199',
    identityNumber: '2699001122',
    driverCardNumber: '2699001122',
    operatingCardNumber: '990824130',
    licenseNumber: 'DL-FT-9901',
    mobileNumber: '0509901122',
    email: 'demo.driver@ftinternational.sa',
  },
];

/**
 * Operator & Fleet Bootstrap Script
 * Idempotently inserts the operator company, ADMIN account, and the 5 fleet
 * Hyundai Staria vehicles + PIN-enabled drivers from the Drivers sheet.
 */
export async function bootstrapOperatorAccount(): Promise<void> {
  if (!process.env.POSTGRES_URL) {
    throw new Error(
      'POSTGRES_URL is not configured. Link Vercel Postgres before bootstrapping.'
    );
  }

  const requiredEnv = {
    companyNameAr: process.env.BOOTSTRAP_COMPANY_NAME_AR?.trim(),
    companyNameEn: process.env.BOOTSTRAP_COMPANY_NAME_EN?.trim(),
    crNumber: process.env.BOOTSTRAP_CR_NUMBER?.trim(),
    tgaLicenseNumber: process.env.BOOTSTRAP_TGA_LICENSE?.trim(),
    adminEmail: process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase(),
    adminPassword: process.env.BOOTSTRAP_ADMIN_PASSWORD,
    adminMobile: process.env.BOOTSTRAP_ADMIN_MOBILE?.trim() ?? '+966500000000',
  };

  if (
    !requiredEnv.companyNameAr ||
    !requiredEnv.companyNameEn ||
    !requiredEnv.crNumber ||
    !requiredEnv.tgaLicenseNumber ||
    !requiredEnv.adminEmail ||
    !requiredEnv.adminPassword
  ) {
    throw new Error(
      'Missing required BOOTSTRAP_* environment variables. Set BOOTSTRAP_COMPANY_NAME_AR, BOOTSTRAP_COMPANY_NAME_EN, BOOTSTRAP_CR_NUMBER, BOOTSTRAP_TGA_LICENSE, BOOTSTRAP_ADMIN_EMAIL, and BOOTSTRAP_ADMIN_PASSWORD.'
    );
  }

  let [company] = await db
    .insert(companies)
    .values({
      nameAr: requiredEnv.companyNameAr,
      nameEn: requiredEnv.companyNameEn,
      crNumber: requiredEnv.crNumber,
      tgaLicenseNumber: requiredEnv.tgaLicenseNumber,
    })
    .onConflictDoNothing()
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

  // Idempotently upsert the 5 Hyundai Staria fleet vehicles & drivers
  for (const item of FLEET_SEED_DRIVERS) {
    await db
      .insert(vehicles)
      .values({
        companyId: company.id,
        plateNumberEn: item.plateEn,
        plateNumberAr: item.plateAr,
        plateType: 'PUBLIC_TRANSPORT',
        vehicleType: 'H1_VAN',
        vehicleModel: 'Hyundai Staria',
        operatingCardNumber: item.operatingCardNumber ?? null,
        seatCapacity: item.seatCapacity ?? 9,
        chassisNumber: item.chassisNumber,
        sequenceNumber: item.sequenceNumber,
        status: 'ACTIVE',
      })
      .onConflictDoUpdate({
        target: vehicles.chassisNumber,
        set: {
          plateNumberEn: item.plateEn,
          plateNumberAr: item.plateAr,
          vehicleModel: 'Hyundai Staria',
          operatingCardNumber: item.operatingCardNumber ?? null,
          seatCapacity: item.seatCapacity ?? 9,
          sequenceNumber: item.sequenceNumber,
          status: 'ACTIVE',
        },
      });

    const [vehicle] = await db
      .select({ id: vehicles.id })
      .from(vehicles)
      .where(eq(vehicles.chassisNumber, item.chassisNumber))
      .limit(1);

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
        operatingCardNumber: item.operatingCardNumber ?? null,
        assignedVehicleId: vehicle?.id ?? null,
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
          operatingCardNumber: item.operatingCardNumber ?? null,
          assignedVehicleId: vehicle?.id ?? null,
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
    'Operator company, ADMIN account, and 5 Hyundai Staria PIN drivers bootstrapped cleanly.'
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
