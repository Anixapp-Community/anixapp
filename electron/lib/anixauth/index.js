'use strict';

/**
 * Точка входа для приложения.
 *
 * Сам компонент лежит в components/anixauth (защищённая сборка: AES-256-GCM,
 * ключ разложен по сегментам). Исходники, инструменты разбора APK и сборка —
 * в отдельном проекте anixAuthSession.
 *
 * Менять здесь ничего не нужно: API то же — xms / nativeB64 / apkDigest /
 * isAvailable.
 */

module.exports = require('../../../components/anixauth/index.cjs');
