<script lang="ts">
  import UserAvatar from '../UserAvatar.svelte';
  import UserBadge from '../UserBadge.svelte';
  import AppBadges from '../AppBadges.svelte';

  type Props = {
    title: string;
    avatar?: string | null;
    /** `circle` — пользователь/блог; `channel` — канал. */
    shape?: 'circle' | 'channel';
    /** Красная точка (онлайн / есть новое). */
    showDot?: boolean;
    active?: boolean;
    dimmed?: boolean;
    pinned?: boolean;
    badgeUrl?: string | null;
    badgeName?: string | null;
    /** Anixart profile id → Anixapp badges next to the name. */
    profileId?: number | null;
    ariaLabel?: string;
    ariaPressed?: boolean | null;
    class?: string;
    onclick?: (e: MouseEvent) => void;
  };

  let {
    title,
    avatar = null,
    shape = 'circle',
    showDot = false,
    active = false,
    dimmed = false,
    pinned = false,
    badgeUrl = null,
    badgeName = null,
    profileId = null,
    ariaLabel,
    ariaPressed = null,
    class: className = '',
    onclick,
  }: Props = $props();

  const showBadge = $derived(!!(badgeUrl?.trim() || badgeName?.trim()));
</script>

<button data-ukv3="FeedPersonTile"
  type="button"
  class="ui-feed-person feed-subs__item {className}"
  class:feed-subs__item--active={active}
  class:feed-subs__item--dimmed={dimmed}
  class:feed-subs__item--fresh={showDot && !active}
  class:feed-subs__item--pinned={pinned}
  class:ui-feed-person--active={active}
  class:ui-feed-person--dimmed={dimmed}
  class:ui-feed-person--dot={showDot && !active}
  {title}
  aria-label={ariaLabel ?? title}
  aria-pressed={ariaPressed}
  {onclick}
>
  <span class="ui-feed-person__avatar-wrap feed-subs__avatar-wrap" aria-hidden="true">
    <span
      class="ui-feed-person__avatar feed-subs__avatar"
      class:feed-subs__avatar--channel={shape === 'channel'}
      class:ui-feed-person__avatar--channel={shape === 'channel'}
    >
      <UserAvatar src={avatar} label={title} {shape} />
    </span>
    {#if showDot}
      <span class="ui-feed-person__dot feed-subs__dot"></span>
    {/if}
  </span>
  <span class="ui-feed-person__name feed-subs__name">
    <span class="ui-feed-person__label">{title}</span>
    {#if showBadge}
      <UserBadge url={badgeUrl} name={badgeName} {profileId} size="xs" />
    {/if}
    {#if profileId}
      <AppBadges userId={profileId} size="xs" />
    {/if}
  </span>
</button>
