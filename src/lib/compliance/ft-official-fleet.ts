/**
 * Official TGA Operation Cards & Company License Registry
 * Speciality Transport (النقل المتخصص) — FT International Services
 */

export const FT_OFFICIAL_COMPANY = {
  nameEn: 'FT International Services',
  nameAr: 'شركة اف تي انترناشونال سيرفيسز',
  crNumber: '7054629014',
  tgaLicenseNumber: '35/00009764',
  tgaLicenseCity: 'Nufi / نفي',
  tgaLicenseIssueDate: '2026-11-05',
  tgaLicenseExpiryDate: '2029-11-05',
  activityEn: 'Speciality Transport',
  activityAr: 'النقل المتخصص',
} as const;

export interface OfficialFleetVehicle {
  plateNumberEn: string;
  plateNumberAr: string;
  makerEn: string;
  makerAr: string;
  modelName: string;
  modelYear: number;
  vehicleModel: string;
  vehicleColor: string;
  vehicleColorAr: string;
  vehicleColorEn: string;
  operatingCardNumber: string;
  operatingCardIssueDate: string;
  operatingCardExpiryDate: string;
  tgaLicenseNumber: string;
  tgaLicenseCity: string;
  plateType: string;
  vehicleType: 'H1_VAN';
  seatCapacity: number;
  chassisNumber: string;
  sequenceNumber: string;
}

