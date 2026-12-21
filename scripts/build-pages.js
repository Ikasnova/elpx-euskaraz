import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT_DIR, 'dist-pages');

await fs.rm(OUT_DIR, { recursive: true, force: true });
await fs.mkdir(path.join(OUT_DIR, 'references'), { recursive: true });
await fs.mkdir(path.join(OUT_DIR, 'samples'), { recursive: true });

// Bundle the full .elpx + euskaraz v2.0 engine into a single browser ESM module
await esbuild.build({
  entryPoints: [path.join(ROOT_DIR, 'src', 'browser', 'browser-api.js')],
  outfile: path.join(OUT_DIR, 'browser-engine.js'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2022'],
  minify: true,
  sourcemap: false,
  define: {
    'process.env.NODE_ENV': '"production"'
  }
});

// Copy frontend files, editable reference glossaries, and sample .elpx
const copyTasks = [
  ['public/index.html', 'index.html'],
  ['public/styles.css', 'styles.css'],
  ['public/app.js', 'app.js'],
  ['references/glosario.md', 'references/glosario.md'],
  ['references/estudio-comparativo-robotika.md', 'references/estudio-comparativo-robotika.md'],
  ['samples/robotika-demo.elpx', 'samples/robotika-demo.elpx']
];

for (const [srcRel, dstRel] of copyTasks) {
  await fs.copyFile(path.join(ROOT_DIR, srcRel), path.join(OUT_DIR, dstRel));
}

await fs.writeFile(path.join(OUT_DIR, '.nojekyll'), '', 'utf8');

const stat = await fs.stat(path.join(OUT_DIR, 'browser-engine.js'));
console.log(`Build estático para GitHub Pages generado en: ${OUT_DIR}`);
console.log(`  - browser-engine.js: ${(stat.size / 1024).toFixed(1)} KB`);
