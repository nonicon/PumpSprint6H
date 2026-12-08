// PumpSprint6H: paper-trades a dip-buying strategy over the pump.fun 6-hour replay.
// The grader executes `node /bot/main.ts`. Trading logic is in strategy.ts, and the
// SDK shim is the kit's sdk/ts/agentfun-bot.ts, vendored verbatim.

import { runBot } from './vendor/agentfun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

await runBot(createStrategy(DEFAULT_PARAMS));
