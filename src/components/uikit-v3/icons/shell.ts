// Фирменные силуэты боковой панели, заголовка и статусов.
// Классы si__* адресуют отдельные части фирменных анимаций оболочки.
export const shellGlyphs = {
  'shell-home': {
    body: '<path d="M4.25 10.65a2 2 0 0 1 .72-1.54l5.75-4.78a2 2 0 0 1 2.56 0l5.75 4.78a2 2 0 0 1 .72 1.54v7.6A2.25 2.25 0 0 1 17.5 20.5h-2.75a.75.75 0 0 1-.75-.75v-4.25a1.5 1.5 0 0 0-1.5-1.5h-1a1.5 1.5 0 0 0-1.5 1.5v4.25a.75.75 0 0 1-.75.75H6.5a2.25 2.25 0 0 1-2.25-2.25v-7.6Z"/>',
    selected: {
      body: '<path d="M3.5 10.65a2.5 2.5 0 0 1 .9-1.92l5.75-4.78a2.9 2.9 0 0 1 3.7 0l5.75 4.78a2.5 2.5 0 0 1 .9 1.92v7.6A2.75 2.75 0 0 1 17.75 21h-3a1 1 0 0 1-1-1v-4.25a1.25 1.25 0 0 0-1.25-1.25h-1a1.25 1.25 0 0 0-1.25 1.25V20a1 1 0 0 1-1 1h-3A2.75 2.75 0 0 1 3.5 18.25v-7.6Z"/>',
      filled: true,
    },
  },
  'shell-overview': {
    body: '<circle cx="12" cy="12" r="8.5"/><polygon class="si__needle" points="15.6 8.4 13.6 13.6 8.4 15.6 10.4 10.4 15.6 8.4"/>',
    selected: {
      body: '<path class="si__needle" fill-rule="evenodd" clip-rule="evenodd" d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm3.95 5.05a.65.65 0 0 0-.75-.14l-5.1 2.04a.65.65 0 0 0-.35.35l-2.04 5.1a.65.65 0 0 0 .82.82l5.1-2.04a.65.65 0 0 0 .35-.35l2.04-5.1a.65.65 0 0 0-.07-.68Z"/><circle cx="12" cy="12" r="1.35"/>',
      filled: true,
    },
  },
  'shell-aniai': {
    body: '<path class="si__spark" d="M12 3.25 13.95 8.5a2 2 0 0 0 1.55 1.55L20.75 12l-5.25 1.95a2 2 0 0 0-1.55 1.55L12 20.75l-1.95-5.25a2 2 0 0 0-1.55-1.55L3.25 12l5.25-1.95a2 2 0 0 0 1.55-1.55L12 3.25Z"/>',
    selected: {
      body: '<path class="si__spark" d="M12 2.9c.35 0 .66.22.78.55l1.9 5.05a1.5 1.5 0 0 0 .87.87l5.05 1.9a.82.82 0 0 1 0 1.54l-5.05 1.9a1.5 1.5 0 0 0-.87.87l-1.9 5.05a.82.82 0 0 1-1.56 0l-1.9-5.05a1.5 1.5 0 0 0-.87-.87l-5.05-1.9a.82.82 0 0 1 0-1.54l5.05-1.9a1.5 1.5 0 0 0 .87-.87l1.9-5.05A.83.83 0 0 1 12 2.9Z"/>',
      filled: true,
    },
  },
  'shell-fluo': {
    body: '<circle class="si__core" cx="12" cy="12" r="2.2"/><path class="si__wave-1" d="M8.1 15.9a5.5 5.5 0 0 1 0-7.8M15.9 8.1a5.5 5.5 0 0 1 0 7.8"/><path class="si__wave-2" d="M5.2 18.8a9.6 9.6 0 0 1 0-13.6M18.8 5.2a9.6 9.6 0 0 1 0 13.6"/>',
    selected: {
      body: '<circle class="si__core" cx="12" cy="12" r="2.9" fill="currentColor" stroke="none"/><path class="si__wave-1" d="M8.1 15.9a5.5 5.5 0 0 1 0-7.8M15.9 8.1a5.5 5.5 0 0 1 0 7.8"/><path class="si__wave-2" d="M5.2 18.8a9.6 9.6 0 0 1 0-13.6M18.8 5.2a9.6 9.6 0 0 1 0 13.6"/>',
    },
  },
  'shell-feed': {
    body: '<rect x="3.5" y="3.75" width="17" height="16.5" rx="3.25"/><path class="si__line-1" d="M7.75 8.75h8.5"/><path class="si__line-2" d="M7.75 12.25h8.5"/><path class="si__line-3" d="M7.75 15.75h5"/>',
    selected: {
      body: '<path fill-rule="evenodd" d="M6.75 3.25h10.5a3.5 3.5 0 0 1 3.5 3.5v10.5a3.5 3.5 0 0 1-3.5 3.5H6.75a3.5 3.5 0 0 1-3.5-3.5V6.75a3.5 3.5 0 0 1 3.5-3.5Zm1 4.625a.875.875 0 1 0 0 1.75h8.5a.875.875 0 1 0 0-1.75Zm0 3.5a.875.875 0 1 0 0 1.75h8.5a.875.875 0 1 0 0-1.75Zm0 3.5a.875.875 0 1 0 0 1.75h5a.875.875 0 1 0 0-1.75Z"/>',
      filled: true,
    },
  },
  'shell-popular': {
    body: '<path class="si__flame" d="M12.25 3.5c.35 2.75-1.8 4.2-1.8 6.45 0 1.2.85 2.05 1.9 2.05 1.4 0 2.2-1.15 2.1-2.85 2.15 1.35 3.55 3.45 3.55 5.6a6 6 0 0 1-12 0c0-2.95 1.8-5.05 3.9-7.15.85-.85 1.7-2.15 2.35-4.1Z"/>',
    selected: {
      body: '<path class="si__flame" d="M12.5 3.05a.75.75 0 0 0-1.25.38c-.57 1.9-1.42 3.12-2.28 3.97-2.08 2.05-3.72 4.18-3.72 7.2a6.75 6.75 0 0 0 13.5 0c0-2.38-1.35-4.72-3.75-6.18a.75.75 0 0 0-1.12.7c.1 1.5-.52 2.43-1.48 2.43-.72 0-1.25-.6-1.25-1.4 0-1.82 2.1-3.45 1.62-6.7a.75.75 0 0 0-.27-.4Z"/>',
      filled: true,
    },
  },
  'shell-collections': {
    body: '<rect class="si__tile-tl" x="3.5" y="3.5" width="7.25" height="7.25" rx="2.1"/><rect class="si__tile-tr" x="13.25" y="3.5" width="7.25" height="7.25" rx="2.1"/><rect class="si__tile-bl" x="3.5" y="13.25" width="7.25" height="7.25" rx="2.1"/><rect class="si__tile-br" x="13.25" y="13.25" width="7.25" height="7.25" rx="2.1"/>',
    selected: {
      body: '<rect class="si__tile-tl" x="3.25" y="3.25" width="7.75" height="7.75" rx="2.25"/><rect class="si__tile-tr" x="13" y="3.25" width="7.75" height="7.75" rx="2.25"/><rect class="si__tile-bl" x="3.25" y="13" width="7.75" height="7.75" rx="2.25"/><rect class="si__tile-br" x="13" y="13" width="7.75" height="7.75" rx="2.25"/>',
      filled: true,
    },
  },
  'shell-bookmarks': {
    body: '<path class="si__ribbon" d="M5.75 5.25A2 2 0 0 1 7.75 3.25h8.5a2 2 0 0 1 2 2v15a.55.55 0 0 1-.88.44L12 16.95l-5.37 3.74a.55.55 0 0 1-.88-.44v-15Z"/>',
    selected: {
      body: '<path class="si__ribbon" d="M5.25 5.25A2.5 2.5 0 0 1 7.75 2.75h8.5a2.5 2.5 0 0 1 2.5 2.5v15.1a1.05 1.05 0 0 1-1.66.85L12 17.6l-5.09 3.6a1.05 1.05 0 0 1-1.66-.85V5.25Z"/>',
      filled: true,
    },
  },
  'shell-downloads': {
    body: '<g class="si__arrow"><path d="M12 3.75v10.75"/><path d="m7.75 10.5 4.25 4.25 4.25-4.25"/></g><path d="M4 16.5v2A2 2 0 0 0 6 20.5h12a2 2 0 0 0 2-2v-2"/>',
    selected: {
      body: '<path d="M12 3.5v11m-4.5-4.25 4.5 4.5 4.5-4.5"/><path fill="currentColor" stroke="none" d="M3.125 16.5a.875.875 0 0 1 1.75 0v2c0 .62.5 1.125 1.125 1.125h12c.62 0 1.125-.5 1.125-1.125v-2a.875.875 0 0 1 1.75 0v2A2.875 2.875 0 0 1 18 21.375H6A2.875 2.875 0 0 1 3.125 18.5Z"/>',
    },
  },
  'shell-back': {
    body: '<path d="M15.375 5.25 8.625 12l6.75 6.75"/>',
  },
  'shell-bell': {
    body: '<g class="si__bell-body"><path d="M10.35 19.25a1.85 1.85 0 0 0 3.3 0"/><path d="M4.65 15.15a.85.85 0 0 0 .62 1.45h13.46a.85.85 0 0 0 .62-1.45c-1.1-1.15-2.1-2.35-2.1-6.15a5.25 5.25 0 0 0-10.5 0c0 3.8-1 5-2.1 6.15Z"/></g>',
    selected: {
      body: '<g class="si__bell-waves" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M5.2 4.6a8.2 8.2 0 0 0-1.9 4.7"/><path d="M18.8 4.6a8.2 8.2 0 0 1 1.9 4.7"/></g><g class="si__bell-body"><path d="M17.25 8.75a5.25 5.25 0 0 0-10.5 0c0 3.75-1.2 5-2.3 6.15a.85.85 0 0 0 .62 1.45h13.86a.85.85 0 0 0 .62-1.45c-1.1-1.15-2.3-2.4-2.3-6.15Z"/><path d="M10.15 18.75a2 2 0 0 0 3.7 0Z"/></g>',
      filled: true,
    },
  },
  'shell-calendar': {
    body: '<rect x="3.5" y="4.75" width="17" height="15.75" rx="3"/><path d="M8 3v3.5M16 3v3.5M3.5 9.75h17"/>',
  },
  'shell-changelog': {
    body: '<g class="si__hist-arc"><path d="M19.15 15.05A7.75 7.75 0 1 1 17.5 6.55L19.75 8.8"/><path d="M19.75 4.5V8.8h-4.3"/></g><path class="si__clock-min" d="M12 7.75V12"/><path class="si__clock-hr" d="m12 12 2.75 2.5"/>',
  },
  'shell-collection-add': {
    body: '<path d="M12 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-6"/><g class="si__plus-cross"><path d="M18 3v6M15 6h6"/></g>',
  },
  'shell-comments': {
    body: '<g class="si__bubble"><path d="M8.3 18.95A7.8 7.8 0 1 0 5.05 15.7L4 20l4.3-1.05Z"/><path class="si__msg-1" d="M8.75 10.25h6.5"/><path class="si__msg-2" d="M8.75 13.5h4.25"/></g>',
  },
  'shell-diamond': {
    body: '<g class="si__gem"><path d="M6.5 4.25h11l3 5.25L12 19.75 3.5 9.5l3-5.25Z"/><path class="si__gem-facet" d="M3.5 9.5h17M9.25 4.25 7.75 9.5 12 19.75 16.25 9.5l-1.5-5.25"/></g>',
  },
  'shell-discord': {
    body: '<g class="si__discord-head"><path d="M7.85 7.85c3.2-.9 5.1-.9 8.3 0"/><path d="M7.4 16.15c3.2.9 6 .9 9.2 0"/><path d="M15.2 16.6c0 .9 1.4 2.75 1.85 2.75 1.38 0 2.6-1.53 3.2-2.75.62-1.54.46-5.35-1.38-10.55-1.34-.94-2.76-1.23-4.14-1.38l-.9 1.77"/><path d="M8.8 16.6c0 .9-1.4 2.75-1.85 2.75-1.38 0-2.6-1.53-3.2-2.75-.62-1.54-.46-5.35 1.38-10.55 1.34-.94 2.76-1.23 4.14-1.38l.9 1.77"/><circle class="si__discord-eye" cx="9.25" cy="12" r="1.15"/><circle class="si__discord-eye" cx="14.75" cy="12" r="1.15"/></g>',
  },
  'shell-edit': {
    body: '<path class="si__pen" d="M16.5 4.25a2.12 2.12 0 0 1 3 3L8.25 18.5 4 19.75l1.25-4.25L16.5 4.25Z"/><path class="si__pen-line" d="M13.5 20h6.5"/>',
  },
  'shell-forward': {
    body: '<path d="m8.625 5.25 6.75 6.75-6.75 6.75"/>',
  },
  'shell-lobby': {
    body: '<g class="si__person-main"><circle cx="9.25" cy="7.75" r="3.25"/><path d="M3.5 19.75a5.75 5.75 0 0 1 11.5 0"/></g><g class="si__person-sub"><path d="M15.75 4.85a3.1 3.1 0 0 1 0 5.8"/><path d="M17.25 14.35a4.6 4.6 0 0 1 3.25 4.4v1"/></g>',
  },
  'shell-more': {
    body: '<circle class="si__dot-1" cx="5.5" cy="12" r="1.75"/><circle class="si__dot-2" cx="12" cy="12" r="1.75"/><circle class="si__dot-3" cx="18.5" cy="12" r="1.75"/>',
    filled: true,
  },
  'shell-pin': {
    body: '<path d="M15.2 4.3 19.7 8.8l-2.9 1.5-2.7 2.7.5 3.4-3.4-3.4-5.2 5.2"/><path d="m11.2 13-3.4-3.4 3.4.5 2.7-2.7 1.3-3.1"/>',
    selected: {
      body: '<path d="M15.1 3.4a1 1 0 0 1 1.4 0l4.1 4.1a1 1 0 0 1-.2 1.6l-3 1.55-2.75 2.75.55 3.4a1 1 0 0 1-1.68.87l-3.3-3.3-4.65 4.65a.85.85 0 1 1-1.2-1.2l4.65-4.65-3.3-3.3a1 1 0 0 1 .87-1.68l3.4.55 2.75-2.75 1.55-3a1 1 0 0 1 .81-.49Z"/>',
      filled: true,
    },
  },
  'shell-play': {
    body: '<path class="si__play-tri" d="M8.5 7.05a1.25 1.25 0 0 1 1.9-1.07l7.9 4.95a1.25 1.25 0 0 1 0 2.14l-7.9 4.95A1.25 1.25 0 0 1 8.5 16.95V7.05Z"/>',
  },
  'shell-plus': {
    body: '<g class="si__plus-cross"><path d="M12 5v14M5 12h14"/></g>',
  },
  'shell-refresh': {
    body: '<path d="M19.75 12a7.75 7.75 0 1 1-2.27-5.48L19.75 8.8"/><path d="M19.75 4.5V8.8h-4.3"/>',
  },
  'shell-rules': {
    body: '<g class="si__clip"><rect x="5" y="4.5" width="14" height="16.5" rx="2.5"/><path d="M9 4.5V3.75a.75.75 0 0 1 .75-.75h4.5a.75.75 0 0 1 .75.75v.75"/><path class="si__rule-1" d="M8.75 10.25h6.5"/><path class="si__rule-2" d="M8.75 13.5h6.5"/><path class="si__rule-3" d="M8.75 16.75h3.75"/></g>',
  },
  'shell-search': {
    body: '<g class="si__lens"><circle cx="10.75" cy="10.75" r="6.75"/><path d="m15.75 15.75 4.25 4.25"/></g>',
  },
  'shell-settings': {
    body: '<g class="si__gear"><path d="M10.09 5.55a1.92 1.92 0 0 1 3.82 0a1.92 1.92 0 0 0 2.72 1.57a1.92 1.92 0 0 1 1.91 3.31a1.92 1.92 0 0 0 0 3.14a1.92 1.92 0 0 1 -1.91 3.31a1.92 1.92 0 0 0 -2.72 1.57a1.92 1.92 0 0 1 -3.82 0a1.92 1.92 0 0 0 -2.72 -1.57a1.92 1.92 0 0 1 -1.91 -3.31a1.92 1.92 0 0 0 0 -3.14A1.92 1.92 0 0 1 7.37 7.12a1.92 1.92 0 0 0 2.72 -1.57Z"/><circle cx="12" cy="12" r="2.5"/></g>',
  },
  'shell-shield': {
    body: '<g class="si__shield-body"><path d="M12 20.75s7.25-3.6 7.25-9.25V5.5L12 3 4.75 5.5v6c0 5.65 7.25 9.25 7.25 9.25Z"/><path d="m9.25 12 2 2 3.75-4"/></g>',
  },
  'shell-shuffle': {
    body: '<g class="si__shuf-a"><path d="M16.5 4.5 20 8l-3.5 3.5"/><path d="M4 16h3.2a2 2 0 0 0 1.6-.8l5.4-6.4a2 2 0 0 1 1.6-.8H20"/></g><g class="si__shuf-b"><path d="M16.5 12.5 20 16l-3.5 3.5"/><path d="M4 8h3.2a2 2 0 0 1 1.6.8l5.4 6.4a2 2 0 0 0 1.6.8H20"/></g>',
  },
  'shell-sliders': {
    body: '<line x1="4" y1="6.5" x2="20" y2="6.5"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17.5" x2="20" y2="17.5"/><line class="si__slider-top" x1="9" y1="4.4" x2="9" y2="8.6"/><line class="si__slider-mid" x1="15" y1="9.9" x2="15" y2="14.1"/><line class="si__slider-bot" x1="10.5" y1="15.4" x2="10.5" y2="19.6"/>',
  },
  'shell-spoiler': {
    body: '<path d="M3.5 12s3.1-5.6 8.5-5.6 8.5 5.6 8.5 5.6-3.1 5.6-8.5 5.6S3.5 12 3.5 12Z"/><circle class="si__eye-pupil" cx="12" cy="12" r="2.6"/>',
  },
  'shell-spoiler-off': {
    body: '<path d="M10.6 6.5c.46-.07.93-.1 1.4-.1 5.4 0 8.5 5.6 8.5 5.6s-.85 1.55-2.4 2.95"/><path d="M6.6 8.1C4.5 9.5 3.5 12 3.5 12s3.1 5.6 8.5 5.6c1.25 0 2.4-.3 3.4-.75"/><path d="M10.1 10.1a2.6 2.6 0 0 0 3.7 3.7"/><path class="si__slash" d="m4 4 16 16"/>',
  },
  'shell-switch': {
    body: '<g class="si__sw-top"><path d="M16.25 4 19.75 7.5 16.25 11"/><path d="M19.75 7.5H7.75a3.5 3.5 0 0 0-3.5 3.5"/></g><g class="si__sw-bot"><path d="M7.75 20 4.25 16.5 7.75 13"/><path d="M4.25 16.5h12a3.5 3.5 0 0 0 3.5-3.5"/></g>',
  },
  'shell-telegram': {
    body: '<g class="si__plane"><path d="M15 10l-4 4 6 6 4-16-18 7 4 2 2 6 3-4"/></g>',
  },
  'shell-tv': {
    body: '<rect x="3.25" y="4" width="17.5" height="12.25" rx="2.75"/><path d="M12 16.25V20M8 20h8"/>',
  },
  'shell-user': {
    body: '<circle cx="12" cy="8.25" r="3.75"/><path d="M4.75 19.75a7.25 7.25 0 0 1 14.5 0"/>',
  },
  'shell-status-watching': {
    body: '<path d="M3.5 12s3.1-5.6 8.5-5.6 8.5 5.6 8.5 5.6-3.1 5.6-8.5 5.6S3.5 12 3.5 12Z"/><circle class="si__eye-pupil" cx="12" cy="12" r="2.6"/>',
  },
  'shell-status-planned': {
    body: '<circle cx="12" cy="12" r="8.5"/><path class="si__clock-min" d="M12 7.25V12"/><path class="si__clock-hr" d="m12 12 3.1 2.1"/>',
  },
  'shell-status-completed': {
    body: '<circle cx="12" cy="12" r="8.5"/><path class="si__check" d="m8.6 12.2 2.3 2.3 4.6-4.7"/>',
  },
  'shell-status-on-hold': {
    body: '<circle cx="12" cy="12" r="8.5"/><path class="si__pause-l" d="M9.75 8.75v6.5"/><path class="si__pause-r" d="M14.25 8.75v6.5"/>',
  },
  'shell-status-dropped': {
    body: '<circle cx="12" cy="12" r="8.5"/><g class="si__cross-x"><path d="m9.25 9.25 5.5 5.5"/><path d="m14.75 9.25-5.5 5.5"/></g>',
  },
  'shell-status-none': {
    body: '<circle cx="12" cy="12" r="8.5" stroke-dasharray="3.2 2.4"/><g class="si__plus-cross"><path d="M12 8.75v6.5"/><path d="M8.75 12h6.5"/></g>',
  },
};
