#!/usr/bin/env node
/**
 * Build the public SIMULATION demo into ./demo-site (for GitHub Pages or any static host).
 * Contains only app/ plus config/simulation.config.js as config.js. Fictional data only.
 * Never use this for the production terminal.
 */
import { cpSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'demo-site');
rmSync(out, { recursive: true, force: true });
cpSync(join(root, 'app'), out, { recursive: true });
cpSync(join(root, 'config', 'simulation.config.js'), join(out, 'config.js'));
writeFileSync(join(out, '.nojekyll'), '');
console.log(`Simulation demo built → ${out}`);
