import './styles/main.scss';
import './styles/player-titlebar.scss';
import './services/lobby-action-log';
import { installWindowFluo } from './fluo';
import { mount, tick } from 'svelte';
import { startStandalonePlayer } from './utils/player-startup';
import PlayerApp from './PlayerApp.svelte';
import { isTvMode } from './platform/tv';
import { installUiAppearance } from './stores/ui-appearance';

const disposeUi = installUiAppearance(isTvMode());
import.meta.hot?.dispose(disposeUi);
installWindowFluo();

document.addEventListener('DOMContentLoaded', async () => {
  const target = document.getElementById('app')!;
  const started = await startStandalonePlayer(async () => {
    target.replaceChildren(); // Clear the login notice if this window was reused for an offline file.
    mount(PlayerApp, { target });
    await tick();
  });
  if (!started) target.textContent = 'Для просмотра войдите в аккаунт';
});
