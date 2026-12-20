'use strict';

const RECAP_URL_RE = /^https?:\/\/(?:www\.)?(?:anixart-app\.com|anixart\.tv|anixart\.app|anixartapp\.com)\/recap(?:\/|$|\?|#)/i;

/**
 * Полноэкранное оформление Anixart Recap для ПК/ТВ:
 * разворачивает .recap-frame (кроме .recap-frame--export для сохранения PNG)
 * на 100vw × 100dvh, растягивая манга-фоны, speedlines, градиенты и прогресс-бар
 * на весь экран, а содержимое слайда аккуратно масштабирует по центру без обрезаний.
 */
const RECAP_FULLSCREEN_CSS = `
@media (min-width: 640px) and (min-height: 560px), (orientation: landscape) {
  .recap-page {
    background: rgb(var(--stage, 12 12 15)) !important;
  }

  .recap-page .recap-backdrop {
    inset: -15% !important;
    opacity: 0.9 !important;
  }

  .recap-page .recap-frame:not(.recap-frame--export) {
    width: 100% !important;
    height: 100% !important;
    max-width: none !important;
    max-height: none !important;
    border-radius: 0 !important;
    box-shadow: none !important;
    scale: none !important;
    background:
      radial-gradient(circle at 26% 30%, rgb(var(--c2, 240 78 92) / 0.18), transparent 46%),
      radial-gradient(circle at 74% 72%, rgb(var(--c1, 143 63 208) / 0.16), transparent 50%),
      rgb(var(--stage, 12 12 15)) !important;
  }

  .recap-page .recap-frame:not(.recap-frame--export).recap-frame--story .recap-slide {
    --room: calc(100cqh - 96px);
    --scale: min(
      tan(atan2(100cqw - 168px, 390px)),
      tan(atan2(var(--room), 720px)),
      1.32
    );
    top: calc(76px + (var(--room) - 720px * var(--scale)) / 2 - 74px * var(--scale)) !important;
    left: calc((100cqw - 390px * var(--scale)) / 2) !important;
    scale: var(--scale) !important;
  }

  .recap-page .recap-frame:not(.recap-frame--export) .recap-header {
    padding: 14px 24px 0 !important;
  }

  .recap-page .recap-frame:not(.recap-frame--export) .recap-progress {
    gap: 6px !important;
  }

  .recap-page .recap-frame:not(.recap-frame--export) .recap-progress-track {
    height: 3.5px !important;
    border-radius: 99px !important;
  }

  .recap-page .recap-frame:not(.recap-frame--export) .recap-toolbar {
    margin-top: 6px !important;
    padding-right: 126px !important;
  }

  .recap-page .recap-frame:not(.recap-frame--export) app-recap-manga .lines {
    -webkit-mask: radial-gradient(min(44cqi, 380px) calc(var(--ry, 38) * 1cqh) at 50% calc(var(--cy, 50) * 1%), transparent 64%, #000 100%) !important;
    mask: radial-gradient(min(44cqi, 380px) calc(var(--ry, 38) * 1cqh) at 50% calc(var(--cy, 50) * 1%), transparent 64%, #000 100%) !important;
  }

  .recap-page .recap-nav {
    z-index: 4 !important;
    width: 52px !important;
    height: 52px !important;
    background: rgba(255, 255, 255, 0.1) !important;
    backdrop-filter: blur(14px) !important;
    -webkit-backdrop-filter: blur(14px) !important;
    transition: background-color 0.16s ease, transform 0.16s ease, opacity 0.16s ease !important;
  }

  .recap-page .recap-nav:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.2) !important;
    transform: translateY(-50%) scale(1.06) !important;
  }

  .recap-page .recap-nav--previous {
    left: max(24px, calc(50% - 360px)) !important;
  }

  .recap-page .recap-nav--next {
    right: max(24px, calc(50% - 360px)) !important;
  }
}
`;

function isRecapUrl(url) {
  return typeof url === 'string' && RECAP_URL_RE.test(url);
}

function injectRecapFullscreenStyles(frame) {
  if (!frame || frame.isDestroyed() || !isRecapUrl(frame.url)) return;
  const cssJson = JSON.stringify(RECAP_FULLSCREEN_CSS);
  const code = `(() => {
    try {
      const id = 'anixapp-recap-desktop-fullscreen';
      let el = document.getElementById(id);
      if (!el) {
        el = document.createElement('style');
        el.id = id;
        (document.head || document.documentElement).appendChild(el);
      }
      el.textContent = ${cssJson};
    } catch {}
  })();`;
  frame.executeJavaScript(code).catch(() => {});
}

function attachRecapFullscreenInjector(wc, webFrameMain) {
  if (!wc || !webFrameMain) return;
  const onFrameEvent = (_event, isMainFrame, frameProcessId, frameRoutingId) => {
    if (isMainFrame) return;
    const frame = webFrameMain.fromId(frameProcessId, frameRoutingId);
    if (frame) injectRecapFullscreenStyles(frame);
  };
  wc.on('did-frame-finish-load', onFrameEvent);
  wc.on('did-frame-navigate', (_event, url, _httpCode, _httpText, isMainFrame, frameProcessId, frameRoutingId) => {
    if (isMainFrame || !isRecapUrl(url)) return;
    const frame = webFrameMain.fromId(frameProcessId, frameRoutingId);
    if (frame) injectRecapFullscreenStyles(frame);
  });
}

module.exports = {
  RECAP_FULLSCREEN_CSS,
  isRecapUrl,
  injectRecapFullscreenStyles,
  attachRecapFullscreenInjector,
};
