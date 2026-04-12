# capabilities/

This directory is reserved for sprint-specific capability agents.

Each agent module should export a `register(router, memory)` function
that subscribes to its capability tag on the task router and registers
its handlers with persistent memory.

Example skeleton:

```js
'use strict';
// capabilities/policyAgent.js

function register(router, memory) {
  router.subscribe('policy', (msg) => {
    if (msg.type === 'SIGNAL_PROCESSED') {
      // Handle processed policy signals
    }
  });
}

module.exports = { register };
```
