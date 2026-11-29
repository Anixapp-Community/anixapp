import { Capacitor, registerPlugin } from '@capacitor/core';
import { WatchStatsError, type WatchStatsRequest, type WatchStatsResponse } from '../../electron/lib/watch-stats-model.mjs';
import { isTvMode } from '../platform/tv';

interface WatchStatsPlugin {
  setActiveProfile(options: { profileId: number | null }): Promise<void>;
  request(options: WatchStatsRequest): Promise<WatchStatsResponse>;
}

const plugin = registerPlugin<WatchStatsPlugin>('AnixWatchStats');

export function isAndroidWatchStats(): boolean {
  return Capacitor.getPlatform() === 'android' && !isTvMode();
}

export function setNativeWatchStatsProfile(profileId: number | null): Promise<void> {
  return plugin.setActiveProfile({ profileId });
}

export function requestNativeWatchStats(request: WatchStatsRequest): Promise<WatchStatsResponse> {
  if (!Capacitor.isPluginAvailable('AnixWatchStats')) {
    throw new WatchStatsError('unavailable', 'Статистика просмотра недоступна в этой версии приложения');
  }
  return plugin.request(request);
}
