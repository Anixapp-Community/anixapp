export function parseMasterM3u8Variants(playlistText, masterUrl) {
  if (!playlistText || typeof playlistText !== 'string') {
    return { variants: [], hasSeparateAudio: false };
  }
  const hasSeparateAudio = /#EXT-X-MEDIA:[^\r\n]*TYPE=AUDIO/i.test(playlistText);
  const lines = playlistText.split(/\r?\n/);
  const variants = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line.startsWith('#EXT-X-STREAM-INF:')) continue;
    const resMatch = /RESOLUTION=\d+x(\d+)/i.exec(line) ?? /(?:,|:)NAME="?(\d{3,4})p\b/i.exec(line);
    const bwMatch = /BANDWIDTH=(\d+)/i.exec(line);
    let uri = '';
    for (let j = i + 1; j < lines.length; j += 1) {
      const candidate = lines[j].trim();
      if (!candidate) continue;
      if (candidate.startsWith('#EXT-X-STREAM-INF:')) break;
      if (!candidate.startsWith('#')) {
        uri = candidate;
        break;
      }
    }
    const height = resMatch ? Number(resMatch[1]) : 0;
    const bandwidth = bwMatch ? Number(bwMatch[1]) : 0;
    let absUrl = uri;
    try {
      if (uri) absUrl = new URL(uri, masterUrl).href;
    } catch { continue; }
    if (height > 0 && /^(?:https?|anix-stream):\/\//i.test(absUrl)) {
      variants.push({ height, bandwidth, url: absUrl });
    }
  }
  variants.sort((a, b) => b.height - a.height || b.bandwidth - a.bandwidth);
  return { variants, hasSeparateAudio };
}
