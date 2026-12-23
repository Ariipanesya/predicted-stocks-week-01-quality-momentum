// Quality Momentum Week — sandbox entrypoint (program/v1, Node 22).
// Copies the bind receipt to the output directory; live trading runs
// outside the sandbox via bot.mjs against api.predicted.gg.
import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const botDir = process.env.MAKEFUN_BOT_DIR ?? '/bot';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(outputDir, { recursive: true });
// Byte-identical output across the two sandbox runs: a plain copy.
copyFileSync(join(botDir, 'PREDICTED.json'), join(outputDir, 'PREDICTED.json'));
