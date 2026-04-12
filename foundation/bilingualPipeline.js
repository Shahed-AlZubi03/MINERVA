'use strict';

require('dotenv').config();
const Anthropic = require('@anthropic-ai/sdk');

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const MODEL = 'claude-sonnet-4-20250514';

const SYSTEM_PROMPT =
  'You are a bilingual Arabic/English government analyst. ' +
  'Detect the input language, extract key themes, entities, and sentiment. ' +
  'Return JSON: {detectedLang, themes[], entities[], sentiment, translation}';

/**
 * Processes a piece of text through the bilingual NLP pipeline.
 *
 * @param {string} text        - Raw input text in Arabic or English
 * @param {string} targetLang  - Desired translation target: 'ar' or 'en'
 * @returns {Promise<{
 *   detectedLang: string,
 *   themes: string[],
 *   entities: string[],
 *   sentiment: string,
 *   translation: string
 * }>}
 */
async function processText(text, targetLang) {
  const userMessage =
    `Target translation language: ${targetLang}\n\nText to analyse:\n${text}`;

  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 1024,
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: userMessage }],
  });

  const raw = response.content[0].text.trim();

  // Strip optional markdown code fences before parsing.
  const jsonText = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');

  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error(`bilingualPipeline: failed to parse model JSON response — ${raw}`);
  }

  return parsed;
}

module.exports = { processText };
