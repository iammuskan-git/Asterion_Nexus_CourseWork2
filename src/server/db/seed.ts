import type {
  ClientProject,
  ClientSignature,
  EngineeringProcedure,
  EvidenceRecord,
  ProcedureStep,
  ToolEquipment,
  UserProfile,
} from '@shared/domain';
import { computeCanonicalHash, sha256Hex } from '../utils/crypto';
import type { PgDatabaseAdapter } from './neonPostgres';

export async function seedNeonPostgresDatabase(
  db: PgDatabaseAdapter
): Promise<void> {
  const existing = await db.query<{ cnt: string | number }>(
    'SELECT COUNT(*) AS cnt FROM users'
  );
  if (Number(existing.rows[0]?.cnt ?? 0) > 0) {
    return;
  }

  await db.withTransaction(async (tx) => {
    // Double-check inside transaction to avoid concurrent cold-start duplicate seeding
    const checkAgain = await tx.query<{ cnt: string | number }>(
      'SELECT COUNT(*) AS cnt FROM users'
    );
    if (Number(checkAgain.rows[0]?.cnt ?? 0) > 0) {
      return;
    }

    // 1. Seed Users across all 6 Personas & 5 Global Hubs (CW1 Table 1 & Table 2)
    const users: UserProfile[] = [
      {
        userId: 'usr-fe-aberdeen',
        legacyRefId: 'EMP-ABD-1042',
        fullName: 'Callum MacLeod',
        email: 'callum.macleod@asterion-nexus.io',
        role: 'FIELD_ENGINEER',
        homeHub: 'ABERDEEN',
        competencyTier: 'L4 Senior High-Torque & Subsea Wind Specialist',
        certName: 'DNV-ST-0126 / GWO High-Torque & Offshore Blade-Flange Cert',
        certValidFrom: '2025-01-15T00:00:00.000Z',
        certExpiryDate: '2028-08-30T23:59:59.000Z',
        verifiedByHR: true,
        clearanceTier: 'TIER_3_PROPRIETARY_QUARANTINE',
        permittedProjectIds: ['proj-northsea-14mw', 'proj-stavanger-arctic'],
      },
      {
        userId: 'usr-fe-houston',
        legacyRefId: 'EMP-HOU-2088',
        fullName: 'Mateo Alvarez',
        email: 'mateo.alvarez@asterion-nexus.io',
        role: 'FIELD_ENGINEER',
        homeHub: 'HOUSTON',
        competencyTier: 'L4 Deepwater BOP & High-Pressure Specialist',
        certName: 'API-RP-53 / BSEE Subsea Wellhead Torque Cert',
        certValidFrom: '2025-04-01T00:00:00.000Z',
        certExpiryDate: '2028-04-01T23:59:59.000Z',
        verifiedByHR: true,
        clearanceTier: 'TIER_3_PROPRIETARY_QUARANTINE',
        permittedProjectIds: ['proj-houston-bop', 'proj-northsea-14mw'],
      },
      {
        userId: 'usr-fe-expired',
        legacyRefId: 'EMP-ABD-1099',
        fullName: 'Rory Fraser (Cert Expired)',
        email: 'rory.fraser@asterion-nexus.io',
        role: 'FIELD_ENGINEER',
        homeHub: 'ABERDEEN',
        competencyTier: 'L2 Junior Offshore Technician',
        certName: 'GWO Basic Offshore Torque Cert (EXPIRED)',
        certValidFrom: '2023-02-01T00:00:00.000Z',
        certExpiryDate: '2026-02-01T00:00:00.000Z',
        verifiedByHR: true,
        clearanceTier: 'TIER_1_STANDARD',
        permittedProjectIds: ['proj-northsea-14mw'],
      },
      {
        userId: 'usr-pm-aberdeen',
        legacyRefId: 'EMP-ABD-3001',
        fullName: 'Fiona Campbell',
        email: 'fiona.campbell@asterion-nexus.io',
        role: 'PROJECT_MANAGER',
        homeHub: 'ABERDEEN',
        competencyTier: 'Principal Offshore Operations Manager',
        certName: 'APM / ISO-21502 Safety-Critical Resource Governance',
        certValidFrom: '2024-06-01T00:00:00.000Z',
        certExpiryDate: '2029-06-01T00:00:00.000Z',
        verifiedByHR: true,
        clearanceTier: 'TIER_3_PROPRIETARY_QUARANTINE',
        permittedProjectIds: [
          'proj-northsea-14mw',
          'proj-houston-bop',
          'proj-singapore-fpso',
          'proj-stavanger-arctic',
          'proj-perth-lng',
        ],
      },
      {
        userId: 'usr-ls-houston',
        legacyRefId: 'EMP-HOU-4010',
        fullName: 'Dr. Elena Vance',
        email: 'elena.vance@asterion-nexus.io',
        role: 'LEAD_SPECIALIST',
        homeHub: 'HOUSTON',
        competencyTier: 'Chief Structural Bolting & Pressure Integrity Fellow',
        certName: 'ASME PCC-1 / DNV Chartered Principal Authority',
        certValidFrom: '2024-01-01T00:00:00.000Z',
        certExpiryDate: '2030-01-01T00:00:00.000Z',
        verifiedByHR: true,
        clearanceTier: 'TIER_3_PROPRIETARY_QUARANTINE',
        permittedProjectIds: ['proj-northsea-14mw', 'proj-houston-bop'],
      },
      {
        userId: 'usr-aud-singapore',
        legacyRefId: 'EMP-SGP-5005',
        fullName: 'Priya Nair',
        email: 'priya.nair@asterion-nexus.io',
        role: 'AUDITOR',
        homeHub: 'SINGAPORE',
        competencyTier: 'Lead ISO 9001 & Cryptographic Compliance Auditor',
        certName: 'IRCA Lead Regulatory Forensic Auditor',
        certValidFrom: '2025-01-01T00:00:00.000Z',
        certExpiryDate: '2029-12-31T00:00:00.000Z',
        verifiedByHR: true,
        clearanceTier: 'TIER_2_CONFIDENTIAL',
        permittedProjectIds: [
          'proj-northsea-14mw',
          'proj-singapore-fpso',
          'proj-perth-lng',
        ],
      },
      {
        userId: 'usr-cli-northsea',
        legacyRefId: 'EXT-CLI-8801',
        fullName: 'Alistair Sterling',
        email: 'alistair.sterling@caledonia-offshore-client.co.uk',
        role: 'CLIENT_REP',
        homeHub: 'ABERDEEN',
        competencyTier: 'Client On-Site Commissioning Authority',
        certName: 'Caledonia Wind Array Witness & Sign-Off Mandate',
        certValidFrom: '2025-03-01T00:00:00.000Z',
        certExpiryDate: '2028-12-31T00:00:00.000Z',
        verifiedByHR: true,
        clearanceTier: 'TIER_3_PROPRIETARY_QUARANTINE',
        permittedProjectIds: ['proj-northsea-14mw'],
      },
      {
        userId: 'usr-dir-perth',
        legacyRefId: 'EMP-PER-9001',
        fullName: 'Marcus Sterling-Hayes',
        email: 'marcus.hayes@asterion-nexus.io',
        role: 'DIRECTOR',
        homeHub: 'PERTH',
        competencyTier: 'Global Director of Engineering Governance',
        certName: 'Executive Safety & Cross-Hub Knowledge Stewardship',
        certValidFrom: '2024-01-01T00:00:00.000Z',
        certExpiryDate: '2030-12-31T00:00:00.000Z',
        verifiedByHR: true,
        clearanceTier: 'TIER_1_STANDARD',
        permittedProjectIds: ['proj-perth-lng'],
      },
    ];

    for (const u of users) {
      await tx.query(
        `INSERT INTO users (
          user_id, legacy_ref_id, full_name, email, role, home_hub,
          competency_tier, cert_name, cert_valid_from, cert_expiry_date,
          verified_by_hr, clearance_tier, permitted_projects_json
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb)`,
        [
          u.userId,
          u.legacyRefId,
          u.fullName,
          u.email,
          u.role,
          u.homeHub,
          u.competencyTier,
          u.certName,
          u.certValidFrom,
          u.certExpiryDate,
          u.verifiedByHR,
          u.clearanceTier,
          JSON.stringify(u.permittedProjectIds),
        ]
      );
    }

    // 2. Seed Engineering Procedures (Resolving CW1 Section 1.3 North Sea 14 MW Turbine Crisis)
    const proc14MwSteps: ProcedureStep[] = [
      {
        stepId: 'step-14mw-1',
        stepNumber: 1,
        kind: 'CORE',
        title: 'Houston High-Pressure M64 Flange Torque Verification',
        instruction:
          'Apply calibrated hydraulic torque wrench using the mandatory Houston 14 MW cross-pattern chart. Verify final torque reading on primary M64 nacelle-to-tower studs.',
        safetyCritical: true,
        expectedUnit: 'Nm',
        invariantRuleId: 'INV-HOU-14MW-TORQUE-01',
        immutableLock: true,
        targetValue: 1850,
        mandatoryTolerance: 25,
      },
      {
        stepId: 'step-14mw-2',
        stepNumber: 2,
        kind: 'CORE',
        title: 'Phased-Array Ultrasonic Bolt Elongation Check',
        instruction:
          'Measure ultrasonic elongation stretch across 12 reference studs to confirm absence of micro-fatigue prior to rotor tension lock.',
        safetyCritical: true,
        expectedUnit: 'mm',
        invariantRuleId: 'INV-HOU-14MW-UT-02',
        immutableLock: true,
        targetValue: 0.42,
        mandatoryTolerance: 0.05,
      },
      {
        stepId: 'step-14mw-3',
        stepNumber: 3,
        kind: 'CORE',
        title: 'Subsea Monopile Cathodic Protection Potential',
        instruction:
          'Record Ag/AgCl reference electrode voltage at splash-zone J-tube seal to verify corrosion shield integrity.',
        safetyCritical: true,
        expectedUnit: 'mV',
        invariantRuleId: 'INV-ABD-SUBSEA-CP-03',
        immutableLock: true,
        targetValue: -950,
        mandatoryTolerance: 50,
      },
      {
        stepId: 'step-14mw-4',
        stepNumber: 4,
        kind: 'VARIANT',
        variantId: 'var-abd-saltspray-01',
        title: 'North Sea Marine Salt-Mist Sealant Film Thickness',
        instruction:
          'Regional Aberdeen adaptation: Verify hydrophobic fluoropolymer coating thickness on exposed flange collar before sealing weather shroud.',
        safetyCritical: false,
        expectedUnit: 'microns',
        siteCondition: 'North Sea High-Salinity Beaufort > 6',
        regionalHubId: 'ABERDEEN',
        approvedByLead: 'usr-ls-houston',
        operatingConditionTags: ['OFFSHORE_WIND', 'HIGH_SALINITY', '14MW_TURBINE'],
        owningOrganisation: 'Asterion Aberdeen Hub',
        ipLicenseClause: 'INTERNAL-CROSS-HUB-SHAREABLE',
        isWithdrawn: false,
        targetValue: 120,
        mandatoryTolerance: 20,
      },
    ];

    const procArcticSteps: ProcedureStep[] = [
      {
        stepId: 'step-arc-1',
        stepNumber: 1,
        kind: 'CORE',
        title: 'Subsea BOP Shear-Ram Accumulator Pressure Hold',
        instruction:
          'Pressurize blind-shear ram circuit to Houston deepwater standard and confirm zero pressure decay over 15-minute hold.',
        safetyCritical: true,
        expectedUnit: 'bar',
        invariantRuleId: 'INV-HOU-BOP-345BAR',
        immutableLock: true,
        targetValue: 345,
        mandatoryTolerance: 8,
      },
      {
        stepId: 'step-arc-2',
        stepNumber: 2,
        kind: 'VARIANT',
        variantId: 'var-svg-arctic-glycol',
        title: 'Barents Sea Sub-Zero Glycol Control Line Viscosity Check',
        instruction:
          'Stavanger Arctic adaptation: Measure hydraulic control fluid viscosity at -4°C seabed conditions.',
        safetyCritical: false,
        expectedUnit: 'cSt',
        siteCondition: 'Arctic Seabed < 0°C',
        regionalHubId: 'STAVANGER',
        approvedByLead: 'usr-ls-houston',
        operatingConditionTags: ['ARCTIC', 'SUBSEA_BOP', 'ZERO_DISCHARGE'],
        owningOrganisation: 'Nordic Subsea Partner Consortium',
        ipLicenseClause: 'PARTNER-REVOCABLE-CLAUSE-7B',
        isWithdrawn: false,
        targetValue: 42,
        mandatoryTolerance: 6,
      },
    ];

    const procLngSteps: ProcedureStep[] = [
      {
        stepId: 'step-lng-1',
        stepNumber: 1,
        kind: 'CORE',
        title: 'Cryogenic Loading Arm Flange Thermal Contraction Seal',
        instruction:
          'Verify helium leak-rate ceiling across -162°C LNG transfer manifold flange.',
        safetyCritical: true,
        expectedUnit: 'mbar·L/s',
        invariantRuleId: 'INV-PER-LNG-CRYO-01',
        immutableLock: true,
        targetValue: 0.05,
        mandatoryTolerance: 0.03,
      },
      {
        stepId: 'step-lng-2',
        stepNumber: 2,
        kind: 'VARIANT',
        variantId: 'var-sgp-fpso-motion',
        title: 'Singapore FPSO Swell-Compensated Laser Gimbal Offset',
        instruction:
          'Singapore floating marine calibration variant for tandem LNG offloading under 2.5m swell.',
        safetyCritical: false,
        expectedUnit: 'mm',
        siteCondition: 'Tropical Swell Tandem Offloading',
        regionalHubId: 'SINGAPORE',
        approvedByLead: 'usr-ls-houston',
        operatingConditionTags: ['FPSO', 'LNG_CRYO', 'MARINE_CALIBRATION'],
        owningOrganisation: 'Asterion Singapore Hub',
        ipLicenseClause: 'INTERNAL-CROSS-HUB-SHAREABLE',
        isWithdrawn: false,
        targetValue: 1.5,
        mandatoryTolerance: 0.5,
      },
    ];

    const legacySteps: ProcedureStep[] = [
      {
        stepId: 'step-leg-1',
        stepNumber: 1,
        kind: 'CORE',
        title: 'Legacy 10-12 MW Flange Torque Check (Superseded after North Sea Incident)',
        instruction:
          'HISTORICAL ARCHIVE ONLY: Older 1350 Nm torque chart lacking Houston 14 MW high-pressure bolt fatigue curve.',
        safetyCritical: true,
        expectedUnit: 'Nm',
        invariantRuleId: 'INV-LEGACY-12MW',
        immutableLock: true,
        targetValue: 1350,
        mandatoryTolerance: 40,
      },
    ];

    const procedures: EngineeringProcedure[] = [
      {
        procedureId: 'proc-14mw-v2-houston',
        title: '14 MW Offshore Wind Turbine Nacelle & Subsea Flange Protocol',
        globalVersion: 'v2.4.0-HOUSTON-TORQUE',
        status: 'PUBLISHED',
        sha256Checksum: computeCanonicalHash({
          title: '14 MW Offshore Wind Turbine Nacelle & Subsea Flange Protocol',
          globalVersion: 'v2.4.0-HOUSTON-TORQUE',
          steps: proc14MwSteps,
        }),
        equipmentSpec: '14 MW Direct-Drive Offshore Wind Turbine (M64 High-Tensile Studs)',
        authorId: 'usr-ls-houston',
        authorHub: 'HOUSTON',
        parentProcedureId: 'proc-14mw-v1-legacy',
        effectiveTimestamp: '2026-10-01T09:00:00.000Z',
        steps: proc14MwSteps,
        reviews: [
          {
            reviewerId: 'usr-ls-houston',
            reviewerName: 'Dr. Elena Vance',
            hub: 'HOUSTON',
            decision: 'APPROVED',
            comment:
              'Incorporated mandatory 1850 Nm ± 25 Nm Houston high-pressure torque curve resolving North Sea bolt fatigue root cause.',
            timestamp: '2026-09-29T16:40:00.000Z',
          },
        ],
      },
      {
        procedureId: 'proc-arctic-bop-v1',
        title: 'Arctic Deepwater BOP & Zero-Discharge Safeguard Protocol',
        globalVersion: 'v1.3.0-STAVANGER-HOUSTON',
        status: 'PUBLISHED',
        sha256Checksum: computeCanonicalHash({
          title: 'Arctic Deepwater BOP & Zero-Discharge Safeguard Protocol',
          globalVersion: 'v1.3.0-STAVANGER-HOUSTON',
          steps: procArcticSteps,
        }),
        equipmentSpec: '15,000 PSI Subsea Blowout Preventer Stack',
        authorId: 'usr-ls-houston',
        authorHub: 'STAVANGER',
        parentProcedureId: null,
        effectiveTimestamp: '2026-11-05T10:00:00.000Z',
        steps: procArcticSteps,
        reviews: [
          {
            reviewerId: 'usr-ls-houston',
            reviewerName: 'Dr. Elena Vance',
            hub: 'HOUSTON',
            decision: 'APPROVED',
            comment: 'Verified 345 bar shear-ram hold invariant with Stavanger Arctic glycol variant.',
            timestamp: '2026-11-04T14:20:00.000Z',
          },
        ],
      },
      {
        procedureId: 'proc-lng-cryo-v1',
        title: 'LNG Cryogenic Transfer Manifold & FPSO Laser Calibration',
        globalVersion: 'v1.1.0-PERTH-SGP',
        status: 'PUBLISHED',
        sha256Checksum: computeCanonicalHash({
          title: 'LNG Cryogenic Transfer Manifold & FPSO Laser Calibration',
          globalVersion: 'v1.1.0-PERTH-SGP',
          steps: procLngSteps,
        }),
        equipmentSpec: 'Cryogenic -162°C Marine Offloading Arm & FPSO Metering Skid',
        authorId: 'usr-ls-houston',
        authorHub: 'PERTH',
        parentProcedureId: null,
        effectiveTimestamp: '2026-11-18T08:00:00.000Z',
        steps: procLngSteps,
        reviews: [],
      },
      {
        procedureId: 'proc-14mw-v1-legacy',
        title: '[SUPERSEDED] Legacy 12 MW Offshore Wind Flange Checklist',
        globalVersion: 'v1.0.0-LEGACY-WITHDRAWN',
        status: 'WITHDRAWN_LEGAL_HOLD',
        sha256Checksum: computeCanonicalHash({
          title: '[SUPERSEDED] Legacy 12 MW Offshore Wind Flange Checklist',
          globalVersion: 'v1.0.0-LEGACY-WITHDRAWN',
          steps: legacySteps,
        }),
        equipmentSpec: '12 MW Legacy Turbine (DO NOT USE ON 14 MW ARRAYS)',
        authorId: 'usr-ls-houston',
        authorHub: 'ABERDEEN',
        parentProcedureId: null,
        effectiveTimestamp: '2024-05-10T08:00:00.000Z',
        steps: legacySteps,
        reviews: [],
      },
    ];

    for (const p of procedures) {
      await tx.query(
        `INSERT INTO procedures (
          procedure_id, title, global_version, status, sha256_checksum,
          equipment_spec, author_id, author_hub, parent_procedure_id,
          effective_timestamp, steps_json, reviews_json
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb)`,
        [
          p.procedureId,
          p.title,
          p.globalVersion,
          p.status,
          p.sha256Checksum,
          p.equipmentSpec,
          p.authorId,
          p.authorHub,
          p.parentProcedureId,
          p.effectiveTimestamp,
          JSON.stringify(p.steps),
          JSON.stringify(p.reviews),
        ]
      );
    }

    // 3. Seed Client Projects across all 5 Global Hubs (including TIER_3 IP Quarantine)
    const projects: ClientProject[] = [
      {
        projectId: 'proj-northsea-14mw',
        projectCode: 'NS-14MW-ALPHA',
        clientName: 'Caledonia Offshore Wind Ventures Ltd',
        confidentialNotes:
          'PROPRIETARY IP: Moray Firth Array Turbine T-07 rotor-hub metallurgy telemetry & bespoke insurer warranty covenant (£85M policy).',
        siteName: 'Moray Deep Offshore Array — Platform Alpha T-07',
        operatingHub: 'ABERDEEN',
        regulatoryBody: 'UK HSE Offshore / DNV-ST-0126',
        clearanceTier: 'TIER_3_PROPRIETARY_QUARANTINE',
        assignedProcedureId: 'proc-14mw-v2-houston',
        turbineOrAssetSpec: '14 MW Offshore Wind Turbine (Upgraded Nacelle)',
        metadataLocked: true,
      },
      {
        projectId: 'proj-houston-bop',
        projectCode: 'GOM-BOP-904',
        clientName: 'GulfStream Deepwater Energy Corp',
        confidentialNotes:
          'PROPRIETARY IP: Alaminos Canyon Block 857 reservoir pressure curve & wellhead elastomer compound.',
        siteName: 'Alaminos Canyon Drillship Horizon VII',
        operatingHub: 'HOUSTON',
        regulatoryBody: 'US BSEE / API Standard 53',
        clearanceTier: 'TIER_3_PROPRIETARY_QUARANTINE',
        assignedProcedureId: 'proc-arctic-bop-v1',
        turbineOrAssetSpec: '15K PSI Subsea BOP Stack',
        metadataLocked: true,
      },
      {
        projectId: 'proj-singapore-fpso',
        projectCode: 'SGP-FPSO-210',
        clientName: 'Merlion Floating Production Pte Ltd',
        confidentialNotes:
          'CONFIDENTIAL: Karimun anchorage fiscal custody transfer calibration offsets.',
        siteName: 'FPSO Southern Cross — Strait Calibration Mooring',
        operatingHub: 'SINGAPORE',
        regulatoryBody: 'MPA Singapore / Lloyd’s Register',
        clearanceTier: 'TIER_2_CONFIDENTIAL',
        assignedProcedureId: 'proc-lng-cryo-v1',
        turbineOrAssetSpec: 'FPSO Tandem Offloading & Metering Skid',
        metadataLocked: true,
      },
      {
        projectId: 'proj-stavanger-arctic',
        projectCode: 'NCS-ARC-311',
        clientName: 'Barents Havvind & Subsea AS',
        confidentialNotes:
          'CONFIDENTIAL: Snøhvit North zero-discharge environmental sensor telemetry.',
        siteName: 'Johan Castberg Satellite Subsea Template B',
        operatingHub: 'STAVANGER',
        regulatoryBody: 'Havtil (PSA Norway) / NORSOK',
        clearanceTier: 'TIER_2_CONFIDENTIAL',
        assignedProcedureId: 'proc-arctic-bop-v1',
        turbineOrAssetSpec: 'Arctic Subsea Wellhead & BOP Control Pod',
        metadataLocked: true,
      },
      {
        projectId: 'proj-perth-lng',
        projectCode: 'WA-LNG-508',
        clientName: 'Pilbara Clean LNG Infrastructure Pty',
        confidentialNotes:
          'Standard operational LNG jetty maintenance schedule.',
        siteName: 'Burrup Peninsula Remote LNG Loading Jetty 2',
        operatingHub: 'PERTH',
        regulatoryBody: 'NOPSEMA Australia / AS-ISO-16904',
        clearanceTier: 'TIER_1_STANDARD',
        assignedProcedureId: 'proc-lng-cryo-v1',
        turbineOrAssetSpec: 'Cryogenic Marine Loading Manifold',
        metadataLocked: false,
      },
    ];

    for (const proj of projects) {
      await tx.query(
        `INSERT INTO projects (
          project_id, project_code, client_name, confidential_notes,
          site_name, operating_hub, regulatory_body, clearance_tier,
          assigned_procedure_id, turbine_or_asset_spec, metadata_locked
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          proj.projectId,
          proj.projectCode,
          proj.clientName,
          proj.confidentialNotes,
          proj.siteName,
          proj.operatingHub,
          proj.regulatoryBody,
          proj.clearanceTier,
          proj.assignedProcedureId,
          proj.turbineOrAssetSpec,
          proj.metadataLocked,
        ]
      );
    }

    // 4. Seed Specialty Tools (including 1 expired ISO 17025 calibration tool to test BR-03)
    const tools: ToolEquipment[] = [
      {
        toolId: 'tool-ht-01',
        name: 'Hydratight Digital Smart-Torque Wrench HT-14MW',
        serialNumber: 'SN-ABD-HT-8801',
        category: 'Hydraulic High-Torque Tooling',
        homeHub: 'ABERDEEN',
        calibrationDueDate: '2027-11-30T23:59:59.000Z',
        torqueAccuracy: '±0.5% ISO/IEC 17025 UKAS',
        nistCertStatus: true,
        wearCycles: 142,
        maxSafeWearCycles: 500,
      },
      {
        toolId: 'tool-ut-02',
        name: 'Olympus Epoch Phased-Array Bolt Ultrasonic Gauge',
        serialNumber: 'SN-ABD-PAUT-3209',
        category: 'Ultrasonic NDT Sensors',
        homeHub: 'ABERDEEN',
        calibrationDueDate: '2028-03-15T23:59:59.000Z',
        torqueAccuracy: '±0.005 mm NIST Traceable',
        nistCertStatus: true,
        wearCycles: 88,
        maxSafeWearCycles: 600,
      },
      {
        toolId: 'tool-expired-03',
        name: 'Enerpac Legacy Hydraulic Tensioner (CALIBRATION EXPIRED)',
        serialNumber: 'SN-ABD-OLD-0104',
        category: 'Hydraulic High-Torque Tooling',
        homeHub: 'ABERDEEN',
        calibrationDueDate: '2026-03-10T00:00:00.000Z',
        torqueAccuracy: 'UNVERIFIED — ISO 17025 EXPIRED',
        nistCertStatus: false,
        wearCycles: 495,
        maxSafeWearCycles: 500,
      },
      {
        toolId: 'tool-hou-04',
        name: 'Cameron Subsea 15K BOP Deadweight Pressure Tester',
        serialNumber: 'SN-HOU-BOP-9041',
        category: 'Subsea Pressure Transducers',
        homeHub: 'HOUSTON',
        calibrationDueDate: '2028-01-20T23:59:59.000Z',
        torqueAccuracy: '±0.1% NIST / API-53',
        nistCertStatus: true,
        wearCycles: 210,
        maxSafeWearCycles: 500,
      },
      {
        toolId: 'tool-sgp-05',
        name: 'Pruftechnik Marine Gyro-Laser Flange Alignment Rig',
        serialNumber: 'SN-SGP-LAS-4102',
        category: 'Laser Marine Calibration',
        homeHub: 'SINGAPORE',
        calibrationDueDate: '2027-10-15T23:59:59.000Z',
        torqueAccuracy: '±0.01 mm SAC-SINGLAS ISO 17025',
        nistCertStatus: true,
        wearCycles: 164,
        maxSafeWearCycles: 450,
      },
      {
        toolId: 'tool-svg-06',
        name: 'Roxar Arctic Seabed Acoustic & Viscosity Probe',
        serialNumber: 'SN-SVG-ARC-2120',
        category: 'Subsea Pressure Transducers',
        homeHub: 'STAVANGER',
        calibrationDueDate: '2028-05-01T23:59:59.000Z',
        torqueAccuracy: '±0.25% NORSOK Certified',
        nistCertStatus: true,
        wearCycles: 95,
        maxSafeWearCycles: 400,
      },
      {
        toolId: 'tool-per-07',
        name: 'Inficon Cryogenic Helium Mass-Spectrometer Sniffer',
        serialNumber: 'SN-PER-CRYO-5508',
        category: 'Cryogenic Leak Spectrometers',
        homeHub: 'PERTH',
        calibrationDueDate: '2027-12-20T23:59:59.000Z',
        torqueAccuracy: '1×10⁻⁷ mbar·L/s NATA ISO 17025',
        nistCertStatus: true,
        wearCycles: 118,
        maxSafeWearCycles: 500,
      },
    ];

    for (const t of tools) {
      await tx.query(
        `INSERT INTO tools (
          tool_id, name, serial_number, category, home_hub,
          calibration_due_date, torque_accuracy, nist_cert_status,
          wear_cycles, max_safe_wear_cycles
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          t.toolId,
          t.name,
          t.serialNumber,
          t.category,
          t.homeHub,
          t.calibrationDueDate,
          t.torqueAccuracy,
          t.nistCertStatus,
          t.wearCycles,
          t.maxSafeWearCycles,
        ]
      );
    }

    // 5. Seed Initial Confirmed Resource Allocation for North Sea 14 MW Project
    await tx.query(
      `INSERT INTO resource_allocations (
        allocation_id, project_id, engineer_id, tool_id,
        assignment_start, assignment_end, distributed_lock,
        lease_token, lease_expires_at, client_approved, created_by, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        'alloc-northsea-001',
        'proj-northsea-14mw',
        'usr-fe-aberdeen',
        'tool-ht-01',
        '2026-12-15T06:00:00.000Z',
        '2026-12-22T18:00:00.000Z',
        'CONFIRMED_LOCKED',
        'lease-seed-token-001',
        '2026-12-22T18:00:00.000Z',
        true,
        'usr-pm-aberdeen',
        '2026-12-14T11:00:00.000Z',
      ]
    );

    // 6. Seed 1 Verified Completed Inspection Report with Real Cryptographic Hashes
    const seededProc = procedures[0];
    const rawEvidence: EvidenceRecord[] = [
      {
        evidenceId: 'ev-seed-01',
        stepRefNumber: 1,
        stepTitle: 'Houston High-Pressure M64 Flange Torque Verification',
        stepKind: 'CORE' as const,
        measuredReading: 1854,
        expectedUnit: 'Nm',
        withinTolerance: true,
        checklistCompleted: true,
        notes: 'All 64 nacelle flange studs torqued in 3-pass star pattern using HT-14MW.',
        evidenceHash: '',
        capturedAt: '2026-12-16T13:15:00.000Z',
      },
      {
        evidenceId: 'ev-seed-02',
        stepRefNumber: 2,
        stepTitle: 'Phased-Array Ultrasonic Bolt Elongation Check',
        stepKind: 'CORE' as const,
        measuredReading: 0.43,
        expectedUnit: 'mm',
        withinTolerance: true,
        checklistCompleted: true,
        notes: 'Zero micro-cracking or fatigue echoes detected across reference studs.',
        evidenceHash: '',
        capturedAt: '2026-12-16T13:42:00.000Z',
      },
      {
        evidenceId: 'ev-seed-03',
        stepRefNumber: 3,
        stepTitle: 'Subsea Monopile Cathodic Protection Potential',
        stepKind: 'CORE' as const,
        measuredReading: -945,
        expectedUnit: 'mV',
        withinTolerance: true,
        checklistCompleted: true,
        notes: 'Splash-zone Ag/AgCl potential nominal.',
        evidenceHash: '',
        capturedAt: '2026-12-16T14:05:00.000Z',
      },
      {
        evidenceId: 'ev-seed-04',
        stepRefNumber: 4,
        stepTitle: 'North Sea Marine Salt-Mist Sealant Film Thickness',
        stepKind: 'VARIANT' as const,
        measuredReading: 124,
        expectedUnit: 'microns',
        withinTolerance: true,
        checklistCompleted: true,
        notes: 'Fluoropolymer collar barrier cured and verified.',
        evidenceHash: '',
        capturedAt: '2026-12-16T14:25:00.000Z',
      },
    ].map((ev) => ({
      ...ev,
      evidenceHash: computeCanonicalHash({
        stepRefNumber: ev.stepRefNumber,
        measuredReading: ev.measuredReading,
        notes: ev.notes,
        capturedAt: ev.capturedAt,
      }),
    }));

    const findingsPayloadHash = computeCanonicalHash({
      projectId: 'proj-northsea-14mw',
      procedureId: seededProc.procedureId,
      procedureHashUsed: seededProc.sha256Checksum,
      engineerId: 'usr-fe-aberdeen',
      evidenceHashes: rawEvidence.map((e) => e.evidenceHash),
    });

    const strokeVector = [
      [
        { x: 34, y: 82, t: 10 },
        { x: 68, y: 40, t: 45 },
        { x: 110, y: 78, t: 90 },
        { x: 165, y: 52, t: 140 },
        { x: 225, y: 66, t: 195 },
      ],
    ];

    const seedSignature: ClientSignature = {
      signatureId: 'sig-seed-001',
      signerName: 'Alistair Sterling',
      signerRole: 'Client On-Site Commissioning Authority',
      signerOrg: 'Caledonia Offshore Wind Ventures Ltd',
      touchCanvasVector: strokeVector,
      signatureImageDataUrl:
        'data:image/svg+xml;utf8,' +
        encodeURIComponent(
          `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="110" viewBox="0 0 320 110"><rect width="320" height="110" fill="#f8fafc"/><path d="M34 82 Q68 30 110 78 T225 60" stroke="#0f172a" stroke-width="3.2" fill="none" stroke-linecap="round"/><text x="16" y="100" font-family="monospace" font-size="10" fill="#475569">Signed: A. Sterling (Caledonia Offshore)</text></svg>`
        ),
      signedTimestamp: '2026-12-16T14:35:00.000Z',
      boundPayloadHash: findingsPayloadHash,
      cryptographicDigest: computeCanonicalHash({
        signerName: 'Alistair Sterling',
        signerRole: 'Client On-Site Commissioning Authority',
        signedTimestamp: '2026-12-16T14:35:00.000Z',
        boundPayloadHash: findingsPayloadHash,
        strokeCount: strokeVector.length,
        firstPoint: strokeVector[0][0],
        lastPoint: strokeVector[0][strokeVector[0].length - 1],
      }),
    };

    await tx.query(
      `INSERT INTO inspection_reports (
        report_id, project_id, procedure_id, procedure_version, procedure_hash_used,
        engineer_id, operating_hub, execution_date, sync_state, is_locked_signed_copy,
        evidence_records_json, client_signature_json, payload_hash, idempotency_key,
        conflict_flag, conflict_summary, bifurcated_draft_id
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13,$14,$15,$16,$17)`,
      [
        'rep-northsea-t06-verified',
        'proj-northsea-14mw',
        seededProc.procedureId,
        seededProc.globalVersion,
        seededProc.sha256Checksum,
        'usr-fe-aberdeen',
        'ABERDEEN',
        '2026-12-16T14:35:00.000Z',
        'COMMITTED',
        true,
        JSON.stringify(rawEvidence),
        JSON.stringify(seedSignature),
        findingsPayloadHash,
        'idem-seed-northsea-t06',
        false,
        null,
        null,
      ]
    );

    // 7. Seed Merkle-Chained WORM Audit Ledger Genesis & Initial Events (BR-06)
    const genesisPrev = '0'.repeat(64);
    const initialAuditEvents = [
      {
        timestampUTC: '2026-10-01T09:00:00.000Z',
        transactionUUID: 'tx-genesis-proc-14mw',
        eventType: 'PROCEDURE_PUBLISHED',
        actorId: 'usr-ls-houston',
        actorRole: 'LEAD_SPECIALIST',
        hub: 'HOUSTON',
        entityType: 'EngineeringProcedure',
        entityId: 'proc-14mw-v2-houston',
        summary:
          'Published v2.4.0-HOUSTON-TORQUE with locked 1850 Nm ± 25 Nm CoreStep safety invariant.',
        payloadDigest: seededProc.sha256Checksum,
      },
      {
        timestampUTC: '2026-12-14T11:00:00.000Z',
        transactionUUID: 'tx-seed-alloc-001',
        eventType: 'RESOURCE_RESERVATION_CONFIRMED',
        actorId: 'usr-pm-aberdeen',
        actorRole: 'PROJECT_MANAGER',
        hub: 'ABERDEEN',
        entityType: 'ResourceAllocation',
        entityId: 'alloc-northsea-001',
        summary:
          '2-Phase Lease Lock confirmed for Callum MacLeod + Hydratight HT-14MW on NS-14MW-ALPHA.',
        payloadDigest: sha256Hex('alloc-northsea-001:CONFIRMED_LOCKED'),
      },
      {
        timestampUTC: '2026-12-16T14:36:10.000Z',
        transactionUUID: 'tx-seed-report-t06',
        eventType: 'OFFLINE_SYNC_COMMITTED',
        actorId: 'usr-fe-aberdeen',
        actorRole: 'FIELD_ENGINEER',
        hub: 'ABERDEEN',
        entityType: 'InspectionReport',
        entityId: 'rep-northsea-t06-verified',
        summary:
          'Offline signed inspection rep-northsea-t06-verified reconciled and anchored to Neon PostgreSQL WORM ledger.',
        payloadDigest: findingsPayloadHash,
      },
    ];

    let prevHash = genesisPrev;
    let idx = 1;
    for (const ev of initialAuditEvents) {
      const merkleProof = sha256Hex(
        `${idx}|${ev.timestampUTC}|${ev.transactionUUID}|${prevHash}|${ev.payloadDigest}`
      );
      await tx.query(
        `INSERT INTO audit_records (
          ledger_index, timestamp_utc, transaction_uuid, event_type,
          actor_id, actor_role, hub, entity_type, entity_id,
          summary, payload_digest, previous_hash, merkle_proof
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [
          idx,
          ev.timestampUTC,
          ev.transactionUUID,
          ev.eventType,
          ev.actorId,
          ev.actorRole,
          ev.hub,
          ev.entityType,
          ev.entityId,
          ev.summary,
          ev.payloadDigest,
          prevHash,
          merkleProof,
        ]
      );
      prevHash = merkleProof;
      idx += 1;
    }
  });
}
