'use strict';

/**
 * humanReviewQueue.js
 * In-memory queue for intelligence outputs that were flagged by guardrails
 * and require a human analyst to review before release.
 */

/** @type {Array<HumanReviewItem>} */
const _queue = [];

/**
 * @typedef {{
 *   id: string,
 *   timestamp: string,
 *   reason: string,
 *   capabilityName: string,
 *   inputData: any,
 *   pipelineOutputs: any
 * }} HumanReviewItem
 */

let _seq = 0;

/**
 * Adds a flagged item to the review queue and logs it to stdout.
 *
 * @param {{
 *   reason: string,
 *   capabilityName: string,
 *   inputData: any,
 *   pipelineOutputs: any
 * }} item
 * @returns {string}  The generated review item id
 */
function push(item) {
  const id = `hrq-${Date.now()}-${++_seq}`;
  const timestamp = new Date().toISOString();

  const entry = {
    id,
    timestamp,
    reason: item.reason,
    capabilityName: item.capabilityName,
    inputData: item.inputData,
    pipelineOutputs: item.pipelineOutputs,
  };

  _queue.push(entry);

  console.warn(
    `[HUMAN REVIEW QUEUE] [${timestamp}] id=${id} capability="${item.capabilityName}" reason="${item.reason}"`
  );

  return id;
}

/**
 * Returns all queued items and empties the queue.
 * @returns {HumanReviewItem[]}
 */
function flush() {
  const items = _queue.splice(0, _queue.length);
  console.log(`[HUMAN REVIEW QUEUE] Flushed ${items.length} item(s).`);
  return items;
}

/**
 * Returns the current queue length without modifying it.
 * @returns {number}
 */
function size() {
  return _queue.length;
}

/**
 * Returns a read-only snapshot of the current queue.
 * @returns {ReadonlyArray<HumanReviewItem>}
 */
function peek() {
  return [..._queue];
}

module.exports = { push, flush, size, peek };
