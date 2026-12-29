'use strict';

const { isCustomSourceId } = require('./custom-sources.mjs');
const { directMediaUrl } = require('./direct-media.mjs');
const { mediaFormat, selectDownloadUrl } = require('./download-adaptive');

// Ask the local catalog for a fresh direct target, not a playback ticket. The
// official API does not know the synthetic ids assigned to custom providers.
async function resolveEpisodeDownload(release, job, catalog = require('./custom-sources-node').getCustomSources) {
  const { releaseId, sourceId, episodePosition, qualityKey, signal } = job;
  if (signal?.aborted) return null;
  const data = isCustomSourceId(sourceId)
    ? await (await catalog()).getEpisode(release, releaseId, sourceId, episodePosition, false)
    : await release.getEpisode(releaseId, sourceId, episodePosition);
  const episode = data?.episode;
  if (!episode || signal?.aborted) return null;
  const embed = directMediaUrl(episode.directUrl) || directMediaUrl(episode.url);
  // Verified provider choices are authoritative: AnimeVost may keep a larger
  // raw list containing renditions already rejected by its availability probe.
  const verified = episode.qualityMap && typeof episode.qualityMap === 'object' && Object.keys(episode.qualityMap).length;
  const qualityMap = { ...(verified ? episode.qualityMap : episode.qualities) };
  const target = embed && new URL(embed);
  const sibnet = target && /(?:^|\.)sibnet\.ru$/i.test(target.hostname) && target.pathname === '/shell.php';
  const direct = target && (sibnet ? !!target.searchParams.get('video_pid') : (
    mediaFormat(embed) !== 'direct' || /\.(mp4|webm|mov|mkv|m4v)$/i.test(target.pathname)
    || episode.directUrl || (isCustomSourceId(sourceId) && episode.iframe === false)
  ));
  if (direct && mediaFormat(embed) !== 'direct' && !Object.values(qualityMap).some(u => directMediaUrl(u) === embed)) {
    qualityMap.auto ??= embed;
  }
  let source = episode;
  let url = selectDownloadUrl({ url: direct ? embed : '', qualityMap, qualityKey });
  if (!url && embed) {
    const local = await require('./direct-video-link').getDirectVideoLink(embed);
    if (signal?.aborted) return null;
    source = local?.directUrl ? local : await require('./stream-resolve-remote').resolveViaAnixback(embed);
    url = selectDownloadUrl({ url: source?.directUrl, qualityMap: source?.qualityMap, qualityKey });
  }
  if (!url || signal?.aborted) return null;
  return { url, skip: source?.skip ?? episode.skip, downloadHeaders: { ...episode.downloadHeaders, ...source?.downloadHeaders } };
}

module.exports = { resolveEpisodeDownload };
