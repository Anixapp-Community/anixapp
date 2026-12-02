/**
 * Единый набор иконок для внешней оболочки ПК-версии (TitleBar + SidebarNavRail + поповер).
 *
 * Все иконки строго выровнены по единой оптической сетке в viewBox="0 0 24 24":
 * - Единая визуальная высота и ширина ~18×18 (координаты 3..21)
 * - Идентичный силуэт у outline и filled версий (никакой смены формы при активации)
 * - Единая толщина линии: stroke-width="1.75", round caps/joins
 * - Классы .si / .si--* / .si__* для цикличных CSS-анимаций при :hover.
 */

import type { SidebarNavId } from '../constants/sidebar-nav';

function svg(cls: string, body: string, size = 22, strokeWidth = 1.75, style?: string): string {
  const styleAttr = style ? ` style="${style}"` : '';
  return `<svg class="si ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"${styleAttr} aria-hidden="true">${body}</svg>`;
}

function svgFilled(cls: string, body: string, size = 22): string {
  return `<svg class="si si--filled ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true">${body}</svg>`;
}

const NAV_ICONS: Record<SidebarNavId, { outline: (s?: number) => string; filled: (s?: number) => string }> = {
  home: {
    // Идентичный силуэт с filled: мягкий домик без выступающих козырьков (3.5..20.5)
    outline: (s = 22) =>
      svg(
        'si--home',
        '<path d="M4.25 10.65a2 2 0 0 1 .72-1.54l5.75-4.78a2 2 0 0 1 2.56 0l5.75 4.78a2 2 0 0 1 .72 1.54v7.6A2.25 2.25 0 0 1 17.5 20.5h-2.75a.75.75 0 0 1-.75-.75v-4.25a1.5 1.5 0 0 0-1.5-1.5h-1a1.5 1.5 0 0 0-1.5 1.5v4.25a.75.75 0 0 1-.75.75H6.5a2.25 2.25 0 0 1-2.25-2.25v-7.6Z"/>',
        s,
      ),
    filled: (s = 22) =>
      svgFilled(
        'si--home',
        '<path d="M3.5 10.65a2.5 2.5 0 0 1 .9-1.92l5.75-4.78a2.9 2.9 0 0 1 3.7 0l5.75 4.78a2.5 2.5 0 0 1 .9 1.92v7.6A2.75 2.75 0 0 1 17.75 21h-3a1 1 0 0 1-1-1v-4.25a1.25 1.25 0 0 0-1.25-1.25h-1a1.25 1.25 0 0 0-1.25 1.25V20a1 1 0 0 1-1 1h-3A2.75 2.75 0 0 1 3.5 18.25v-7.6Z"/>',
        s,
      ),
  },
  overview: {
    outline: (s = 22) =>
      svg(
        'si--overview',
        '<circle cx="12" cy="12" r="8.5"/>' +
        '<polygon class="si__needle" points="15.6 8.4 13.6 13.6 8.4 15.6 10.4 10.4 15.6 8.4"/>',
        s,
      ),
    filled: (s = 22) =>
      svgFilled(
        'si--overview',
        '<path fill-rule="evenodd" clip-rule="evenodd" d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm3.95 5.05a.65.65 0 0 0-.75-.14l-5.1 2.04a.65.65 0 0 0-.35.35l-2.04 5.1a.65.65 0 0 0 .82.82l5.1-2.04a.65.65 0 0 0 .35-.35l2.04-5.1a.65.65 0 0 0-.07-.68Z"/>' +
        '<circle class="si__needle" cx="12" cy="12" r="1.35"/>',
        s,
      ),
  },
  agent: {
    outline: (s = 22) =>
      svg(
        'si--agent',
        '<path class="si__spark" d="M12 3.25 13.95 8.5a2 2 0 0 0 1.55 1.55L20.75 12l-5.25 1.95a2 2 0 0 0-1.55 1.55L12 20.75l-1.95-5.25a2 2 0 0 0-1.55-1.55L3.25 12l5.25-1.95a2 2 0 0 0 1.55-1.55L12 3.25Z"/>',
        s,
      ),
    filled: (s = 22) =>
      svgFilled(
        'si--agent',
        '<path class="si__spark" d="M12 2.9c.35 0 .66.22.78.55l1.9 5.05a1.5 1.5 0 0 0 .87.87l5.05 1.9a.82.82 0 0 1 0 1.54l-5.05 1.9a1.5 1.5 0 0 0-.87.87l-1.9 5.05a.82.82 0 0 1-1.56 0l-1.9-5.05a1.5 1.5 0 0 0-.87-.87l-5.05-1.9a.82.82 0 0 1 0-1.54l5.05-1.9a1.5 1.5 0 0 0 .87-.87l1.9-5.05A.83.83 0 0 1 12 2.9Z"/>',
        s,
      ),
  },
  fluo: {
    outline: (s = 22) =>
      svg(
        'si--fluo',
        '<circle class="si__core" cx="12" cy="12" r="2.2"/>' +
        '<path class="si__wave-1" d="M8.1 15.9a5.5 5.5 0 0 1 0-7.8M15.9 8.1a5.5 5.5 0 0 1 0 7.8"/>' +
        '<path class="si__wave-2" d="M5.2 18.8a9.6 9.6 0 0 1 0-13.6M18.8 5.2a9.6 9.6 0 0 1 0 13.6"/>',
        s,
      ),
    filled: (s = 22) =>
      svg(
        'si--fluo si--filled',
        '<circle class="si__core" cx="12" cy="12" r="2.9" fill="currentColor" stroke="none"/>' +
        '<path class="si__wave-1" d="M8.1 15.9a5.5 5.5 0 0 1 0-7.8M15.9 8.1a5.5 5.5 0 0 1 0 7.8"/>' +
        '<path class="si__wave-2" d="M5.2 18.8a9.6 9.6 0 0 1 0-13.6M18.8 5.2a9.6 9.6 0 0 1 0 13.6"/>',
        s,
        2.15,
      ),
  },
  feed: {
    outline: (s = 22) =>
      svg(
        'si--feed',
        '<rect x="3.5" y="3.75" width="17" height="16.5" rx="3.25"/>' +
        '<path class="si__line-1" d="M7.75 8.75h8.5"/>' +
        '<path class="si__line-2" d="M7.75 12.25h8.5"/>' +
        '<path class="si__line-3" d="M7.75 15.75h5"/>',
        s,
      ),
    filled: (s = 22) =>
      svgFilled(
        'si--feed',
        '<path fill-rule="evenodd" clip-rule="evenodd" d="M6.75 3.25A3.5 3.5 0 0 0 3.25 6.75v10.5a3.5 3.5 0 0 0 3.5 3.5h10.5a3.5 3.5 0 0 0 3.5-3.5V6.75a3.5 3.5 0 0 0-3.5-3.5H6.75Zm1 4.75a.8.8 0 0 0 0 1.6h8.5a.8.8 0 0 0 0-1.6h-8.5Zm0 3.25a.8.8 0 0 0 0 1.6h8.5a.8.8 0 0 0 0-1.6h-8.5Zm0 3.25a.8.8 0 0 0 0 1.6h5a.8.8 0 0 0 0-1.6h-5Z"/>',
        s,
      ),
  },
  popular: {
    outline: (s = 22) =>
      svg(
        'si--popular',
        '<path class="si__flame" d="M12.3 3.25c.42 3.15-2.05 4.8-2.05 7.35 0 1.35.95 2.35 2.15 2.35 1.6 0 2.5-1.35 2.4-3.3 2.45 1.55 3.85 4 3.85 6.4a6.65 6.65 0 0 1-13.3 0c0-3.35 2-5.75 4.35-8.15.95-.95 1.9-2.45 2.6-4.65Z"/>',
        s,
      ),
    filled: (s = 22) =>
      svgFilled(
        'si--popular',
        '<path class="si__flame" d="M12.55 2.8a.75.75 0 0 0-1.26.4c-.63 2.15-1.58 3.55-2.53 4.5-2.32 2.3-4.16 4.7-4.16 8.1a7.4 7.4 0 0 0 14.8 0c0-2.65-1.45-5.3-4.12-6.95a.75.75 0 0 0-1.13.71c.12 1.73-.6 2.82-1.7 2.82-.82 0-1.42-.7-1.42-1.62 0-2.05 2.38-3.9 1.82-7.54a.75.75 0 0 0-.3-.42Z"/>',
        s,
      ),
  },
  collections: {
    outline: (s = 22) =>
      svg(
        'si--collections',
        '<rect class="si__tile-tl" x="3.5" y="3.5" width="7.25" height="7.25" rx="2.1"/>' +
        '<rect class="si__tile-tr" x="13.25" y="3.5" width="7.25" height="7.25" rx="2.1"/>' +
        '<rect class="si__tile-bl" x="3.5" y="13.25" width="7.25" height="7.25" rx="2.1"/>' +
        '<rect class="si__tile-br" x="13.25" y="13.25" width="7.25" height="7.25" rx="2.1"/>',
        s,
      ),
    filled: (s = 22) =>
      svgFilled(
        'si--collections',
        '<rect class="si__tile-tl" x="3.25" y="3.25" width="7.75" height="7.75" rx="2.25"/>' +
        '<rect class="si__tile-tr" x="13" y="3.25" width="7.75" height="7.75" rx="2.25"/>' +
        '<rect class="si__tile-bl" x="3.25" y="13" width="7.75" height="7.75" rx="2.25"/>' +
        '<rect class="si__tile-br" x="13" y="13" width="7.75" height="7.75" rx="2.25"/>',
        s,
      ),
  },
  bookmarks: {
    outline: (s = 22) =>
      svg(
        'si--bookmarks',
        '<path class="si__ribbon" d="M5.75 5.25A2 2 0 0 1 7.75 3.25h8.5a2 2 0 0 1 2 2v15a.55.55 0 0 1-.88.44L12 16.95l-5.37 3.74a.55.55 0 0 1-.88-.44v-15Z"/>',
        s,
      ),
    filled: (s = 22) =>
      svgFilled(
        'si--bookmarks',
        '<path class="si__ribbon" d="M5.25 5.25A2.5 2.5 0 0 1 7.75 2.75h8.5a2.5 2.5 0 0 1 2.5 2.5v15.1a1.05 1.05 0 0 1-1.66.85L12 17.6l-5.09 3.6a1.05 1.05 0 0 1-1.66-.85V5.25Z"/>',
        s,
      ),
  },
  downloads: {
    outline: (s = 22) =>
      svg(
        'si--downloads',
        '<g class="si__arrow"><path d="M12 3.75v10.75"/><path d="m7.75 10.5 4.25 4.25 4.25-4.25"/></g>' +
        '<path d="M4 16.5v2A2 2 0 0 0 6 20.5h12a2 2 0 0 0 2-2v-2"/>',
        s,
      ),
    filled: (s = 22) =>
      svg(
        'si--downloads si--filled',
        '<g class="si__arrow"><path d="M12 3.5v11"/><path d="m7.5 10.25 4.5 4.5 4.5-4.5"/></g>' +
        '<path d="M4 16.5v2A2 2 0 0 0 6 20.5h12a2 2 0 0 0 2-2v-2"/>',
        s,
        2.2,
      ),
  },
};

