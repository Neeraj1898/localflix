import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const steps = [
  {
    title: 'Architecture and folder structure',
    explanation: 'The browser talks to a single Express origin. Express serves both the built React app and protected API endpoints. The scanner indexes metadata in SQLite; video bytes flow from a file stream directly into the HTTP response. No movie bytes go into SQLite or a cloud service. The media root is configuration, not a browser-supplied path.',
    files: ['package.json', '.gitignore', '.env.example', 'scripts/setup.js'],
    commands: 'npm install\nnpm run setup',
    test: 'Verify .env, media/, and data/ exist. Use Node 24 LTS. Set MEDIA_DIRECTORY to an existing folder containing authorized videos. Never replace an existing .env without checking it.',
    errors: 'An old Node version cannot load node:sqlite. Install Node 24 LTS. For npm registry errors, check Internet access during installation; runtime use is local.'
  },
  {
    title: 'Backend server',
    explanation: 'Configuration is read from the project-root .env. Startup scans first, then binds Express to 0.0.0.0. The server handles startup errors and closes streaming connections cleanly on Ctrl+C.',
    files: ['server/config.js', 'server/server.js', 'server/app.js'],
    commands: 'npm run dev:server\n# In a second terminal:\ncurl http://localhost:3000/api/health',
    test: 'After all referenced service files below are present, expect {"status":"ok"}. This workbook lists the complete integrated files by learning stage, so create the backend files from steps 2–5 and 9–12 before starting it; there are no stubbed imports.',
    errors: 'EADDRINUSE means another process is using PORT. Stop the old server or change PORT in .env. ENOENT at startup usually means MEDIA_DIRECTORY does not exist.'
  },
  {
    title: 'Movie folder scanner',
    explanation: 'Walk subfolders, skip hidden entries and symbolic links, allow known video extensions, create deterministic opaque IDs, and detect same-name poster/subtitle sidecars. A rescan prepares a new index before replacing the current one. Bundled ffprobe reads duration and all audio languages/channel layouts.',
    files: ['server/services/library.js', 'server/services/probe.js', 'server/services/media-tools.js'],
    commands: 'curl http://localhost:3000/api/movies',
    test: 'Add a video you own to the configured folder and rescan. Expect a stable ID, a display title, size, format, and modified time. Repeated scans preserve its ID. Public responses must not contain absolute paths.',
    errors: 'Empty libraries often mean a wrong folder, unreadable files, unsupported extensions, or symlinks. Durations can be null without ffprobe; playback still works for browser-supported codecs.'
  },
  {
    title: 'Movie API',
    explanation: 'Expose library/detail, asset, progress, rescan, and network endpoints. Read movie IDs only from the index. All non-public API endpoints share optional PIN authentication. POST requests require a custom header.',
    files: ['server/routes/api.js'],
    commands: 'curl http://localhost:3000/api/movies\ncurl -X POST -H "X-Localflix-Request: 1" -H "Content-Type: application/json" -d "{}" http://localhost:3000/api/library/rescan',
    test: 'Use an ID from the list in /api/movies/ID. A made-up ID should return 404. With a PIN enabled, unauthenticated list, detail, stream, subtitle, and poster requests should return 401.',
    errors: '403 on a manual POST means the protection header is missing. 429 on rescan means requests are too close together. In Windows PowerShell use curl.exe where curl is an alias.'
  },
  {
    title: 'HTTP Range video streaming',
    explanation: 'Parse single HTTP byte ranges, handle suffix/open-ended ranges, clamp ends to EOF, support HEAD and If-Range, and send correct 206/416 headers. Stream through Node pipeline for backpressure and abort cleanup. A no-range request is still streamed from disk, never read entirely into RAM.',
    files: ['server/utils/range.js', 'server/routes/stream.js'],
    commands: 'curl -i -H "Range: bytes=0-15" http://localhost:3000/api/stream/REPLACE_WITH_MOVIE_ID\ncurl -I http://localhost:3000/api/stream/REPLACE_WITH_MOVIE_ID',
    test: 'Replace REPLACE_WITH_MOVIE_ID with the ID returned by /api/movies. Expect 206, Content-Range: bytes 0-15/TOTAL, Accept-Ranges: bytes, and Content-Length: 16. A range past EOF returns 416; a HEAD request sends no body. Automated tests exercise exact returned bytes.',
    errors: 'If seeking fails, confirm the browser actually supports the file codec/container, then inspect range headers. Changing MIME type does not convert a codec. No-range and deliberately ignored multi-range requests use 200 by design.'
  },
  {
    title: 'React frontend',
    explanation: 'Build an offline-first dark library with responsive cards, a featured movie, useful empty states, connection/setup dialogs, and accessible controls. Artwork is local SVG or a same-name poster; no external catalog requests are made.',
    files: ['client/vite.config.js', 'client/index.html', 'client/src/main.jsx', 'client/src/App.jsx', 'client/src/api.js', 'client/src/styles.css', 'client/src/components/MovieCard.jsx', 'client/src/components/Dialog.jsx', 'client/src/components/SetupDialog.jsx', 'client/public/favicon.svg', 'client/public/cinema.svg', 'client/public/fonts.css'],
    commands: 'npm run dev\n# Or the normal LAN version:\nnpm run build\nnpm start',
    test: 'Open localhost:5173 for live development, or localhost:3000 after building/restarting. Check a narrow phone viewport and a desktop viewport. Empty libraries should explain folder setup; real files should produce cards.',
    errors: 'A backend-only message at port 3000 means the frontend was not built before startup. For stale frontend code, rebuild and refresh. Missing API responses on 5173 usually mean the backend is not running.'
  },
  {
    title: 'Video player',
    explanation: 'Use native HTML5 controls, speed, subtitles, fullscreen, PiP, and an audio-language selector. Surround tracks default to a stereo AAC mix that includes the centre channel. A local queued job copies the video unchanged into a checked, cached MP4; original playback remains available. The first preparation completes before playback and is shown in the UI.',
    files: ['client/src/pages/Player.jsx', 'server/services/audio-playback.js', 'scripts/prepare-audio.js'],
    commands: 'npm run build\nnpm start',
    test: 'Play a compatible MP4, seek forward/back, pause, change speed, mute, use fullscreen, and test PiP where supported. Test a real movie too; a tiny byte fixture validates HTTP but is not a decodable video.',
    errors: 'No picture/audio often indicates a codec limitation. Safari may reject MKV. iOS volume is controlled on the device. Browser APIs such as PiP can be unavailable on LAN HTTP.'
  },
  {
    title: 'Search',
    explanation: 'App.jsx performs immediate case-insensitive title/filename filtering, format filtering, and sorting. The backend also supports ?q= for API callers. Full filenames remain searchable even when display titles omit quality suffixes.',
    files: [],
    commands: 'curl "http://localhost:3000/api/movies?q=holiday"',
    test: 'Search for a known title and filename fragment. Try a term with zero matches, clear it, choose MKV/MP4 filters, and change sorting. Cmd/Ctrl+K focuses search.',
    errors: 'A format filter remains active while searching; clear both to see the entire collection. Recently added sorts by source file modified time, not an external movie-release date.'
  },
  {
    title: 'Continue watching',
    explanation: 'SQLite stores per-browser progress; the random viewer cookie survives server restarts. Player.jsx saves on timed updates, pause, page hiding, and exit. Returning to a partially watched movie restores the saved timestamp. At 95% complete it leaves the continue row.',
    files: ['server/database/store.js'],
    commands: 'npm test',
    test: 'Watch more than ten seconds, pause, go back, and reopen the movie. Expect a resume message and restored position. Restart the server and repeat using the same browser and hostname. The database tests also reopen a second SQLite connection to verify persistence.',
    errors: 'Progress is not shared across devices or different hostnames. Clearing cookies creates a new viewer. Killing a device without a final network request may lose the last few seconds.'
  },
  {
    title: 'Subtitles',
    explanation: 'The scanner registers same-name .srt/.vtt files and language-suffixed variants. The subtitle route safely reads a bounded file and sends WebVTT. Only timestamp commas are converted; dialogue commas remain intact. Player track selection switches native TextTrack modes.',
    files: ['server/services/subtitles.js'],
    commands: 'npm test\n# Put Movie.srt beside Movie.mp4, then use Rescan library.',
    test: 'Create a UTF-8 SRT with a cue during the first few seconds, rescan, choose the track, and play that timestamp. Verify existing .vtt files also work. Original sidecars must remain unchanged.',
    errors: 'A wrong basename or non-UTF-8 text can hide or corrupt subtitles. Embedded MKV tracks are not extracted. Sidecars larger than 5 MB are rejected.'
  },
  {
    title: 'QR code and network discovery',
    explanation: 'Enumerate local IPv4 interfaces, generate an entirely local QR code, and provide a device-connection panel. Optional Bonjour advertises an HTTP service. Direct IP is always available; mDNS resolution is best effort.',
    files: ['server/services/network.js', 'client/src/components/ConnectDialog.jsx'],
    commands: 'npm start\n# Optional .env settings: ENABLE_MDNS=true and MDNS_NAME=localflix',
    test: 'Open Connect a device and scan the QR with a phone on the same Wi-Fi. The URL should be the laptop Wi-Fi IP, not 0.0.0.0 or the phone localhost. For multiple interfaces, choose ADVERTISE_IP in .env.',
    errors: 'Guest Wi-Fi/client isolation, VPN routes, laptop sleep, and firewalls can block access. .local names vary by OS/router and may conflict. Use the printed IPv4 address as fallback.'
  },
  {
    title: 'Security',
    explanation: 'Revalidate file containment on each read; reject symlinks and unknown IDs. Protect mutation requests, check Host, set browser security headers, bound input sizes, and add optional rate-limited PIN sessions. Trust the laptop owner; the threat model is remote LAN requests, not hostile local administrators.',
    files: ['server/utils/files.js', 'server/services/auth.js'],
    commands: 'npm test\n# Set ACCESS_PIN in .env and restart with npm start to enable locking.',
    test: 'Confirm /api/stream/unknown returns 404, traversal paths fail, symlink replacements cannot serve outside files, a hostile Host is rejected, and all media routes require authentication when the PIN is configured. Tests cover these cases without touching your media.',
    errors: 'HTTP is not encrypted. Use a separate LAN-only password and never expose the service to the Internet. Login attempts are limited; repeated wrong guesses lock that client IP for up to fifteen minutes. Server restart invalidates sessions.'
  },
  {
    title: 'Testing on phone and tablet',
    explanation: 'Automated HTTP tests validate bytes, status codes, persistence, scanning, and authorization. Browser testing validates rendering and media decoding. Physical phone/tablet tests are still needed for Wi-Fi, mobile Safari, audio, and hardware-specific playback.',
    files: ['tests/server.test.js', 'tests/start.test.js', 'tests/audio.test.js'],
    commands: 'npm run check\n# Then open the laptop Wi-Fi URL on each physical device.',
    test: 'Follow the real-device checklist in README.md. Test Android Chrome and iPhone/iPad Safari, QR connection, search, long seeks, subtitles, resume after restart, and two simultaneous streams. A responsive desktop viewport does not prove a real mobile decoder works.',
    errors: 'Passing server tests does not imply every MKV codec works. If the server works on the laptop but not the phone, inspect Wi-Fi isolation/firewall first. Never disable the whole firewall just to test.'
  },
  {
    title: 'Packaging and final setup',
    explanation: 'Use the lockfile for reproducible dependency installation, a production Vite build served by Express, platform launchers, and a clear README. Keep movies, credentials, and SQLite out of Git. No cloud hosting or uploads are involved.',
    files: ['scripts/start.js', 'server/services/running-server.js', 'Start Localflix.command', 'Start Localflix.bat', 'README.md'],
    commands: 'npm ci\nnpm run setup\nnpm run check\nnpm start',
    test: 'On a clean machine with Node 24, install with npm ci, configure the folder, build, and start. Verify both localhost and LAN URLs. On this Mac, the .command launcher can use Codex’s bundled Node if necessary.',
    errors: 'Do not copy node_modules across operating systems. The launcher expects installation/build to have completed. Keep the server terminal open and the laptop awake.'
  },
];
let output = '# Localflix: complete fourteen-step build workbook\n\n';
output += 'The source files are already created in this project. This workbook gives their full contents in implementation order so you can inspect, learn, or recreate the app. Paths below are relative to the project root. The checked-in package-lock.json is generated by npm and is not duplicated here. Your private .env is intentionally excluded; start from .env.example.\n\n';
output += 'For each stage, read the purpose, create the listed files at their exact paths, and use its verification steps. Shared files appear once, at their first stage; subsequent stages identify the already-included file implementing that feature. Run backend checkpoints once all of its imported services are present.\n\n';
for (let index = 0; index < steps.length; index++) {
  const step = steps[index];
  output += `## Step ${index + 1} — ${step.title}\n\n${step.explanation}\n\n`;
  output += `**Commands** (run from the project folder):\n\n\`\`\`sh\n${step.commands}\n\`\`\`\n\n**Verify before moving on:** ${step.test}\n\n**Common errors:** ${step.errors}\n\n`;
  for (const file of step.files) {
    const code = await readFile(path.join(root, file), 'utf8');
    const extension = path.extname(file).slice(1);
    const language = { js: 'javascript', jsx: 'jsx', css: 'css', svg: 'xml', html: 'html', json: 'json', md: 'markdown', command: 'bash', bat: 'bat' }[extension] || 'text';
    const fence = file.endsWith('.md') ? '````' : '```';
    output += `### Create \`${file}\`\n\nSave the following complete content to this file:\n\n${fence}${language}\n${code.trimEnd()}\n${fence}\n\n`;
  }
}
await mkdir(path.join(root, 'docs'), { recursive: true });
await writeFile(path.join(root, 'docs/BUILD_GUIDE.md'), output);
console.log('Wrote docs/BUILD_GUIDE.md with full source for all fourteen steps.');
