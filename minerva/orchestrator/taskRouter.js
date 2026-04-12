'use strict';

/**
 * taskRouter.js
 * Routes messages between agents via an in-process pub/sub message bus.
 *
 * Usage:
 *   const router = require('./taskRouter');
 *   router.subscribe('policyAgent', (msg) => { ... });
 *   router.publish('policyAgent', { type: 'SIGNAL', payload: { ... } });
 *   router.broadcast({ type: 'SHUTDOWN' });
 */

/** @type {Map<string, Set<Function>>} */
const _subscribers = new Map();

/**
 * Message envelope written to the bus.
 * @typedef {{
 *   id: string,
 *   to: string,
 *   from?: string,
 *   type: string,
 *   payload: any,
 *   timestamp: string
 * }} BusMessage
 */

let _messageSeq = 0;

function _nextId() {
  return `msg-${Date.now()}-${++_messageSeq}`;
}

/**
 * Registers a handler for messages addressed to `agentId`.
 * Multiple handlers can be registered for the same agent.
 *
 * @param {string} agentId
 * @param {(message: BusMessage) => void} handler
 * @returns {() => void}  Unsubscribe function
 */
function subscribe(agentId, handler) {
  if (typeof handler !== 'function') {
    throw new TypeError(`taskRouter.subscribe: handler must be a function`);
  }
  if (!_subscribers.has(agentId)) {
    _subscribers.set(agentId, new Set());
  }
  _subscribers.get(agentId).add(handler);

  return function unsubscribe() {
    const set = _subscribers.get(agentId);
    if (set) set.delete(handler);
  };
}

/**
 * Sends a message to a specific agent by id.
 *
 * @param {string} to        - Destination agent id
 * @param {{ type: string, payload?: any, from?: string }} message
 */
function publish(to, message) {
  const envelope = {
    id: _nextId(),
    to,
    from: message.from || 'orchestrator',
    type: message.type,
    payload: message.payload ?? null,
    timestamp: new Date().toISOString(),
  };

  const handlers = _subscribers.get(to);
  if (!handlers || handlers.size === 0) {
    // No subscribers — silently ignore (agents may not be loaded yet)
    return;
  }

  for (const handler of handlers) {
    try {
      handler(envelope);
    } catch (err) {
      console.error(`[taskRouter] Handler error for agent "${to}":`, err);
    }
  }
}

/**
 * Broadcasts a message to all currently registered agents.
 *
 * @param {{ type: string, payload?: any, from?: string }} message
 */
function broadcast(message) {
  for (const agentId of _subscribers.keys()) {
    publish(agentId, { ...message, to: agentId });
  }
}

/**
 * Returns the list of currently registered agent ids.
 * @returns {string[]}
 */
function registeredAgents() {
  return [..._subscribers.keys()];
}

module.exports = { subscribe, publish, broadcast, registeredAgents };