export function shellNavIcon(id: SidebarNavId, active = false, size = 22): string {
  const pair = NAV_ICONS[id];
  if (!pair) return NAV_ICONS.home.outline(size);
  return active ? pair.filled(size) : pair.outline(size);
}

/** Три точки по горизонтали (кнопка «Ещё» в левой панели). */
export function shellIconMore(size = 22): string {
  return svgFilled(
    'si--more',
    '<circle class="si__dot-1" cx="5.5" cy="12" r="1.75"/>' +
    '<circle class="si__dot-2" cx="12" cy="12" r="1.75"/>' +
    '<circle class="si__dot-3" cx="18.5" cy="12" r="1.75"/>',
    size,
  );
}

/** Булавка (закрепить / открепить вкладку в поповере «Ещё»). */
export function shellIconPin(pinned = false, size = 16): string {
  if (pinned) {
    return svgFilled(
      'si--pin si--pin-active',
      '<path d="M15.1 3.4a1 1 0 0 1 1.4 0l4.1 4.1a1 1 0 0 1-.2 1.6l-3 1.55-2.75 2.75.55 3.4a1 1 0 0 1-1.68.87l-3.3-3.3-4.65 4.65a.85.85 0 1 1-1.2-1.2l4.65-4.65-3.3-3.3a1 1 0 0 1 .87-1.68l3.4.55 2.75-2.75 1.55-3a1 1 0 0 1 .81-.49Z"/>',
      size,
    );
  }
  return svg(
    'si--pin',
    '<path d="M15.2 4.3 19.7 8.8l-2.9 1.5-2.7 2.7.5 3.4-3.4-3.4-5.2 5.2"/>' +
    '<path d="m11.2 13-3.4-3.4 3.4.5 2.7-2.7 1.3-3.1"/>',
    size,
    1.7,
  );
}

