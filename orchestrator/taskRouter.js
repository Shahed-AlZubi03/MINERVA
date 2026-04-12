'use strict';

require('dotenv').config();
const { EventEmitter } = require('events');

/**
 * taskRouter.js
 * Lightweight in-process message bus that routes tasks between named agents.
 * Agents register handlers for capability tags; the router delivers messages
 * and collects responses, emitting lifecycle events for observability.
 */

class TaskRouter extends EventEmitter {
  constructor() {
    super();
    /** @type {Map<string, Function>} */
    this._handlers = new Map();
  }

  /**
   * Registers an agent handler for a given capability tag.
   *
   * @param {string}   capability  - e.g. 'governance', 'security', 'brief'
   * @param {Function} handler     - async (message) => result
   */
  register(capability, handler) {
    if (this._handlers.has(capability)) {
      console.warn(`[TaskRouter] Overwriting existing handler for capability: ${capability}`);
    }
    this._handlers.set(capability, handler);
    this.emit('registered', { capability });
  }

  /**
   * Routes a message to the appropriate capability handler.
   *
   * @param {Object} message
   * @param {string}  message.capability  - Target capability tag
   * @param {string}  message.taskId      - Unique task identifier
   * @param {*}       message.payload     - Arbitrary task payload
   * @returns {Promise<{ taskId: string, capability: string, result: *, error: string|null }>}
   */
  async route(message) {
    const { capability, taskId, payload } = message;
    const handler = this._handlers.get(capability);

    this.emit('task:start', { taskId, capability });

    if (!handler) {
      const error = `No handler registered for capability: ${capability}`;
      this.emit('task:error', { taskId, capability, error });
      return { taskId, capability, result: null, error };
    }

    try {
      const result = await handler(payload);
      this.emit('task:complete', { taskId, capability, result });
      return { taskId, capability, result, error: null };
    } catch (err) {
      const error = err.message || String(err);
      this.emit('task:error', { taskId, capability, error });
      return { taskId, capability, result: null, error };
    }
  }

  /**
   * Returns a list of all registered capability tags.
   * @returns {string[]}
   */
  listCapabilities() {
    return [...this._handlers.keys()];
  }
}

module.exports = new TaskRouter();
