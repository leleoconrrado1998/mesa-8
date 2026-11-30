import { copyFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const project = new URL('./', import.meta.url);
export const output = fileURLToPath(new URL('dist/', project));

export async function build() {
  await mkdir(new URL('dist/vendor/', project), { recursive: true });
  const appFiles = ['index.html', 'styles.css', 'main.js', 'scene.js', 'physics.js', 'sound.js', 'rules.js', 'online.js'];
  const threeFiles = ['three.module.js', 'three.core.js'];
  await Promise.all([
    ...appFiles.map((file) => copyFile(new URL(file, project), new URL(`dist/${file}`, project))),
    ...threeFiles.map((file) => copyFile(new URL(`node_modules/three/build/${file}`, project), new URL(`dist/vendor/${file}`, project))),
    copyFile(new URL('node_modules/three/LICENSE', project), new URL('dist/vendor/LICENSE', project)),
  ]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await build();
  console.log(`Jogo preparado em ${output}`);
}
