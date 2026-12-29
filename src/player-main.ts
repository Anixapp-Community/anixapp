import './styles/main.scss';
import './styles/player-titlebar.scss';
import './services/lobby-action-log';
import { installWindowFluo } from './fluo';
import { mount, tick } from 'svelte';
import { startStandalonePlayer } from './utils/player-startup';
import PlayerApp from './PlayerApp.svelte';
import { initWebGpuAvailability } from './utils/webgpu-availability.svelte';

installWindowFluo();

document.addEventListener('DOMContentLoaded', async () => {
  const target = document.getElementById('app')!;
  const started = await startStandalonePlayer(async () => {
    // PC player — отдельное окно; без probe Anime4K всегда «Нет WebGPU».
    void initWebGpuAvailability();
    target.replaceChildren(); // Clear the login notice if this window was reused for an offline file.
    mount(PlayerApp, { target });
    await tick();
  });
  if (!started) target.textContent = 'Для просмотра войдите в аккаунт';
});