/** Иконки для верхней панели (TitleBar) — все строго выровнены по 18×18 в viewBox 24×24. */
export function shellIconBack(size = 19): string {
  return svg('si--back', '<path d="m14.75 5.75-6.25 6.25 6.25 6.25"/>', size, 1.8);
}

export function shellIconForward(size = 19): string {
  return svg('si--forward', '<path d="m9.25 5.75 6.25 6.25-6.25 6.25"/>', size, 1.8);
}

export function shellIconRefresh(size = 19): string {
  return svg(
    'si--refresh',
    '<path d="M19.75 12a7.75 7.75 0 1 1-2.27-5.48L19.75 8.8"/>' +
    '<path d="M19.75 4.5V8.8h-4.3"/>',
    size,
    1.75,
  );
}

export function shellIconTv(size = 20): string {
  return svg(
    'si--tv',
    '<rect x="3.25" y="4" width="17.5" height="12.25" rx="2.75"/>' +
    '<path d="M12 16.25V20M8 20h8"/>',
    size,
    1.75,
  );
}

export function shellIconCalendar(size = 20): string {
  return svg(
    'si--calendar',
    '<rect x="3.5" y="4.75" width="17" height="15.75" rx="3"/>' +
    '<path d="M8 3v3.5M16 3v3.5M3.5 9.75h17"/>',
    size,
    1.75,
  );
}

