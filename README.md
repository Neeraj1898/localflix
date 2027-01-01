# Localflix

A personal Wi-Fi movie library. React + Vite, Express, and a local SQLite database. Movies are read directly from your configured folder and streamed in byte ranges; they are never uploaded. Use only files you own or are authorized to access.

## This laptop

Your `.env` points to `/Users/neerajsharma/Downloads/MOVIES`. Your existing files are unchanged. After installation/build, double-click **Start Localflix.command** to start the server on macOS. Leave its terminal open while watching. This launcher can use the Node 24 runtime bundled with Codex if your regular Node is too old. For independent terminal use, install Node 24 LTS.

Open **http://localhost:3000** on this laptop. For other devices, use **Connect a device** in the app or the address/QR printed in the server terminal. Never enter `localhost` on your phone: that would refer to the phone itself.

## Beginner setup on another computer

1. Install **Node.js 24 LTS** from [nodejs.org](https://nodejs.org/en/download). Node 22.13+ also works. Check `node --version` and `npm --version` in a new terminal. Node 20 is not supported by this project because it uses Node's built-in SQLite module.
2. Copy this project folder to your laptop. Do not copy another computer's `node_modules`; install fresh dependencies. Open Terminal (macOS/Linux) or PowerShell (Windows), then change into the folder:

   ```sh
   cd "path/to/Personal Netflix"
   npm install
   npm run setup
   ```

3. Open `.env` in a text editor. On macOS, press Command+Shift+. in Finder to show hidden files. Set your movie folder (use your actual username/path):

   ```dotenv
   # macOS
   MEDIA_DIRECTORY="/Users/yourname/Movies"
   # Windows alternative (forward slashes avoid backslash escape confusion)
   # MEDIA_DIRECTORY="D:/Movies"
   # Linux alternative
   # MEDIA_DIRECTORY="/home/yourname/Movies"
   PORT=3000
   ```

   Relative paths resolve from the project folder. The folder must exist and be readable. Subfolders are scanned; hidden files and symbolic links are skipped. The default `./media` folder is available too. Never set your media directory to your entire home directory or disk.

4. Build and run:

   ```sh
   npm run build
   npm start
   ```

5. Keep the server terminal open. Open `http://localhost:3000` on the laptop. Connect your phone/tablet/TV to the **same Wi-Fi**. Type the **Other devices** address printed in the terminal into its browser, including `http://` and `:3000`, or scan the QR code. The server binds to `0.0.0.0`, meaning all IPv4 interfaces, but that is not an address to type into a browser.
6. Leave the laptop awake, powered on, and connected to Wi-Fi. Stop with Ctrl+C. Restart after editing `.env`. New or removed movie files need **Rescan library**, not a server restart.

On Windows, `Start Localflix.bat` starts a previously installed/built copy. On macOS, double-click `Start Localflix.command`. On Linux, use `npm start`.

**Two or more devices use the same server and port.** Open the printed Wi-Fi URL on each device; each player can independently choose, pause, and seek its movie. You do not need a second server or a different port. The launcher and `npm start` detect an already-running Localflix instance and print its connection addresses instead of failing or scanning a second time. Close the new terminal if it says the server is already running; the original server stays active. To apply configuration changes, stop the existing server in its original terminal before starting again. An unrelated application occupying your port still requires stopping that application or choosing a different PORT.

## Cast to an Android TV

Open a movie in Chrome on an Android phone or supported desktop Chrome browser, then choose **Cast** and select your Android TV or Chromecast. The TV and laptop must be on the same Wi-Fi. Localflix sends the original stream or prepared stereo MP4 directly from the laptop; the TV controls are available beside the player. The TV must support the file's codecs. H.264/AAC MP4 is the most compatible option. Localflix uses Google's built-in Cast media receiver, so no custom receiver registration or separate TV app is needed.

Google's Web Sender requires a secure HTTPS page. By default Localflix continues to serve ordinary browser playback over HTTP, and its Cast button explains that HTTPS is required. To enable casting, configure HTTPS. On macOS, install `mkcert` (for example, with `brew install mkcert`), then in the project folder make a certificate for the laptop's current Wi-Fi IP:

```sh
mkdir -p certs
mkcert -install
mkcert -key-file certs/localflix-key.pem -cert-file certs/localflix.pem 192.168.31.202 localhost 127.0.0.1
```

Replace `192.168.31.202` with the IP printed by Localflix. In `.env`, set:

```dotenv
HTTPS_KEY_FILE=./certs/localflix-key.pem
HTTPS_CERT_FILE=./certs/localflix.pem
CAST_STREAM_PORT=3001
```

Restart Localflix and open its printed `https://` Wi-Fi address in Chrome on the Android phone. Trust the mkcert local CA on that phone if Android reports the certificate as untrusted; `mkcert -CAROOT` shows where its CA certificate is stored. Keep the private key and CA private, and regenerate the laptop-IP certificate if that address changes. With HTTPS configured, `PORT` serves the app over HTTPS and port 3001 serves only short-lived Cast media links over HTTP, so the Android TV does not need the phone's local CA installed. If that port is busy, choose another unused `CAST_STREAM_PORT` and allow that port on the home network. Existing HTTP behavior is unchanged unless both HTTPS file settings are configured.

Cast is not supported by Chrome on iPhone/iPad. The Google Cast Web Sender SDK also needs internet access to load. Each stream link is scoped to one movie or prepared playback and expires after 12 hours; it grants no access to Localflix's library or PIN-protected pages.

## Development and checks

```sh
npm run dev          # backend on :3000 + Vite on http://localhost:5173
npm run dev:server   # backend only (watch mode)
npm run dev:client   # frontend only, in a second terminal
npm test            # isolated HTTP integration tests; no personal media modified
npm run build       # compile React into client/dist
npm run check       # tests then production build
```

Vite is intentionally bound to the laptop's loopback interface; use the production build on port 3000 for phone testing. During development, use port 5173 to see live frontend edits. The Vite proxy reads your backend port from `.env`. There are no external fonts, analytics, poster services, or cloud API dependencies at runtime.

See **[docs/BUILD_GUIDE.md](docs/BUILD_GUIDE.md)** for the fourteen ordered build stages, files, complete source listings, terminal commands, validation, and common errors.

## Library and playback

- MP4, M4V, WEBM, MKV, AVI, MOV, including uppercase extensions and nested folders.
- Search titles and filenames; filter formats; sort by file modified date, title, or size. “Recently added” uses file modified time rather than download/import date.
- Same-name local JPG/JPEG/PNG/WEBP posters, for example `Interstellar.mp4` + `Interstellar.jpg`. Without a poster, Localflix creates a decorative title card; it does not pretend to fetch movie artwork or infer movie details.
- Native HTML5 controls: play/pause, seeking, elapsed/total time, volume/mute, fullscreen. Additional speed, subtitle, and Picture-in-Picture controls appear around the video. iOS controls volume through the device. PiP/fullscreen availability depends on the browser, device, and secure-context rules.
- Playback resumes automatically after metadata loads; press Play to begin. “Start over” returns to zero. Items at least 95% complete leave Continue watching. Progress is saved approximately every five seconds, on pause, on leaving the player, and when the page becomes hidden. Sudden device/network loss can lose the last few seconds.
- Progress is stored in `data/localflix.sqlite`, separated by a persistent random browser cookie. It persists across server restarts. **It does not sync between different devices, browsers, or localhost/IP hostnames.** Clearing cookies starts a new viewer. This is a single home library, not a multi-account service.
- Bundled `ffprobe` reads durations, resolution, codecs, audio languages, and channel layouts. Set `ENABLE_PROBE=false` to disable inspection (this also disables stereo options for newly scanned files). Probing is bounded and metadata is cached; an initial scan of a very large library can take longer. `FFPROBE_PATH` and `FFMPEG_PATH` can override the bundled tools with absolute executable paths.
- SQLite contains relative media paths internally; public API responses only expose IDs, filenames, and display metadata.

## Subtitles

Place UTF-8 subtitle files beside their video:

```text
Interstellar.mp4
Interstellar.srt
Interstellar.en.vtt
Interstellar.hi.srt
Interstellar.jpg
```

Rescan and choose a subtitle track from the player dropdown or native captions menu. SRT is converted to WebVTT when requested, without changing the original file. Supported sidecars are limited to 5 MB. Embedded MKV subtitle tracks and automatic language detection are not implemented. Convert non-UTF-8 subtitles in a text editor if characters appear corrupted. The plain same-name track is labelled “Subtitles”; a language suffix gets its own label.

## Format compatibility: direct play, remuxing, transcoding

### Missing dialogue / surround audio

Open the movie and use the **audio menu** below the player. Select **Hindi · Track 1 · Stereo**, **English · Track 2 · Stereo**, or the language/track available in your file. Track numbers come from the file, so they can differ. The selection is remembered for that movie in this browser.

For files whose default soundtrack is multichannel (for example 5.1) or has a commonly unsupported codec, Localflix selects stereo preparation automatically. Known 5.1/7.1 layouts explicitly mix the centre channel into both stereo speakers using normalized coefficients; other channel layouts use FFmpeg's default downmix. This addresses playback that loses the centre dialogue channel. A track lacking dialogue in the source cannot have it reconstructed; try another included language/track if needed.

The first request prepares a local MP4 containing the **unchanged video** and **one selected audio track converted to two-channel AAC**. A progress indicator shows preparation, which can take a few minutes for a large film. Preparation runs one movie at a time. Playback starts after the complete file passes validation, then retains normal byte-range seeking. Other devices reuse the same cached file. Original sound remains available in the selector, and directly compatible stereo audio is not converted unless you choose a stereo track explicitly. Video codecs that cannot be copied into the supported MP4 path keep original playback; universal video transcoding is not implemented.

Files are stored under `data/audio-cache`, capped by `AUDIO_CACHE_GB=20` by default. A prepared MP4 can be close to the original movie's size. The original MOVIES folder is never written to, and nothing is uploaded. Finished files survive restarts; incomplete files are not served. To reclaim space, stop Localflix and remove only generated files inside `data/audio-cache` using Finder/Explorer, then restart. Do not delete your MOVIES folder or the SQLite database. Files will be regenerated when requested again.

To prepare default surround tracks in advance while Localflix is running:

```sh
npm run prepare:audio
```

This command talks to the running server's existing queue, so it does not start competing converters. A source-file change invalidates its old cache key. A missing/changed source still blocks playback of its cache. PIN protection also covers preparation, status and prepared streaming endpoints.

A file extension identifies a **container**, not the video/audio codecs. H.264 video + AAC audio in MP4 is a broadly compatible combination. MKV/AVI and codecs such as DTS/AC-3/HEVC vary across devices; a video may show a picture without audio, or fail entirely. Safari/iOS may reject MKV even when the codecs themselves are supported. Localflix cannot make an unsupported codec playable merely by sending a different MIME type.

**Direct play** sends the original bytes unchanged, with no conversion cost, when Original sound is selected or no preparation is needed. A normal request streams a 200 response; a valid single Range request streams exactly that span with 206, Content-Range, Content-Length, Accept-Ranges and the correct Content-Type. HEAD sends headers only. Invalid/unsatisfiable ranges get 416. Multiple ranges are deliberately ignored and receive a normal streamed 200 response, as HTTP permits. Disk streams use backpressure and close when the browser aborts a request while seeking. Prepared stereo files use the same range implementation.

**Remuxing** changes only the container while copying compatible audio/video streams. It is fast and preserves quality. With FFmpeg installed separately, an H.264/AAC MKV can often become MP4 using:

```sh
ffmpeg -n -i "input.mkv" -map 0:v:0 -map "0:a:0?" -c copy -movflags +faststart "output.mp4"
```

Quote the optional-map argument as `"0:a:0?"` in shells such as zsh that expand `?` as a glob. Embedded subtitles are intentionally excluded from this command; use external SRT/VTT files. Some codecs cannot be copied into an MP4. `-n` refuses to overwrite an existing output.

**Transcoding** re-encodes an unsupported stream. It costs CPU/time and can reduce quality. For a broadly compatible copy:

```sh
ffmpeg -n -i "input.mkv" -map 0:v:0 -map "0:a:0?" -c:v libx264 -crf 20 -preset medium -pix_fmt yuv420p -c:a aac -b:a 192k -movflags +faststart "output.mp4"
```

These are optional, manual command-line examples. Localflix now bundles FFmpeg for its stereo-audio preparation, which copies video rather than re-encoding it. If you want to run the manual commands above, install a global FFmpeg from the [official download page](https://ffmpeg.org/download.html) or invoke a suitable existing installation. Use authorized files, and rescan if you place outputs in the movie folder.

The implemented audio-only preparation lives in `server/services/audio-playback.js`, with a bounded single-worker queue, disk-space checks, complete-file validation and local caching. Future HLS or video-transcoding support can build on this service. Live segment delivery and video re-encoding are **not implemented**; first-time stereo preparation completes before playback.

## PIN, privacy and network limits

Set a PIN or preferably a longer password in `.env`, then restart:

```dotenv
ACCESS_PIN="your-long-private-password"
```

Blank means everyone who can reach the server on your trusted LAN can browse and stream. PIN login is rate-limited to ten failed attempts per client IP per fifteen minutes. Sessions use random HttpOnly, SameSite=Strict cookies, expire after seven days, and are cleared by server restart. Lock the library with the header's logout button. Do not place your password in the QR code or a URL. `.env`, database files, and your movies are excluded from Git.

This uses **HTTP on a trusted home LAN**, so the PIN is access control, not transport encryption. Do not reuse an important account password. Never port-forward this server or expose it directly to the Internet. Disable UPnP/router forwarding rules for it. A separate HTTPS/VPN deployment is outside this project's scope.

Only indexed movie, subtitle, and poster IDs can be requested. The media folder is not mounted as a static directory. Each read revalidates containment and rejects symbolic links; filenames are rendered as React text. Mutation requests require a custom header, no cross-origin API access is enabled, and the server checks Host against loopback/LAN/Bonjour addresses to resist DNS rebinding. The laptop owner and applications with write access to the movie folder remain trusted. Oversized JSON and sidecar files are rejected. PIN sessions and attempt tables have memory limits.

## QR code and Bonjour

The server prints its local IPv4 URLs and a terminal QR. **Connect a device** shows a scannable QR and alternate interface addresses. If VPN, Ethernet, and Wi-Fi are all present, set `ADVERTISE_IP` to your laptop's actual Wi-Fi IPv4 and restart. It must match an existing local interface. A QR contains only the URL, never a secret. It opens the PIN screen if enabled.

Optional Bonjour/mDNS:

```dotenv
ENABLE_MDNS=true
MDNS_NAME=localflix
```

Restart, then try `http://localflix.local:3000`. The app advertises an HTTP service; resolving a `.local` hostname depends on OS, router multicast behavior, conflicts, and browser support. Bonjour is best effort and disabled by default. Direct IP access is always the fallback. If your laptop's IP changes, reopen Connect a device or restart to print a fresh QR. A DHCP reservation in your router can stabilize the address.

## Firewall and connection troubleshooting

- **macOS:** System Settings → Network → Firewall → Options. Allow incoming connections for the Node executable running Localflix. If macOS prompts when starting it, choose Allow. You do not need to turn off the firewall. System Settings → Privacy & Security may require Files and Folders access to Downloads for your terminal/app.
- **Windows:** mark the home Wi-Fi network Private. Allow Node.js JavaScript Runtime through Windows Defender Firewall on **Private** networks. Alternatively, create an inbound TCP rule for port 3000 restricted to the local subnet and Private profile. Leave Public access disabled.
- **Linux:** if using UFW, allow TCP 3000 from your actual home subnet only; for example, `sudo ufw allow from 192.168.1.0/24 to any port 3000 proto tcp`. Adapt the subnet to your network.
- **Find the IP:** macOS System Settings → Wi-Fi → Details → TCP/IP; Windows `ipconfig` (Wi-Fi IPv4); Linux `hostname -I`. The server prints it automatically.
- **Phone cannot connect:** verify the laptop page works first; use the Wi-Fi IP and correct port; disable conflicting VPN routing; avoid guest Wi-Fi/client isolation; keep the laptop awake; check firewall permissions. Smart TVs need a sufficiently capable browser and supported codecs; universal TV support is not guaranteed.
- **Port already in use:** stop the previous Localflix terminal with Ctrl+C, or set `PORT=3001` and restart. Use that port in URLs.
- **Folder not found:** use an absolute directory path, not a video filename. Check `.env` spelling and permissions. Restart after changing configuration. If the root becomes unavailable during a rescan, the previous index is retained and the UI reports an error.
- **Empty library:** check supported extensions and folder permissions; symlinks and hidden folders are intentionally skipped. Click Rescan. Scan warnings appear above the library.
- **Music plays but voices are missing:** select a language with Stereo in the player's audio menu and wait for preparation. The prepared two-channel AAC includes the centre channel. Try an alternate audio language if the source track itself is missing dialogue. Check headphones/speakers if the issue persists across every track.
- **Video fails or has no audio:** stereo preparation remuxes supported video into MP4 and converts audio to AAC. File extension alone does not establish video-codec compatibility; video re-encoding is not automatic. Try H.264/AAC MP4 if needed.
- **Subtitles missing:** use the exact video basename plus optional language suffix and `.srt`/`.vtt`, save as UTF-8, and rescan. Embedded subtitles are not extracted.
- **Progress missing:** use the same browser and server hostname; permit cookies. Progress near the end is treated as finished.
- **“node:sqlite” missing / Vite version errors:** use Node 24 LTS; this laptop's macOS launcher includes a bundled-runtime fallback.
- **Clipboard copy unavailable on phone:** select and copy the address manually. Some browser APIs require HTTPS and are limited on LAN HTTP.

## Project layout

```text
Personal Netflix/
├── server/
│   ├── server.js             # startup, scan, bind, QR, shutdown
│   ├── app.js                # security and route composition
│   ├── config.js
│   ├── routes/{api,stream}.js
│   ├── services/{auth,library,network,probe,subtitles}.js
│   ├── database/store.js    # built-in Node SQLite
│   └── utils/{files,range}.js
├── client/
│   ├── src/{App,main}.jsx
│   ├── src/api.js
│   ├── src/styles.css
│   ├── src/components/
│   ├── src/pages/Player.jsx
│   ├── public/              # local vector artwork; no external requests
│   └── vite.config.js
├── media/                   # default empty folder; yours is configured externally
├── data/                    # local SQLite; generated, gitignored
├── tests/server.test.js
├── docs/BUILD_GUIDE.md
├── scripts/setup.js
├── Start Localflix.command
├── Start Localflix.bat
├── .env.example
├── package.json
└── README.md
```

## API

All protected endpoints use the optional session cookie. Movie IDs never encode absolute filesystem paths. For POST requests, send `Content-Type: application/json` and `X-Localflix-Request: 1`.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/health` | Minimal process health |
| `GET /api/auth/status` | Whether login is required/current session is valid |
| `POST /api/auth/login` | `{ "pin": "…" }` |
| `POST /api/auth/logout` | Invalidate session |
| `GET /api/movies?q=title` | Library metadata and current viewer progress |
| `GET /api/movies/:id` | Movie details |
| `GET, HEAD /api/stream/:id` | Original file, with byte-range support |
| `POST /api/movies/:id/playback` | Prepare/cache selected audio: `{ "audioIndex": 1 }` |
| `GET /api/playback/:id` | Preparation status, percent, error and ready stream URL |
| `GET, HEAD /api/playback/:id/stream` | Prepared MP4 with range support and PIN protection |
| `GET /api/subtitles/:id` | Indexed external subtitle as WebVTT |
| `GET /api/posters/:id` | Indexed local raster poster |
| `POST /api/progress/:id` | `{ "position": 65, "duration": 120 }` |
| `POST /api/library/rescan` | Atomic index refresh; repeated scans limited |
| `GET /api/network` | Local URLs and generated QR data URL |

## Testing on a real phone/tablet

This part requires your physical devices and Wi-Fi. Automated tests cannot verify your firewall, wireless access point, or device decoders.

1. Open the server's Wi-Fi URL in Android Chrome and iPhone/iPad Safari.
2. Search for a movie, open it, press Play, and verify both picture and audio.
3. Seek far forward, then backward. Pause/resume. Check fullscreen, playback speed, volume/device volume, and available PiP.
4. Add a matching authorized SRT/VTT and select it after rescanning.
5. Watch past ten seconds, pause, go back, reopen, and verify resume. Repeat after server restart using the same URL/browser.
6. Test with a large file and two clients at once. Wi-Fi bandwidth and disk throughput determine capacity.
7. Enable a PIN, restart, and verify an unauthenticated device cannot access movies or direct stream URLs. Verify a wrong PIN fails and a correct one unlocks.

## Sources

Implementation references: [Vite setup](https://vite.dev/guide/), [Express API](https://expressjs.com/en/5x/api.html), [HTTP ranges](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Range_requests), [HTML video](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/video), [WebVTT](https://developer.mozilla.org/en-US/docs/Web/API/WebVTT_API/Web_Video_Text_Tracks_Format), [FFmpeg](https://ffmpeg.org/documentation.html)..
