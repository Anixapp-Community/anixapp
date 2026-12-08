#!/usr/bin/env node
'use strict';

/**
 * scripts/anix-restore-session.cjs — вход по сохранённому токену без /auth/signIn.
 *
 *   node scripts/anix-restore-session.cjs [login]
 *
 * Нужен, когда сервер режет именно эндпоинт логина (429 с этого IP), а сессия
 * (персистентный token) уже есть в accounts. Скрипт:
 *   1) проверяет токен запросом GET /profile/{id}?token=... ;
 *   2) делает бэкап конфига;
 *   3) переносит выбранный аккаунт в активную сессию.
 *
 * Приложение должно быть ЗАКРЫТО, иначе оно может перезаписать конфиг.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

const api = process.env.ANIX_API || 'https://api.anixart.tv';
const wanted = (process.argv[2] || '').trim();

function userDataDir() {
  const appData =
    process.env.APPDATA ||
    (process.platform === 'darwin'
      ? path.join(os.homedir(), 'Library', 'Application Support')
      : path.join(os.homedir(), '.config'));
  return path.join(appData, 'anixapp');
}

const configPath = path.join(userDataDir(), 'auth.json');

if (!fs.existsSync(configPath)) {
  console.error(`конфиг не найден: ${configPath}`);
  process.exit(2);
}

const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const accounts = Array.isArray(raw.accounts) ? raw.accounts : [];
if (!accounts.length) {
  console.error('в конфиге нет сохранённых аккаунтов (accounts пуст)');
  process.exit(2);
}

const pick = wanted
  ? accounts.find((a) => String(a.login).toLowerCase() === wanted.toLowerCase())
  : accounts[0];

if (!pick) {
  console.error(`аккаунт «${wanted}» не найден. Есть: ${accounts.map((a) => a.login).join(', ')}`);
  process.exit(2);
}

(async () => {
  const res = await fetch(`${api}/profile/${pick.id}?token=${encodeURIComponent(pick.token)}`, {
    headers: { Accept: 'application/json' },
  });
  const body = await res.json().catch(() => ({}));
  if (body.code !== 0 || !body.profile) {
    console.error(`токен не принят: HTTP ${res.status} code=${body.code}`);
    process.exit(1);
  }

  const backup = `${configPath}.anix-restore.bak`;
  fs.copyFileSync(configPath, backup);

  const profile = body.profile;
  raw.token = pick.token;
  raw.profileId = profile.id;
  raw.profileLogin = profile.login;
  raw.profileAvatar = profile.avatar || null;
  raw.profileRaw = profile;
  raw.accounts = accounts.map((a) =>
    a.id === pick.id ? { ...a, token: pick.token, profileRaw: profile, updatedAt: Date.now() } : a,
  );

  fs.writeFileSync(configPath, JSON.stringify(raw));
  console.log(`восстановлена сессия ${profile.login} (id ${profile.id})`);
  console.log(`конфиг: ${configPath}`);
  console.log(`бэкап:  ${backup}`);
})();
