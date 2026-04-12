'use strict';

/**
 * sampleData.js
 * 20 realistic citizen signals for extended MINERVA testing.
 * Mix: Arabic / English, mix of service areas, varying credibility.
 *
 * Usage:
 *   const { SAMPLE_SIGNALS } = require('./demo/sampleData');
 */

const SAMPLE_SIGNALS = [
  // ── Transport & Licensing ─────────────────────────────────────────────────
  {
    id:              'SIG-001',
    language:        'ar',
    capabilityTag:   's1-citizen-voice',
    credibility:     0.82,
    source:          'citizen-portal',
    text: 'أنتظرت 6 ساعات في دائرة المركبات ولم يخدمني أحد. الموظفون غائبون والنظام معطل دائماً.',
  },
  {
    id:              'SIG-002',
    language:        'en',
    capabilityTag:   's1-citizen-voice',
    credibility:     0.88,
    source:          'feedback-app',
    text: 'The Aman portal crashed three times when I tried to renew my trade license. Lost a full day of work.',
  },
  {
    id:              'SIG-003',
    language:        'ar',
    capabilityTag:   's1-citizen-voice',
    credibility:     0.75,
    source:          'call-center',
    text: 'رخصة قيادتي انتهت منذ شهر ولا يوجد موعد متاح على المنصة الإلكترونية منذ ثلاثة أسابيع.',
  },

  // ── Education ─────────────────────────────────────────────────────────────
  {
    id:              'SIG-004',
    language:        'ar',
    capabilityTag:   's1-citizen-voice',
    credibility:     0.91,
    source:          'community-survey',
    text: 'مدرسة أولادي ليس فيها ماء منذ أسبوعين والمديرية لا ترد على الاتصالات.',
  },
  {
    id:              'SIG-005',
    language:        'en',
    capabilityTag:   's1-citizen-voice',
    credibility:     0.79,
    source:          'feedback-app',
    text: 'Our school still has 48 students per classroom. The ministry promised to hire 200 new teachers by September but nothing has changed yet.',
  },
  {
    id:              'SIG-006',
    language:        'ar',
    capabilityTag:   's1-citizen-voice',
    credibility:     0.85,
    source:          'citizen-portal',
    text: 'لا يوجد إنترنت في مدرستنا رغم وعود الوزارة بالربط الرقمي. أطفالنا يخسرون الدروس الإلكترونية.',
  },

  // ── Health ────────────────────────────────────────────────────────────────
  {
    id:              'SIG-007',
    language:        'en',
    capabilityTag:   's1-citizen-voice',
    credibility:     0.93,
    source:          'hospital-kiosk',
    text: 'Waited 4 hours at Hussein Medical Centre emergency. Only one triage nurse for the entire floor and the queue management screen was broken.',
  },
  {
    id:              'SIG-008',
    language:        'ar',
    capabilityTag:   's1-citizen-voice',
    credibility:     0.80,
    source:          'call-center',
    text: 'لا تتوفر أدوية السكري في مستشفى الزرقاء الحكومي منذ أسبوعين. المرضى يُحالون للصيدليات الخاصة رغم أنهم يستحقون التغطية الحكومية.',
  },
  {
    id:              'SIG-009',
    language:        'ar',
    capabilityTag:   's1-citizen-voice',
    credibility:     0.72,
    source:          'community-survey',
    text: 'خمسة أطباء تركوا مركز الصحة في بلدتنا خلال ستة أشهر. المركز الآن يعمل بطبيب واحد فقط لـ 15,000 نسمة.',
  },

  // ── Civil Registry & Interior ─────────────────────────────────────────────
  {
    id:              'SIG-010',
    language:        'en',
    capabilityTag:   's1-citizen-voice',
    credibility:     0.87,
    source:          'feedback-app',
    text: 'Civil registry appointment booking system shows no available slots for the next 45 days. Needed to renew my national ID urgently for a job offer.',
  },
  {
    id:              'SIG-011',
    language:        'ar',
    capabilityTag:   's1-citizen-voice',
    credibility:     0.90,
    source:          'citizen-portal',
    text: 'تسجيل المواليد الإلكتروني يتطلب حضوراً شخصياً رغم الإعلان عن الخدمة الرقمية الكاملة قبل ستة أشهر.',
  },

  // ── Social Development ────────────────────────────────────────────────────
  {
    id:              'SIG-012',
    language:        'ar',
    capabilityTag:   's1-citizen-voice',
    credibility:     0.88,
    source:          'call-center',
    text: 'طلب مساعدة المعيشة عالق منذ أربعة أشهر دون رد. لدي ثلاثة أطفال وأُمّ مريضة. هل هناك شخص مسؤول يمكن التحدث إليه؟',
  },
  {
    id:              'SIG-013',
    language:        'en',
    capabilityTag:   's1-citizen-voice',
    credibility:     0.77,
    source:          'community-survey',
    text: 'The national cash transfer programme database still shows my household as "ineligible" after the revalidation completed six weeks ago. We are missing monthly support.',
  },

  // ── Digital Economy & E-Government ───────────────────────────────────────
  {
    id:              'SIG-014',
    language:        'en',
    capabilityTag:   's1-citizen-voice',
    credibility:     0.84,
    source:          'feedback-app',
    text: 'e-Government single sign-on token expires every 8 minutes during form submission. I have lost data three times. Session management needs fixing urgently.',
  },
  {
    id:              'SIG-015',
    language:        'ar',
    capabilityTag:   's1-citizen-voice',
    credibility:     0.81,
    source:          'citizen-portal',
    text: 'البوابة الوطنية للخدمات الإلكترونية لا تدعم متصفح الجوال بشكل كافٍ. 70% من المواطنين يستخدمون الجوال وهم معزولون فعلياً عن الخدمات الرقمية.',
  },

  // ── Labour & Employment ───────────────────────────────────────────────────
  {
    id:              'SIG-016',
    language:        'en',
    capabilityTag:   's1-citizen-voice',
    credibility:     0.86,
    source:          'feedback-app',
    text: 'Work permit renewal for my foreign employee has been stuck in processing for 11 weeks. Official SLA says 10 business days. No status updates available online.',
  },
  {
    id:              'SIG-017',
    language:        'ar',
    capabilityTag:   's1-citizen-voice',
    credibility:     0.78,
    source:          'call-center',
    text: 'الحد الأدنى للأجور تغيّر منذ يناير لكن نظام تسجيل العقود في وزارة العمل لم يُحدَّث بعد. أصحاب العمل يواجهون مخالفات غير مستحقة.',
  },

  // ── Environment ───────────────────────────────────────────────────────────
  {
    id:              'SIG-018',
    language:        'ar',
    capabilityTag:   's1-citizen-voice',
    credibility:     0.83,
    source:          'community-survey',
    text: 'مصنع في منطقتنا يصرف مياهاً ملوثة في الوادي والبلدية تعلم بالأمر. البلاغات المقدمة منذ ثلاثة أشهر لم تُستجب.',
  },

  // ── Municipal ─────────────────────────────────────────────────────────────
  {
    id:              'SIG-019',
    language:        'en',
    capabilityTag:   's1-citizen-voice',
    credibility:     0.76,
    source:          'feedback-app',
    text: 'Building permit application submitted online 14 weeks ago. Status still shows "under review". Municipality phone line rings unanswered. Business construction halted.',
  },

  // ── Finance / Tax ─────────────────────────────────────────────────────────
  {
    id:              'SIG-020',
    language:        'en',
    capabilityTag:   's1-citizen-voice',
    credibility:     0.89,
    source:          'feedback-app',
    text: 'e-Tax portal generated an incorrect penalty notice for a payment that was cleared on time. Dispute form is unavailable – the link returns a 404 error for the past two weeks.',
  },
];

/**
 * Returns signals for a specific service area keyword (case-insensitive search
 * across the text field and the source).
 *
 * @param {string} keyword
 * @returns {Array<object>}
 */
function filterByKeyword(keyword) {
  const q = keyword.toLowerCase();
  return SAMPLE_SIGNALS.filter(
    (s) => s.text.toLowerCase().includes(q) || s.source.toLowerCase().includes(q)
  );
}

/**
 * Returns signals in a specific language ('ar' or 'en').
 * @param {'ar'|'en'} lang
 * @returns {Array<object>}
 */
function filterByLanguage(lang) {
  return SAMPLE_SIGNALS.filter((s) => s.language === lang);
}

module.exports = { SAMPLE_SIGNALS, filterByKeyword, filterByLanguage };
