'use strict';

const { app } = require('electron');
const config = require('../lib/config-store');

function isLinuxWayland() {
  if (process.platform !== 'linux') return false;
  const session = String(process.env.XDG_SESSION_TYPE || '').toLowerCase();
  if (session === 'x11') return false;
  if (session === 'wayland') return true;
  return Boolean(process.env.WAYLAND_DISPLAY);
}

function applyGpuFlags() {
  if (!config.getAdaptiveAcceleration()) {
    app.disableHardwareAcceleration();
  }

  // Звуки уведомлений в скрытом окне без жеста пользователя.
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

  // Keep the compositor's VSync, driver blocklist and supported graphics API.
  // In particular, forcing Vulkan display on Linux/X11 can stall video and UI together.
  if (process.platform === 'win32') {
    app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
  }
  if (process.platform === 'linux') {
    app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
    if (isLinuxWayland()) {
      // The Vulkan display path produces white video on some native Wayland configurations.
      app.commandLine.appendSwitch('disable-features', 'Vulkan,UseVulkanForDisplay,DefaultANGLEVulkan,VulkanFromANGLE');
    }
  }
}

module.exports = { applyGpuFlags };