export function shellIconBell(size = 20, filled = false): string {
  if (filled) {
    return svgFilled(
      'si--bell',
      '<g class="si__bell-waves" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">' +
      '<g transform="translate(12 12) scale(0.9) translate(-12 -12)">' +
      '<path d="M4.2 3.2A9.8 9.8 0 0 0 2 8.8"/>' +
      '<path d="M19.8 3.2A9.8 9.8 0 0 1 22 8.8"/>' +
      '</g></g>' +
      '<g class="si__bell-body"><g transform="translate(12 12) scale(0.9) translate(-12 -12)">' +
      '<path d="M18 8a6 6 0 0 0-12 0c0 4.499-1.411 5.956-2.738 7.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8Z"/>' +
      '<path d="M10.268 19.5a2 2 0 0 0 3.464 0Z"/>' +
      '</g></g>',
      size,
    );
  }
  return svg(
    'si--bell',
    '<g class="si__bell-body"><g transform="translate(12 12) scale(0.9) translate(-12 -12)">' +
    '<path d="M10.268 21a2 2 0 0 0 3.464 0"/>' +
    '<path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/>' +
    '</g></g>',
    size,
    1.85,
  );
}

export function shellIconSettings(size = 20): string {
  return svg(
    'si--settings',
    '<g class="si__gear"><g transform="translate(12 12) scale(0.92) translate(-12 -12)">' +
    '<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"/>' +
    '<circle cx="12" cy="12" r="3"/>' +
    '</g></g>',
    size,
    1.85,
  );
}

export function shellIconUser(size = 19): string {
  return svg(
    'si--user',
    '<circle cx="12" cy="8.25" r="3.75"/>' +
    '<path d="M4.75 19.75a7.25 7.25 0 0 1 14.5 0"/>',
    size,
    1.75,
  );
}

export function shellIconDownload(size = 20): string {
  return svg(
    'si--downloads',
    '<g class="si__arrow"><path d="M12 3.75v10.75"/><path d="m7.75 10.5 4.25 4.25 4.25-4.25"/></g>' +
    '<path d="M4 16.5v2A2 2 0 0 0 6 20.5h12a2 2 0 0 0 2-2v-2"/>',
    size,
    1.75,
  );
}

export function shellIconEdit(size = 19): string {
  return svg(
    'si--edit',
    '<path class="si__pen" d="M16.5 4.25a2.12 2.12 0 0 1 3 3L8.25 18.5 4 19.75l1.25-4.25L16.5 4.25Z"/>' +
    '<path class="si__pen-line" d="M13.5 20h6.5"/>',
    size,
    1.75,
  );
}

