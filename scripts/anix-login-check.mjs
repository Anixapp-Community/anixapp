#!/usr/bin/env node
'use strict';

/**
 * scripts/anix-login-check.mjs — проверка авторизации одним запросом.
 *
 *   node scripts/anix-login-check.mjs [login] [password]
 *
 * Повторяет ровно тот запрос, который делает приложение: прямой POST
 * /auth/signIn без X-Media-Session. Сервер Anixart v11 аттестацию больше не
 * требует, а присланный заголовок встречает HTTP 429 — поэтому его здесь нет.
 *
 * Коды: 0 — успех, 1 — отказ, 2 — пользователь не найден, 3 — неверный пароль.
 */

const login = process.argv[2] || process.env.ANIX_LOGIN || '';
const password = process.argv[3] || process.env.ANIX_PASSWORD || '';
const api = process.env.ANIX_API || 'https://api.anixart.app';

if (!login || !password) {
  console.error('usage: node scripts/anix-login-check.mjs <login> <password>');
  process.exit(2);
}

const UA = 'AnixartApp/10.5-26101718 (Android 14; SDK 34; x86_64; ROG ASUS AI2201_B; ru)';

const t0 = Date.now();
let res;
try {
  res = await fetch(`${api}/auth/signIn`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
      'User-Agent': UA,
    },
    body: new URLSearchParams({ login, password }).toString(),
  });
} catch (err) {
  console.error(`сеть: ${err.message} (api=${api})`);
  process.exit(4);
}

const text = await res.text();
let body = {};
try {
  body = JSON.parse(text);
} catch {
  console.error(`не JSON: HTTP ${res.status}`, text.slice(0, 200));
  process.exit(1);
}

console.log(`api=${api} HTTP ${res.status} за ${Date.now() - t0} мс, code=${body.code}`);

if (body.code === 0 && body.profileToken && body.profileToken.token) {
  console.log(`OK: ${body.profile && body.profile.login} (id ${body.profile && body.profile.id})`);
  console.log(`token: ${body.profileToken.token}`);
  process.exit(0);
}
console.log(JSON.stringify(body).slice(0, 400));
process.exit(1);
