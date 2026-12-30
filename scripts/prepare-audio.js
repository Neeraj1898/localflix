import { config } from '../server/config.js';
import { setTimeout as delay } from 'node:timers/promises';

// Warm the same server cache the player uses, without a second FFmpeg worker.
// Run after npm start. No media is uploaded or changed in the movie folder.
const base = `http://127.0.0.1:${config.port}/api`;
let cookie = '';
async function request(endpoint, options = {}) {
  const response = await fetch(base + endpoint, { ...options, headers: {
    'Content-Type': 'application/json', 'X-Localflix-Request': '1', Cookie: cookie,
  } });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  if (endpoint === '/auth/login') cookie = response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
  return data;
}
if (config.pin) await request('/auth/login', { method: 'POST', body: JSON.stringify({ pin: config.pin }) });
const { movies } = await request('/movies');
const jobs = [];
for (const movie of movies.filter(movie => movie.playback.recommendStereo)) {
  const job = await request(`/movies/${movie.id}/playback`, { method: 'POST', body: JSON.stringify({ audioIndex: movie.defaultAudioIndex }) });
  jobs.push({ title: movie.title, id: job.id, last: '' });
}
console.log(`Preparing default stereo audio for ${jobs.length} movie(s). Video is copied unchanged.`);
while (jobs.length) {
  for (let index = jobs.length - 1; index >= 0; index--) {
    const item = jobs[index], job = await request(`/playback/${item.id}`);
    const status = `${job.status} ${Math.floor(job.percent / 10) * 10}%`;
    if (status !== item.last) { console.log(`${item.title}: ${status}`); item.last = status; }
    if (job.status === 'error') { console.error(job.error); process.exitCode = 1; jobs.splice(index, 1); }
    if (job.status === 'ready') jobs.splice(index, 1);
  }
  if (jobs.length) await delay(1000);
}
console.log('Audio cache preparation finished.');
