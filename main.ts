// Entrypoint the grader runs as `node /bot/main.ts`. All strategy logic
// lives in strategy.ts; this file only wires it to the vendored shim, which
// owns the hello/batch/orders wire protocol slot by slot.

import { runBot } from './vendor/makefun-bot.ts';
import { onBatch } from './strategy.ts';

await runBot({ onBatch });
