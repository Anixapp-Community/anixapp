import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CUSTOM_SOURCES_PATH = path.join(ROOT_DIR, 'electron/lib/custom-sources.mjs');
const DIRECT_VIDEO_PATH = path.join(ROOT_DIR, 'electron/lib/direct-video-link.js');

function normalizeTeamKey(value) {
  return String(value ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

function parseCustomSourceMetadata(sourceText) {
  const baseMatch = /const\s+SOURCE_BASE\s*=\s*([\d_]+)\s*;/.exec(sourceText);
  const strideMatch = /const\s+SOURCE_STRIDE\s*=\s*([\d_]+)\s*;/.exec(sourceText);
  assert.ok(baseMatch, 'SOURCE_BASE constant must exist in custom-sources.mjs');
  assert.ok(strideMatch, 'SOURCE_STRIDE constant must exist in custom-sources.mjs');

  const sourceBase = Number(baseMatch[1].replace(/_/g, ''));
  const sourceStride = Number(strideMatch[1].replace(/_/g, ''));

  const indexMatches = [...sourceText.matchAll(/const\s+([A-Z0-9_]+_INDEX)\s*=\s*(\d+)\s*;/g)];
  const namedIndices = Object.fromEntries(indexMatches.map((m) => [m[1], Number(m[2])]));

  const teamAliasesMatch = /const\s+TEAM_ALIASES\s*=\s*\{([\s\S]*?)\};/.exec(sourceText);
  assert.ok(teamAliasesMatch, 'TEAM_ALIASES map must exist in custom-sources.mjs');

  const teamAliases = {};
  for (const rawLine of teamAliasesMatch[1].split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('//')) continue;
    const entry = /^(['"]?[\p{L}\p{N}_-]+['"]?)\s*:\s*(['"])([\p{L}\p{N}_-]+)\2\s*,?$/u.exec(line);
    if (!entry) continue;
    const key = entry[1].replace(/^['"]|['"]$/g, '');
    teamAliases[key] = entry[3];
  }

  return { sourceBase, sourceStride, namedIndices, teamAliases };
}

describe('Sources Registry & Routing Integrity Audit', () => {
  it('1. validates unique SOURCE_BASE + dubberId * SOURCE_STRIDE + index IDs across indices 1..16 without collisions', async () => {
    const customSourcesText = await fs.readFile(CUSTOM_SOURCES_PATH, 'utf8');
    const customSourcesMod = await import('../electron/lib/custom-sources.mjs');
    const { sourceBase, sourceStride, namedIndices } = parseCustomSourceMetadata(customSourcesText);

    assert.equal(sourceBase, 100_000_000);
    assert.equal(sourceStride, 20);

    const expectedProviderIndices = {
      ANIME_LIB_INDEX: 4,
      DREAMCAST_INDEX: 7,
      ANIMEGO_INDEX: 8,
      SHIZA_INDEX: 10,
      ANIMAUNT_INDEX: 11,
      ANISTAR_INDEX: 12,
      ANIDUB_INDEX: 13,
      ANIMEJOY_INDEX: 14,
      TELEGRAM_INDEX: 15,
      TORRSERVER_INDEX: 16,
    };

    for (const [constName, expectedValue] of Object.entries(expectedProviderIndices)) {
      assert.equal(namedIndices[constName], expectedValue, `${constName} must equal ${expectedValue}`);
    }

    // Все индексы провайдеров (1..16 + legacy 0..6) обязаны быть строго меньше SOURCE_STRIDE
    for (const [constName, index] of Object.entries(namedIndices)) {
      assert.ok(index >= 0 && index < sourceStride, `${constName}=${index} must be < SOURCE_STRIDE (${sourceStride})`);
    }

    const usedIds = new Set();
    const dubberIds = [1, 2, 10, 33, 500, 1_000_000_000, 1_999_999_999];

    for (const dubberId of dubberIds) {
      for (let index = 1; index <= 16; index += 1) {
        const sourceId = sourceBase + dubberId * sourceStride + index;
        assert.equal(
          usedIds.has(sourceId),
          false,
          `Duplicate sourceId collision detected: dubberId=${dubberId}, index=${index}, id=${sourceId}`,
        );
        usedIds.add(sourceId);

        assert.equal(
          Math.floor((sourceId - sourceBase) / sourceStride),
          dubberId,
          `Reverse dubberId lookup mismatch for index=${index}`,
        );
        assert.equal(
          (sourceId - sourceBase) % sourceStride,
          index,
          `Modulo index lookup mismatch for index=${index}`,
        );
        assert.equal(customSourcesMod.isCustomSourceId(sourceId), true);
        assert.equal(
          customSourcesMod.supportsSourceWebPlayer(sourceId),
          index === 1,
          `supportsSourceWebPlayer mismatch at index=${index}`,
        );
      }
    }
  });

  it('2. audits TEAM_ALIASES normalization, target validity, and absence of cycles or dead-end links', async () => {
    const customSourcesText = await fs.readFile(CUSTOM_SOURCES_PATH, 'utf8');
    const domains = await import('../electron/lib/source-domains.mjs');
    const telegram = await import('../electron/lib/providers/telegram.mjs');
    const { teamAliases } = parseCustomSourceMetadata(customSourcesText);

    const entries = Object.entries(teamAliases);
    assert.ok(entries.length >= 30, 'TEAM_ALIASES must cover official studios, custom sources, and Telegram channels');

    const officialCanonicalTargets = new Set(['aniliberty', 'jamclub']);
    const telegramChannels = new Set(
      Object.values(telegram.TELEGRAM_STUDIO_CHANNELS).map((entry) => normalizeTeamKey(entry.channel)),
    );

    for (const [aliasKey, target] of entries) {
      assert.equal(
        aliasKey,
        normalizeTeamKey(aliasKey),
        `TEAM_ALIASES key "${aliasKey}" must be normalized (lowercase alphanumeric without spaces/hyphens)`,
      );
      assert.equal(
        aliasKey.includes('-') || aliasKey.includes(' '),
        false,
        `TEAM_ALIASES key "${aliasKey}" must not contain spaces or hyphens`,
      );
      assert.equal(
        target,
        normalizeTeamKey(target),
        `TEAM_ALIASES target "${target}" for "${aliasKey}" must be normalized`,
      );

      const hasDomainProvider = Boolean(domains.getSourceConfig(target));
      const hasTelegramChannel = Boolean(telegram.resolveTelegramChannel(target)) || telegramChannels.has(target);
      const isOfficialTarget = officialCanonicalTargets.has(target);

      assert.ok(
        hasDomainProvider || hasTelegramChannel || isOfficialTarget,
        `Dead-end TEAM_ALIASES target "${target}" (from key "${aliasKey}") does not map to any registered provider or channel`,
      );

      if (teamAliases[target]) {
        assert.equal(
          teamAliases[target],
          target,
          `Non-terminal or cyclic alias chain: ${aliasKey} -> ${target} -> ${teamAliases[target]}`,
        );
      }
    }
  });

  it('3. verifies routing coverage in direct-video-link.js and source-domains.mjs for all registered player sources', async () => {
    const domains = await import('../electron/lib/source-domains.mjs');
    const directVideoText = await fs.readFile(DIRECT_VIDEO_PATH, 'utf8');
    const configuredHosts = new Set(domains.getConfiguredVideoHosts());

    const expectedPlayerResolvers = [
      { sourceId: 'sovetromantica', fnName: 'getSovetRomanticaDirectLink', sampleUrl: 'https://sovetromantica.com/embed/1' },
      { sourceId: 'aniboom', fnName: 'getAniboomDirectLink', sampleUrl: 'https://aniboom.one/embed/abc' },
      { sourceId: 'dreamcast', fnName: 'getDreamCastDirectLink', sampleUrl: 'https://dreamerscast.com/home/release/524' },
      { sourceId: 'sameband', fnName: 'getSameBandDirectLink', sampleUrl: 'https://sameband.studio/pl/a/55.html' },
      { sourceId: 'shiza', fnName: 'getShizaDirectLink', sampleUrl: 'https://player.shiza-project.com/embed/1' },
      { sourceId: 'animaunt', fnName: 'getAniMauntDirectLink', sampleUrl: 'https://player.animaunt.org/embed/1' },
      { sourceId: 'anistar', fnName: 'getAniStarDirectLink', sampleUrl: 'https://secvideo1.online/embed/123' },
      { sourceId: 'anidub', fnName: 'getAniDubDirectLink', sampleUrl: 'https://player.anidub.pro/embed/1' },
      { sourceId: 'animejoy', fnName: 'getAnimeJoyDirectLink', sampleUrl: 'https://animejoy.ru/tv-serialy/1-test.html' },
      { sourceId: 'telegram', fnName: 'getTelegramDirectLink', sampleUrl: 'https://t.me/s/anirise/10' },
      { sourceId: 'torrserver', fnName: 'getTorrServerDirectLink', sampleUrl: 'http://127.0.0.1:8090/stream/ep1.mkv?link=abc&index=1&play' },
    ];

    for (const { sourceId, fnName, sampleUrl } of expectedPlayerResolvers) {
      const cfg = domains.getSourceConfig(sourceId);
      assert.ok(cfg, `Missing source config for "${sourceId}"`);
      assert.ok(cfg.hosts.some((h) => configuredHosts.has(domains.normalizeHost(h))), `${sourceId} missing from VIDEO_HOSTS`);
      assert.equal(domains.matchesSourceHost(sampleUrl, sourceId), true, `matchesSourceHost failed for ${sourceId}`);
      assert.match(directVideoText, new RegExp(`async\\s+function\\s+${fnName}\\s*\\(`), `Resolver function ${fnName} missing in direct-video-link.js`);
      assert.match(directVideoText, new RegExp(`\\b${fnName}\\s*,`), `Export ${fnName} missing in direct-video-link.js module.exports`);

      if (sourceId !== 'anistar') {
        assert.match(
          directVideoText,
          new RegExp(`matchesSourceHost\\([^)]*,\\s*['"]${sourceId}['"]\\)`),
          `getDirectVideoLink dispatch missing matchesSourceHost(..., '${sourceId}')`,
        );
      } else {
        assert.match(directVideoText, /matchesSourceHost\([^)]*,\s*['"]anistar['"]\)/);
      }
    }
  });
});
