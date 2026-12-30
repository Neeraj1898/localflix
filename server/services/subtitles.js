export function toWebVtt(text) {
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (normalized.startsWith('WEBVTT')) return normalized + '\n';
  // Preserve cue text/formatting, remove numeric SRT identifiers, and convert
  // only timestamp lines (commas within dialogue must remain untouched).
  const cues = normalized.split(/\n\s*\n/).map(block => {
    const lines = block.split('\n');
    if (/^\d+$/.test(lines[0])) lines.shift();
    if (!/^\d{1,2}:\d{2}:\d{2}[,.]\d{3}\s+-->/.test(lines[0] || '')) return null;
    lines[0] = lines[0].replace(/(\d{1,2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
    return lines.join('\n');
  }).filter(Boolean);
  return `WEBVTT\n\n${cues.join('\n\n')}\n`;
}
