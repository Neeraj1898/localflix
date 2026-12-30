# Verification — 6 October 2026

## Automated

- Node 24.19 runtime; clean dependency install with 0 reported npm vulnerabilities at installation.
- Production build passed using Vite 7.3.7.
- Final Node test run: **16 passed, 0 failed** (including nested HTTP integration cases).
- Tested real TCP responses for bounded/suffix/open ranges, EOF clamping, zero-byte files, 200/206/416, HEAD, If-Range, exact response bytes and content headers.
- Tested recursive scanning, stable opaque IDs, hidden/symlink exclusion, no public filesystem paths, indexed-only assets, SRT conversion, progress validation and persistence, per-browser progress separation, missing files, failed scan recovery, and rescan pruning.
- Tested file/parent symlink replacement after scanning, path traversal attempts, hostile Host rejection, mutation protection, optional PIN protection of every media endpoint, session logout and failed-login limiting.

## Running app on this laptop

- Configured media root: the user-provided MOVIES folder. Five existing MKV files indexed (approximately 13.7 GiB, displayed as GB in the UI). Originals unchanged.
- Express running on `0.0.0.0:3000`.
- Both `http://localhost:3000` and `http://192.168.1.34:3000` loaded successfully in the app's desktop browser.
- One actual MKV decoded and played with visible moving video. Browser reported 1920×800 resolution, duration 6362.453 seconds, and readyState 4. Sound output was not independently verified.
- Seeking returned to readyState 4. Pausing and reopening restored the saved 1:55 position, including after restarting the server. Test progress was then reset using Start over.
- Search reduced the library to one matching movie. Applying an incompatible format filter showed a no-results state. Clearing filters restored the library.
- Rescan completed successfully. Connection dialog showed a generated QR and the current Wi-Fi URL.
- Desktop and phone-width rendering inspected. At a 390 px viewport, the document width was 390 px with all five cards present: no horizontal overflow.

## Not verified / scope limits

- No physical Android, iPhone, iPad, tablet, or smart-TV testing; user must test actual Wi-Fi and decoder behavior.
- No guarantee of Safari/iOS MKV playback. No automatic remuxing or transcoding. Manual FFmpeg examples are in the README.
- ffprobe is not installed on this laptop; library duration/codec inspection remains optional. The native player reads duration for compatible files.
- No external subtitle/poster sidecars existed in the user's folder. Their server handling was tested with isolated fixtures; actual movie sidecar rendering requires adding an authorized matching sidecar.
- Bonjour is implemented but disabled and was not exercised on this network.
- Windows/Linux installation and firewall rules are documented, not physically tested.
- PIN implementation passed integration tests, but the user's running server has PIN disabled until ACCESS_PIN is configured.

The server's IP may change when the laptop reconnects. Use Connect a device for the current address. Keep the laptop awake and the server running.

## Follow-up: duplicate launch and multiple devices

- Updated the launchers and npm start to detect an existing Localflix server before opening SQLite or rescanning.
- Verified the new launcher against the already-running server: it exited successfully and printed the connection URLs instead of a port-busy error.
- The latest Wi-Fi address detected during this check was `http://192.168.31.202:3000`; the earlier address above belongs to the original verification session.
- Final expanded suite: **18 passed, 0 failed**, including independent simultaneous range requests from two clients and detection of current/legacy Localflix without misidentifying an unrelated service.
- Both devices should use the same server URL and port. No extra server or port is required. Physical two-device playback remains a user-device check.

## Follow-up: missing dialogue and stereo audio

- Inspected all five actual files with bundled ffprobe. Four default audio tracks are AAC 5.1; the remaining file defaults to stereo Hindi and also has a Telugu 5.1 track. Several files contain separate Hindi and English tracks.
- Added audio-language selection and default stereo AAC preparation for multichannel sound. Known surround layouts explicitly include centre audio in both speakers with normalized coefficients. Video is copied unchanged into a locally cached MP4; original files are not edited.
- Prepared the default Hindi stereo versions of all four surround movies successfully. ffprobe confirmed one two-channel AAC track and H.264 video in every output. Other selected languages are prepared on demand.
- Corrected a duration validation issue found in Evil Dead Burn: a subtitle ends about seven seconds after the actual audio/video. Validation now compares the selected audio/video streams, not the discarded subtitle duration. Added a regression fixture with a deliberately late subtitle.
- **20 automated tests passed, 0 failed.** The generated surround fixture has sound only in the centre channel. Decoded output has nonzero, equal sound in both stereo channels. Tests also compare encoded video-packet hashes (unchanged), check the original file hash (unchanged), exercise alternate audio language, cached byte ranges, PIN protection, cache reuse, and source-symlink rejection.
- Production frontend build passed. The actual prepared Baby Do Die Do MP4 loaded with readyState 4 and duration 7317.63 seconds. Switching original → stereo retained the 83.30-second playback position. The UI shows Hindi · Track 1 · Stereo.
- These checks verify the mix and decoded playback, not a subjective listening test on the user's device. Actual speaker/headphone output and a source soundtrack lacking dialogue cannot be verified or repaired by a centre-channel mix alone. The user should refresh the player and try a Stereo option in the desired language.

Earlier notes saying FFmpeg was absent or audio transcoding was unimplemented describe the initial build and are superseded by this audio update. Live video transcoding is still not implemented.
