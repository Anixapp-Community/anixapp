'use strict';

const fs = require('fs');
const {
  parseKodikSkipButton, normalizeSkipMarks, rangeFromUnknown, isVoiceoverIntro, classifySkipRanges,
} = require('./episode-marks.mjs');

function skipFromLibriaEpisode(ep) {
  return normalizeSkipMarks(ep);
}

function skipSidecarPath(filePath) {
  return `${filePath}.anixskip`;
}

function writeSkipSidecar(filePath, skip) {
  const n = normalizeSkipMarks(skip);
  if (!filePath || !n) return false;
  try {
    fs.writeFileSync(skipSidecarPath(filePath), JSON.stringify(n), 'utf8');
    return true;
  } catch {
    return false;
  }
}

function readSkipSidecar(filePath) {
  if (!filePath) return null;
  try {
    if (!fs.existsSync(skipSidecarPath(filePath))) return null;
    const raw = JSON.parse(fs.readFileSync(skipSidecarPath(filePath), 'utf8'));
    return normalizeSkipMarks(raw);
  } catch {
    return null;
  }
}

module.exports = {
  parseKodikSkipButton,
  skipFromLibriaEpisode,
  normalizeSkipMarks,
  rangeFromUnknown,
  writeSkipSidecar,
  readSkipSidecar,
  isVoiceoverIntro,
  classifySkipRanges,
};
