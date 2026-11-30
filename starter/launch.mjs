// `npm run open`: opens the app and returns at once, leaving the window running
// on its own (so a coding agent's command doesn't hang, and closing the terminal
// doesn't close the app). `npm start` opens it attached to the terminal instead,
// which is handier when you want to read its console output.
//
// Arguments pass through to the app: npm run open -- --server=http://localhost:8787

import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const electron = createRequire(import.meta.url)('electron'); // the path to the Electron binary
const { productName = 'the app' } = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'));

const child = spawn(electron, ['.', ...process.argv.slice(2)], { cwd: here, detached: true, stdio: 'ignore' });
child.unref();

// Wait a moment to make sure it didn't fall over on launch.
let exited = null;
child.on('exit', (code) => (exited = code));
setTimeout(() => {
  if (exited !== null) {
    console.error(`${productName} closed right after opening (exit code ${exited}). Run "npm start" to see why.`);
    process.exit(1);
  }
  console.log(`${productName} is open. Run "npm run open" (or "npm start") in this folder to open it again.`);
  process.exit(0);
}, 3000);
