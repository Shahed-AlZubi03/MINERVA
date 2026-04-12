'use strict';

/**
 * entityRegistry.js
 * Static JSON store of Jordanian government entities with reform genome baselines.
 * Each entity's reformGenome axes are initialised to 50/100 (neutral midpoint).
 */

const ENTITIES = [
  {
    id: 'JO-MF-001',
    nameEn: 'Ministry of Finance',
    nameAr: 'وزارة المالية',
    sector: 'Economic Governance',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-ME-002',
    nameEn: 'Ministry of Education',
    nameAr: 'وزارة التربية والتعليم',
    sector: 'Human Capital',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-MH-003',
    nameEn: 'Ministry of Health',
    nameAr: 'وزارة الصحة',
    sector: 'Social Services',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-MI-004',
    nameEn: 'Ministry of Interior',
    nameAr: 'وزارة الداخلية',
    sector: 'Security & Administration',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-MFA-005',
    nameEn: 'Ministry of Foreign Affairs',
    nameAr: 'وزارة الخارجية وشؤون المغتربين',
    sector: 'Diplomatic Affairs',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-MD-006',
    nameEn: 'Ministry of Defense',
    nameAr: 'وزارة الدفاع',
    sector: 'National Security',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-MJ-007',
    nameEn: 'Ministry of Justice',
    nameAr: 'وزارة العدل',
    sector: 'Rule of Law',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-MDEE-008',
    nameEn: 'Ministry of Digital Economy and Entrepreneurship',
    nameAr: 'وزارة الاقتصاد الرقمي وريادة الأعمال',
    sector: 'Digital Transformation',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-MEMR-009',
    nameEn: 'Ministry of Energy and Mineral Resources',
    nameAr: 'وزارة الطاقة والثروة المعدنية',
    sector: 'Energy & Resources',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-MA-010',
    nameEn: 'Ministry of Agriculture',
    nameAr: 'وزارة الزراعة',
    sector: 'Food Security',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-MPWH-011',
    nameEn: 'Ministry of Public Works and Housing',
    nameAr: 'وزارة الأشغال العامة والإسكان',
    sector: 'Infrastructure',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-ML-012',
    nameEn: 'Ministry of Labor',
    nameAr: 'وزارة العمل',
    sector: 'Human Capital',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-MTA-013',
    nameEn: 'Ministry of Tourism and Antiquities',
    nameAr: 'وزارة السياحة والآثار',
    sector: 'Cultural Economy',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-MWI-014',
    nameEn: 'Ministry of Water and Irrigation',
    nameAr: 'وزارة المياه والري',
    sector: 'Natural Resources',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-MSD-015',
    nameEn: 'Ministry of Social Development',
    nameAr: 'وزارة التنمية الاجتماعية',
    sector: 'Social Services',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
];

/**
 * Returns the full list of registered entities.
 * @returns {Array<Object>}
 */
function getAll() {
  return ENTITIES;
}

/**
 * Looks up an entity by its ID.
 * @param {string} id
 * @returns {Object|undefined}
 */
function getById(id) {
  return ENTITIES.find((e) => e.id === id);
}

/**
 * Looks up entities by sector.
 * @param {string} sector
 * @returns {Array<Object>}
 */
function getBySector(sector) {
  return ENTITIES.filter((e) => e.sector === sector);
}

module.exports = { ENTITIES, getAll, getById, getBySector };