export function shellIconSwitch(size = 19): string {
  return svg(
    'si--switch',
    '<g class="si__sw-top"><path d="M16.25 4 19.75 7.5 16.25 11"/><path d="M19.75 7.5H7.75a3.5 3.5 0 0 0-3.5 3.5"/></g>' +
    '<g class="si__sw-bot"><path d="M7.75 20 4.25 16.5 7.75 13"/><path d="M4.25 16.5h12a3.5 3.5 0 0 0 3.5-3.5"/></g>',
    size,
    1.75,
  );
}

export function shellIconPlus(size = 19): string {
  return svg(
    'si--plus',
    '<g class="si__plus-cross"><path d="M12 5v14M5 12h14"/></g>',
    size,
    1.75,
  );
}

export function shellIconShield(size = 19): string {
  return svg(
    'si--shield',
    '<g class="si__shield-body">' +
    '<path d="M12 20.75s7.25-3.6 7.25-9.25V5.5L12 3 4.75 5.5v6c0 5.65 7.25 9.25 7.25 9.25Z"/>' +
    '<path d="m9.25 12 2 2 3.75-4"/>' +
    '</g>',
    size,
    1.75,
  );
}

export function shellIconSearch(size = 17): string {
  return svg(
    'si--search',
    '<g class="si__lens">' +
    '<circle cx="10.75" cy="10.75" r="6.75"/>' +
    '<path d="m15.75 15.75 4.25 4.25"/>' +
    '</g>',
    size,
    1.85,
  );
}

export function shellIconComments(size = 17): string {
  return svg(
    'si--comments',
    '<g class="si__bubble">' +
    '<path d="M7.9 19.6A8.5 8.5 0 1 0 4.4 16.1L3.25 20.75l4.65-1.15Z"/>' +
    '<path class="si__msg-1" d="M8.5 10.5h7"/>' +
    '<path class="si__msg-2" d="M8.5 13.75h4.5"/>' +
    '</g>',
    size,
    1.8,
  );
}

export function shellIconCollectionAdd(size = 17): string {
  return svg(
    'si--collection-add',
    '<path d="M12 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-6"/>' +
    '<g class="si__plus-cross"><path d="M18 3v6M15 6h6"/></g>',
    size,
    1.85,
  );
}

/** Иконки статусов списка (Смотрю, В планах, Просмотрено, Отложено, Брошено, Не в списке). */
export function shellIconStatus(status: string, size = 17, color?: string): string {
  const style = color ? `color:${color}` : undefined;
  switch (status) {
    case 'watching':
      return svg(
        'si--status-watching',
        '<path d="M2.5 12s3.5-6.1 9.5-6.1S21.5 12 21.5 12s-3.5 6.1-9.5 6.1S2.5 12 2.5 12Z"/>' +
        '<circle class="si__eye-pupil" cx="12" cy="12" r="2.75"/>',
        size,
        1.85,
        style,
      );
    case 'planned':
      return svg(
        'si--status-planned',
        '<circle cx="12" cy="12" r="8.5"/>' +
        '<path class="si__clock-min" d="M12 7.25V12"/>' +
        '<path class="si__clock-hr" d="m12 12 3.1 2.1"/>',
        size,
        1.85,
        style,
      );
    case 'completed':
      return svg(
        'si--status-completed',
        '<circle cx="12" cy="12" r="8.5"/>' +
        '<path class="si__check" d="m8.6 12.2 2.3 2.3 4.6-4.7"/>',
        size,
        1.85,
        style,
      );
    case 'on_hold':
      return svg(
        'si--status-on-hold',
        '<circle cx="12" cy="12" r="8.5"/>' +
        '<path class="si__pause-l" d="M9.75 8.75v6.5"/>' +
        '<path class="si__pause-r" d="M14.25 8.75v6.5"/>',
        size,
        1.85,
        style,
      );
    case 'dropped':
      return svg(
        'si--status-dropped',
        '<circle cx="12" cy="12" r="8.5"/>' +
        '<g class="si__cross-x"><path d="m9.25 9.25 5.5 5.5"/><path d="m14.75 9.25-5.5 5.5"/></g>',
        size,
        1.85,
        style,
      );
    default:
      return svg(
        'si--status-none',
        '<circle cx="12" cy="12" r="8.5" stroke-dasharray="3.2 2.4"/>' +
        '<g class="si__plus-cross"><path d="M12 8.75v6.5"/><path d="M8.75 12h6.5"/></g>',
        size,
        1.8,
        style,
      );
  }
}
