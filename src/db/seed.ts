import { db } from './index';
import { appUsers, companies } from './schema';
import { hashPassword } from '@/lib/auth/session';

/**
 * Operator Bootstrap Script (Zero Demo Data Policy)
 * Inserts ONLY real operator-configured initial company & admin credentials
 * when all required BOOTSTRAP_* environment variables are explicitly supplied.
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

  const [company] = await db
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
    console.log('Company already exists (CR/TGA conflict). Skipping bootstrap.');
    return;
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

  console.log('Operator company and initial ADMIN account bootstrapped cleanly.');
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
