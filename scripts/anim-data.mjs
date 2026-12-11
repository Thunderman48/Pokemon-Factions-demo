// Rewrites src/data/anim.json from the sprites already downloaded (no network). Run: node scripts/anim-data.mjs
import { readFileSync } from 'node:fs';
import { writeAnimData } from './lib/anim-data.mjs';

const manifest = JSON.parse(readFileSync('public/sprites/manifest.json', 'utf8'));
const anim = writeAnimData(manifest);
console.log(JSON.stringify(anim.porygon, null, 1));
