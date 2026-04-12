'use strict';

/**
 * entityRegistry.js
 * JSON store of Jordanian government entities.
 * Each entity carries a reformGenome object with four axes (0–100 scale,
 * initialized to 50 = neutral baseline).
 */

const ENTITIES = [
  {
    id: 'JO-MOF',
    nameEn: 'Ministry of Finance',
    nameAr: 'وزارة المالية',
    sector: 'finance',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-MOPIC',
    nameEn: 'Ministry of Planning and International Cooperation',
    nameAr: 'وزارة التخطيط والتعاون الدولي',
    sector: 'planning',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-MOE',
    nameEn: 'Ministry of Education',
    nameAr: 'وزارة التربية والتعليم',
    sector: 'education',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-MOH',
    nameEn: 'Ministry of Health',
    nameAr: 'وزارة الصحة',
    sector: 'health',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-MOICT',
    nameEn: 'Ministry of Digital Economy and Entrepreneurship',
    nameAr: 'وزارة الاقتصاد الرقمي والريادة',
    sector: 'digital',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-MOJ',
    nameEn: 'Ministry of Justice',
    nameAr: 'وزارة العدل',
    sector: 'justice',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-MOMA',
    nameEn: 'Ministry of Municipal Affairs',
    nameAr: 'وزارة الشؤون البلدية',
    sector: 'municipal',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-MOL',
    nameEn: 'Ministry of Labour',
    nameAr: 'وزارة العمل',
    sector: 'labour',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-MOT',
    nameEn: 'Ministry of Transport',
    nameAr: 'وزارة النقل',
    sector: 'transport',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-MOENV',
    nameEn: 'Ministry of Environment',
    nameAr: 'وزارة البيئة',
    sector: 'environment',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-MOTC',
    nameEn: 'Ministry of Tourism and Antiquities',
    nameAr: 'وزارة السياحة والآثار',
    sector: 'tourism',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-MOEN',
    nameEn: 'Ministry of Energy and Mineral Resources',
    nameAr: 'وزارة الطاقة والثروة المعدنية',
    sector: 'energy',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-MOSA',
    nameEn: 'Ministry of Social Development',
    nameAr: 'وزارة التنمية الاجتماعية',
    sector: 'social',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-MOIA',
    nameEn: 'Ministry of Interior',
    nameAr: 'وزارة الداخلية',
    sector: 'interior',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
  {
    id: 'JO-MOFA',
    nameEn: 'Ministry of Foreign Affairs and Expatriates',
    nameAr: 'وزارة الخارجية وشؤون المغتربين',
    sector: 'foreign_affairs',
    reformGenome: {
      governance: 50,
      talent: 50,
      leadershipSpeed: 50,
      executionDiscipline: 50,
    },
  },
];

/**
 * Returns all registered entities.
 * @returns {Array<Object>}
 */
function getAll() {
  return ENTITIES;
}

/**
 * Looks up a single entity by its id.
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

/**
 * Merges new Reform Genome axis scores into an entity's reformGenome in-place.
 * Only keys present in the patch object are updated; missing keys are left as-is.
 * All values are clamped to [0, 100] and rounded to 2 decimal places.
 *
 * @param {string} id  - Entity id (e.g. 'JO-MOF')
 * @param {{
 *   governance?: number,
 *   talent?: number,
 *   leadershipSpeed?: number,
 *   executionDiscipline?: number
 * }} scores
 * @returns {Object}  The updated entity object
 * @throws {Error}    If the entity id is not found
 */
function updateReformGenome(id, scores) {
  const entity = ENTITIES.find((e) => e.id === id);
  if (!entity) {
    throw new Error(`entityRegistry.updateReformGenome: unknown entity id "${id}"`);
  }

  const AXES = ['governance', 'talent', 'leadershipSpeed', 'executionDiscipline'];
  for (const axis of AXES) {
    if (axis in scores && typeof scores[axis] === 'number') {
      entity.reformGenome[axis] =
        Math.round(Math.min(Math.max(scores[axis], 0), 100) * 100) / 100;
    }
  }

  return entity;
}

module.exports = { ENTITIES, getAll, getById, getBySector, updateReformGenome };
