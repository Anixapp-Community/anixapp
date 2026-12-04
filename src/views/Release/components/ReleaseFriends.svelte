<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { get } from 'svelte/store';
  import { isAuthenticated } from '../../../stores/auth';
  import { handleUserProfileClick } from '../../../stores/user-profile';
  import UiV2ReleaseFriends from '../../../components/uikit-v2/UiV2ReleaseFriends.svelte';
  import {
    watchFriendsForRelease,
    type FriendReleaseMatch,
    type FriendsReleaseLookupState,
  } from '../../../services/friends-release-index';

  interface Props {
    releaseId: number;
  }

  let { releaseId }: Props = $props();

  let auth = $state(get(isAuthenticated));
  let matches = $state<FriendReleaseMatch[]>([]);
  let scanning = $state(false);
  let friendsTotal = $state(0);
  let checkedCount = $state(0);
  let done = $state(false);
  let started = $state(false);
  let startedForId: number | null = null;
  let abortWatch: (() => void) | null = null;
  let unsubAuth: (() => void) | null = null;

  const idle = $derived(!started && !scanning && !done);

  function applyState(state: FriendsReleaseLookupState) {
    matches = state.matches;
    scanning = state.scanning;
    friendsTotal = state.friendsTotal;
    checkedCount = state.checkedCount;
    if (!state.scanning) done = true;
  }

  function stopWatch() {
    abortWatch?.();
    abortWatch = null;
    startedForId = null;
  }

  function startWatch(id: number) {
    if (!auth || !id || startedForId === id) return;
    stopWatch();
    startedForId = id;
    started = true;
    done = false;
    matches = [];
    scanning = true;
    friendsTotal = 0;
    checkedCount = 0;
    abortWatch = watchFriendsForRelease(id, applyState).abort;
  }

  onMount(() => {
    unsubAuth = isAuthenticated.subscribe((ok) => {
      auth = ok;
      if (!ok) {
        stopWatch();
        matches = [];
        scanning = false;
        friendsTotal = 0;
        checkedCount = 0;
        done = false;
        started = false;
      }
    });
  });

  onDestroy(() => {
    stopWatch();
    unsubAuth?.();
  });

  $effect(() => {
    void releaseId;
    if (!auth) return;

    stopWatch();
    matches = [];
    scanning = false;
    friendsTotal = 0;
    checkedCount = 0;
    done = false;
    started = false;
  });
</script>

{#if auth}
  <div class="release-page__section release-page__friends">
    <UiV2ReleaseFriends
      friends={matches}
      {idle}
      {scanning}
      {checkedCount}
      {friendsTotal}
      onLoadRequest={() => startWatch(releaseId)}
      onFriendClick={(id, event) => handleUserProfileClick(id, event)}
    />
  </div>
{/if}
