<script lang="ts">
  import { onMount } from 'svelte';
  import UiV2BackBar from './uikit-v2/UiV2BackBar.svelte';
  import UiV2PopupMenu, { type UiV2PopupMenuItem } from './uikit-v2/UiV2PopupMenu.svelte';
  import UserBadge from './UserBadge.svelte';
  import AppBadges from './AppBadges.svelte';
  import {
    iconChevronDown,
    iconRefreshCw,
    iconVerifiedSeal,
  } from './icons';
  import { resolveBadgeName, resolveProfileBadgeUrl } from '../utils/badge';
  import { resolveCdnAssetUrl } from '../utils/posterUrl';
  import { infiniteScroll } from '../actions/infiniteScroll';
  import {
    discoverAllRoles,
    getKnownRoles,
    isRoleDiscoveryFresh,
    parseProfileRoles,
    rememberRole,
    rememberRoleCount,
    rolePillStyle,
    type ProfileRoleItem,
  } from '../utils/profile-roles';

  interface Props {
    initialRole: ProfileRoleItem;
    onBack: () => void;
    onOpenProfile: (id: number, login?: string) => void;
  }

  let { initialRole, onBack, onOpenProfile }: Props = $props();

  let activeRole = $state<ProfileRoleItem>({ name: '', color: '#888888' });
  let allRoles = $state<Array<ProfileRoleItem & { id: number }>>(getKnownRoles());
  let scanningRoles = $state(false);

  let roleMenuOpen = $state(false);
  let roleMenuPos = $state({ x: 0, y: 0 });
  let roleBtnEl = $state<HTMLButtonElement | null>(null);

  let users = $state<Record<string, unknown>[]>([]);
  let usersRoot = $state<unknown>(null);
  let totalCount = $state<number>(0);
  let page = $state(0);
  let hasMore = $state(true);
  let loading = $state(false);
  let loadState = $state<'loading' | 'ready' | 'empty' | 'error'>('loading');
  let errorMsg = $state('');
  let loadSeq = 0;

  let rootEl = $state<HTMLElement | undefined>();

  function roleDotSvg(color: string, active = false): string {
    const safe = color.replace(/[^#a-zA-Z0-9(),.%\s-]/g, '') || '#888888';
    return active
      ? `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="${safe}" fill-opacity="0.22"/><circle cx="8" cy="8" r="4" fill="${safe}"/></svg>`
      : `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4" fill="${safe}"/></svg>`;
  }

  const roleMenuItems = $derived.by<UiV2PopupMenuItem[]>(() => {
    const list: UiV2PopupMenuItem[] = allRoles.map((r) => ({
      id: String(r.id),
      label: r.name,
      icon: roleDotSvg(r.color, r.id === activeRole.id),
      type: 'radio',
      checked: r.id === activeRole.id,
      valueText: r.count ? String(r.count) : undefined,
    }));
    list.push({
      id: '__refresh__',
      label: scanningRoles ? `Обновление ролей (${allRoles.length})…` : 'Обновить список ролей',
      icon: iconRefreshCw(14),
      dividerBefore: list.length > 0,
      keepOpen: true,
      disabled: scanningRoles,
    });
    return list;
  });

  let lastInitialKey = '';

  function syncActiveFromProps(role: ProfileRoleItem) {
    if (role.id) rememberRole(role);
    activeRole = { ...role };
    allRoles = getKnownRoles();
  }

  $effect(() => {
    const next = initialRole;
    if (!next?.name) return;
    const key = `${next.id ?? ''}:${next.name}`;
    if (key === lastInitialKey) return;
    lastInitialKey = key;
    syncActiveFromProps(next);
    void startRoleLoad(next);
  });

  async function startRoleLoad(role: ProfileRoleItem) {
    loadSeq += 1;
    const seq = loadSeq;
    loading = false;
    users = [];
    usersRoot = null;
    totalCount = role.count ?? 0;
    page = 0;
    hasMore = true;
    errorMsg = '';

    const scroller = rootEl?.closest('.page__scroll');
    if (scroller) scroller.scrollTop = 0;

    if (!role.id) {
      loadState = 'empty';
      hasMore = false;
      return;
    }

    loadState = 'loading';
    await loadNextPage(seq, role.id);
  }

  async function loadNextPage(seq = loadSeq, roleId = activeRole.id) {
    if (loading || !hasMore || !roleId || seq !== loadSeq) return;
    const api = window.anixApi?.profile?.getRoleUsers;
    if (!api) {
      loadState = 'error';
      errorMsg = 'Загрузка списка ролей недоступна в этой среде.';
      hasMore = false;
      return;
    }
    loading = true;
    try {
      const data = await api(roleId, page);
      if (seq !== loadSeq) return;
      const content = Array.isArray(data?.content) ? data.content : [];
      if (page === 0) usersRoot = data;

      const apiTotal = Number(data?.total_count ?? 0);
      if (apiTotal > 0) {
        totalCount = apiTotal;
        rememberRoleCount(roleId, apiTotal);
      }

      for (const u of content) {
        const parsed = parseProfileRoles(u?.roles);
        const selfMatch = parsed.find((r) => r.id === roleId);
        if (selfMatch && (!activeRole.name || activeRole.color === '#888888')) {
          activeRole = { ...selfMatch, count: apiTotal || activeRole.count };
        }
      }
      allRoles = getKnownRoles();

      if (!content.length) {
        if (page === 0) loadState = 'empty';
        hasMore = false;
        return;
      }

      const seen = new Set(users.map((u) => Number(u.id)));
      const fresh = content.filter((u) => {
        const uid = Number(u?.id);
        return Number.isFinite(uid) && uid > 0 && !seen.has(uid);
      });
      users = [...users, ...fresh];
      page += 1;

      const totalPages = Number(data?.total_page_count ?? 0);
      if (totalPages > 0 && page >= totalPages) {
        hasMore = false;
      } else if (content.length < 15) {
        hasMore = false;
      }

      if (!totalCount) totalCount = users.length;
      loadState = users.length ? 'ready' : 'empty';
    } catch (err) {
      if (seq !== loadSeq) return;
      errorMsg = err instanceof Error ? err.message : 'Не удалось загрузить пользователей с этой ролью.';
      if (page === 0) loadState = 'error';
      hasMore = false;
    } finally {
      if (seq === loadSeq) loading = false;
    }
  }

  function selectRole(role: ProfileRoleItem) {
    if (!role.id) return;
    if (role.id === activeRole.id) {
      roleMenuOpen = false;
      return;
    }
    syncActiveFromProps(role);
    roleMenuOpen = false;
    void startRoleLoad(role);
  }

  async function runDiscovery(force = false) {
    if (scanningRoles) return;
    scanningRoles = true;
    try {
      await discoverAllRoles({
        force,
        onUpdate(list) {
          allRoles = list;
        },
      });
    } finally {
      scanningRoles = false;
    }
  }

  function toggleRoleMenu() {
    if (roleMenuOpen) {
      roleMenuOpen = false;
      return;
    }
    if (roleBtnEl) {
      const rect = roleBtnEl.getBoundingClientRect();
      roleMenuPos = { x: rect.left, y: rect.bottom + 8 };
    }
    roleMenuOpen = true;
    if (!isRoleDiscoveryFresh() && !scanningRoles) {
      void runDiscovery(false);
    }
  }

  function onRoleMenuSelect(id: string) {
    if (id === '__refresh__') {
      void runDiscovery(true);
      return;
    }
    const numId = Number(id);
    const found = allRoles.find((r) => r.id === numId);
    if (found) selectRole(found);
  }

  onMount(() => {
    allRoles = getKnownRoles();
    if (!isRoleDiscoveryFresh()) {
      void runDiscovery(false);
    }
  });
</script>

<div class="profile-role-view" bind:this={rootEl}>
  <div class="profile-panel__friends-head profile-role-view__topbar">
    <UiV2BackBar
      segments={[{ label: 'Роли', active: true }]}
      {onBack}
    />

    <span class="profile-role-view__topbar-sep" aria-hidden="true"></span>

    <button
      bind:this={roleBtnEl}
      type="button"
      class="profile-role-view__picker"
      class:profile-role-view__picker--open={roleMenuOpen}
      style={rolePillStyle(activeRole.color)}
      aria-haspopup="menu"
      aria-expanded={roleMenuOpen}
      onclick={toggleRoleMenu}
    >
      <i class="profile-panel__role-dot"></i>
      <span class="profile-role-view__picker-label">{activeRole.name || 'Выбрать роль'}</span>
      {#if totalCount > 0}
        <span class="profile-role-view__picker-count">{totalCount}</span>
      {/if}
      <span class="profile-role-view__picker-chev" aria-hidden="true">{@html iconChevronDown(14)}</span>
    </button>
  </div>

  <UiV2PopupMenu
    open={roleMenuOpen}
    x={roleMenuPos.x}
    y={roleMenuPos.y}
    anchor={roleBtnEl}
    dropdown
    searchable
    searchPlaceholder="Поиск роли…"
    emptyLabel="Роли не найдены"
    title={allRoles.length ? `Все роли · ${allRoles.length}` : 'Все роли'}
    items={roleMenuItems}
    onClose={() => { roleMenuOpen = false; }}
    onSelect={onRoleMenuSelect}
    onCheckedChange={(id) => onRoleMenuSelect(id)}
  />

  <div class="profile-role-view__list">
    {#if loadState === 'loading'}
      <div class="profile-role-view__skeletons" aria-hidden="true">
        {#each Array(6) as _, i (i)}
          <div class="profile-role-view__skeleton">
            <div class="profile-role-view__skeleton-ava"></div>
            <div class="profile-role-view__skeleton-lines">
              <div class="profile-role-view__skeleton-line profile-role-view__skeleton-line--title"></div>
              <div class="profile-role-view__skeleton-line profile-role-view__skeleton-line--pills"></div>
            </div>
          </div>
        {/each}
      </div>
    {:else if loadState === 'error'}
      <div class="profile-role-view__state">
        <p>{errorMsg}</p>
        <button type="button" class="profile-role-view__retry" onclick={() => void startRoleLoad(activeRole)}>
          Повторить
        </button>
      </div>
    {:else if loadState === 'empty'}
      <div class="profile-role-view__state">
        <p>Пользователей с ролью «{activeRole.name}» не найдено.</p>
      </div>
    {:else}
      {#each users as user (user.id)}
        {@const uid = Number(user.id)}
        {@const uLogin = String(user.login ?? '')}
        {@const uAvatar = typeof user.avatar === 'string' && user.avatar ? resolveCdnAssetUrl(user.avatar) : ''}
        {@const uOnline = !!user.is_online}
        {@const uVerified = !!user.is_verified}
        {@const uBadgeUrl = resolveProfileBadgeUrl(user, usersRoot)}
        {@const uBadgeName = resolveBadgeName(user.badge) ?? undefined}
        {@const uRoles = parseProfileRoles(user.roles)}
        <div
          class="profile-role-view__user"
          role="button"
          tabindex="0"
          onclick={() => onOpenProfile(uid, uLogin)}
          onkeydown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onOpenProfile(uid, uLogin);
            }
          }}
        >
          <div class="profile-role-view__ava-wrap">
            {#if uAvatar}
              <img class="profile-role-view__ava" src={uAvatar} alt="" loading="lazy" />
            {:else}
              <span class="profile-role-view__ava profile-role-view__ava--fallback">
                {(uLogin || '?').slice(0, 1).toUpperCase()}
              </span>
            {/if}
            {#if uOnline}
              <span class="profile-role-view__online" title="В сети"></span>
            {/if}
          </div>

          <div class="profile-role-view__user-body">
            <div class="profile-role-view__user-head">
              <span class="profile-role-view__user-login">{uLogin}</span>
              {#if uVerified}
                <span class="profile-panel__verified" aria-label="Подтверждён">{@html iconVerifiedSeal(15)}</span>
              {/if}
              {#if uBadgeUrl}
                <UserBadge url={uBadgeUrl} name={uBadgeName} size="sm" profileId={uid} />
              {/if}
              <AppBadges userId={uid} size="xs" />
            </div>

            {#if uRoles.length > 0}
              <div class="profile-role-view__user-roles">
                {#each uRoles as r (r.id ?? r.name)}
                  <button
                    type="button"
                    class="profile-panel__role profile-panel__role--btn profile-panel__role--sm"
                    class:profile-panel__role--active={r.id != null && r.id === activeRole.id}
                    style={rolePillStyle(r.color)}
                    onclick={(e) => {
                      e.stopPropagation();
                      selectRole(r);
                    }}
                  >
                    <i class="profile-panel__role-dot"></i>
                    <span>{r.name}</span>
                  </button>
                {/each}
              </div>
            {/if}
          </div>
        </div>
      {/each}

      {#if hasMore}
        {#key users.length}
          <div
            class="profile-role-view__sentinel"
            aria-hidden="true"
            use:infiniteScroll={{ onLoad: () => void loadNextPage(), rootMargin: '320px' }}
          ></div>
        {/key}
      {/if}
      {#if loading}
        <p class="profile-role-view__loading-more">Загрузка…</p>
      {/if}
    {/if}
  </div>
</div>
