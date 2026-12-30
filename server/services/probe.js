import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const exec = promisify(execFile);

export function streamDuration(stream) {
  const direct = Number(stream?.duration);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const match = /^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(stream?.tags?.DURATION || '');
  return match ? Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) : null;
}

// Metadata includes every audio stream so browsers do not silently choose the
// wrong language or lose the centre channel in a multichannel soundtrack.
export class Probe {
  constructor(config) { this.config = config; this.available = null; }
  async inspect(filename) {
    if (!this.config.enableProbe || this.available === false) return {};
    try {
      const { stdout } = await exec(this.config.ffprobePath, [
        '-v', 'error', '-show_entries', 'format=duration:stream=index,codec_name,codec_type,width,height,channels,channel_layout,duration:stream_tags=language,title,DURATION:stream_disposition=default',
        '-of', 'json', filename,
      ], { timeout: 10000, maxBuffer: 512 * 1024, windowsHide: true });
      this.available = true;
      const metadata = JSON.parse(stdout);
      const video = metadata.streams?.find(stream => stream.codec_type === 'video');
      const audioStreams = metadata.streams?.filter(stream => stream.codec_type === 'audio') || [];
      const audio = audioStreams.find(stream => stream.disposition?.default) || audioStreams[0];
      const duration = Number(metadata.format?.duration);
      return { duration: Number.isFinite(duration) && duration > 0 ? duration : null,
        videoCodec: video?.codec_name, audioCodec: audio?.codec_name,
        width: video?.width, height: video?.height, videoStreamIndex: video?.index, videoDuration: streamDuration(video),
        audioTracks: audioStreams.map(stream => ({ index: stream.index, codec: stream.codec_name,
          channels: stream.channels, layout: stream.channel_layout || '', language: stream.tags?.language || 'und',
          title: stream.tags?.title || '', duration: streamDuration(stream), default: Boolean(stream.disposition?.default) })),
        defaultAudioIndex: audio?.index, probeVersion: 3 };
    } catch (error) {
      if (error.code === 'ENOENT') this.available = false;
      return {};
    }
  }
}
