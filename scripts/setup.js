import { copyFile, mkdir } from 'node:fs/promises';
import { constants } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = new URL('../', import.meta.url);
await mkdir(new URL('media/', root), { recursive: true });
await mkdir(new URL('data/', root), { recursive: true });
try {
  await copyFile(new URL('.env.example', root), new URL('.env', root), constants.COPYFILE_EXCL);
  console.log('Created .env. Set MEDIA_DIRECTORY to your movie folder.');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.log('Keeping your existing .env configuration.');
}
console.log(`Project: ${fileURLToPath(root)}\nNext: npm run build && npm start`);
