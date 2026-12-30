import ffmpeg from '@ffmpeg-installer/ffmpeg';
import ffprobe from '@ffprobe-installer/ffprobe';

// Packaged binaries avoid requiring a global FFmpeg installation. An explicit
// executable path in .env can override them; the old bare defaults use bundled tools.
export const ffmpegPath = process.env.FFMPEG_PATH && process.env.FFMPEG_PATH !== 'ffmpeg' ? process.env.FFMPEG_PATH : ffmpeg.path;
export const ffprobePath = process.env.FFPROBE_PATH && process.env.FFPROBE_PATH !== 'ffprobe' ? process.env.FFPROBE_PATH : ffprobe.path;
