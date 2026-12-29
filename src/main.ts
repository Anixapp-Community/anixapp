import './styles/main.scss';
import { mount } from 'svelte';
import App from './App.svelte';
import './services/lobby-action-log';
import { installWindowFluo } from './fluo';
import { initWebAnixApi } from './services/anix-api-web';
import { installAnixAppImageProxyFallback } from './services/anixapp-proxy';

if (import.meta.env.VITE_TV_MODE === '1') void import('./styles/tv-flags.scss');
else void import('flag-icons/css/flag-icons.min.css');

installWindowFluo();
installAnixAppImageProxyFallback();

document.addEventListener('DOMContentLoaded', () => {
  void initWebAnixApi()
    .catch(() => false)
    .finally(() => {
      mount(App, { target: document.getElementById('app')! });
    });
});