export const FT_OFFICIAL_VEHICLES: ReadonlyArray<OfficialFleetVehicle> = [
  {
    plateNumberEn: '2670-NTA',
    plateNumberAr: '٢٦٧٠ أ ط ن',
    makerEn: 'Hyundai',
    makerAr: 'هيونداي',
    modelName: 'STARIA',
    modelYear: 2022,
    vehicleModel: 'Hyundai STARIA 2022',
    vehicleColor: 'رمادي (Grey)',
    vehicleColorAr: 'رمادي',
    vehicleColorEn: 'Grey',
    operatingCardNumber: '35-00065886',
    operatingCardIssueDate: '2026-11-05',
    operatingCardExpiryDate: '2027-11-07',
    tgaLicenseNumber: FT_OFFICIAL_COMPANY.tgaLicenseNumber,
    tgaLicenseCity: FT_OFFICIAL_COMPANY.tgaLicenseCity,
    plateType: 'PUBLIC_TRANSPORT',
    vehicleType: 'H1_VAN',
    seatCapacity: 9,
    chassisNumber: 'KMHSTARIA00002670',
    sequenceNumber: '1000267002',
  },
  {
    plateNumberEn: '3957-ATA',
    plateNumberAr: '٣٩٥٧ أ ط أ',
    makerEn: 'Hyundai',
    makerAr: 'هيونداي',
    modelName: 'STARIA',
    modelYear: 2022,
    vehicleModel: 'Hyundai STARIA 2022',
    vehicleColor: 'اسود (Black)',
    vehicleColorAr: 'اسود',
    vehicleColorEn: 'Black',
    operatingCardNumber: '35-00065885',
    operatingCardIssueDate: '2026-11-05',
    operatingCardExpiryDate: '2027-11-07',
    tgaLicenseNumber: FT_OFFICIAL_COMPANY.tgaLicenseNumber,
    tgaLicenseCity: FT_OFFICIAL_COMPANY.tgaLicenseCity,
    plateType: 'PUBLIC_TRANSPORT',
    vehicleType: 'H1_VAN',
    seatCapacity: 9,
    chassisNumber: 'KMHSTARIA00003957',
    sequenceNumber: '1000395703',
  },
  {
    plateNumberEn: '6677-KDA',
    plateNumberAr: '٦٦٧٧ أ د ك',
    makerEn: 'Hyundai',
    makerAr: 'هيونداي',
    modelName: 'STARIA',
    modelYear: 2022,
    vehicleModel: 'Hyundai STARIA 2022',
    vehicleColor: 'اسود (Black)',
    vehicleColorAr: 'اسود',
    vehicleColorEn: 'Black',
    operatingCardNumber: '35-00065884',
    operatingCardIssueDate: '2026-11-05',
    operatingCardExpiryDate: '2027-11-07',
    tgaLicenseNumber: FT_OFFICIAL_COMPANY.tgaLicenseNumber,
    tgaLicenseCity: FT_OFFICIAL_COMPANY.tgaLicenseCity,
    plateType: 'PUBLIC_TRANSPORT',
    vehicleType: 'H1_VAN',
    seatCapacity: 9,
    chassisNumber: 'KMHSTARIA00006677',
    sequenceNumber: '1000667706',
  },
  {
    plateNumberEn: '8117-SXA',
    plateNumberAr: '٨١١٧ أ ص س',
    makerEn: 'Hyundai',
    makerAr: 'هيونداي',
    modelName: 'STARIA',
    modelYear: 2023,
    vehicleModel: 'Hyundai STARIA 2023',
    vehicleColor: 'رصاصي (Grey/Silver)',
    vehicleColorAr: 'رصاصي',
    vehicleColorEn: 'Grey/Silver',
    operatingCardNumber: '35-00065883',
    operatingCardIssueDate: '2026-11-05',
    operatingCardExpiryDate: '2027-11-07',
    tgaLicenseNumber: FT_OFFICIAL_COMPANY.tgaLicenseNumber,
    tgaLicenseCity: FT_OFFICIAL_COMPANY.tgaLicenseCity,
    plateType: 'PUBLIC_TRANSPORT',
    vehicleType: 'H1_VAN',
    seatCapacity: 9,
    chassisNumber: 'KMHSTARIA00008117',
    sequenceNumber: '1000811705',
  },
  {
    plateNumberEn: '6846-STA',
    plateNumberAr: '٦٨٤٦ أ ط س',
    makerEn: 'Hyundai',
    makerAr: 'هيونداي',
    modelName: 'STARIA',
    modelYear: 2022,
    vehicleModel: 'Hyundai STARIA 2022',
    vehicleColor: 'اسود (Black)',
    vehicleColorAr: 'اسود',
    vehicleColorEn: 'Black',
    operatingCardNumber: '35-00065882',
    operatingCardIssueDate: '2026-11-05',
    operatingCardExpiryDate: '2027-11-07',
    tgaLicenseNumber: FT_OFFICIAL_COMPANY.tgaLicenseNumber,
    tgaLicenseCity: FT_OFFICIAL_COMPANY.tgaLicenseCity,
    plateType: 'PUBLIC_TRANSPORT',
    vehicleType: 'H1_VAN',
    seatCapacity: 9,
    chassisNumber: 'KMHSTARIA00006846',
    sequenceNumber: '1000684604',
  },
  {
    plateNumberEn: '6845-STA',
    plateNumberAr: '٦٨٤٥ أ ط س',
    makerEn: 'Hyundai',
    makerAr: 'هيونداي',
    modelName: 'STARIA',
    modelYear: 2022,
    vehicleModel: 'Hyundai STARIA 2022',
    vehicleColor: 'اسود (Black)',
    vehicleColorAr: 'اسود',
    vehicleColorEn: 'Black',
    operatingCardNumber: '35-00065881',
    operatingCardIssueDate: '2026-11-05',
    operatingCardExpiryDate: '2027-11-07',
    tgaLicenseNumber: FT_OFFICIAL_COMPANY.tgaLicenseNumber,
    tgaLicenseCity: FT_OFFICIAL_COMPANY.tgaLicenseCity,
    plateType: 'PUBLIC_TRANSPORT',
    vehicleType: 'H1_VAN',
    seatCapacity: 9,
    chassisNumber: 'KMHSTARIA00006845',
    sequenceNumber: '1000684501',
  },
];
