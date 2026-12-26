import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';

let initialized = false;

/**
 * Configures Android native integration:
 * - Forest Green (#174D38) status bar that never overlaps WebView content
 * - Hardware/gesture Back button navigation within React Router history
 */
export async function initNativeAndroidBridge() {
  if (initialized || !Capacitor.isNativePlatform()) return;
  initialized = true;

  try {
    await StatusBar.setOverlaysWebView({ overlay: false });
    await StatusBar.setBackgroundColor({ color: '#174D38' });
    await StatusBar.setStyle({ style: Style.Dark });
  } catch {
    // Ignore on platforms where StatusBar is unavailable
  }

  try {
    await CapApp.addListener('backButton', ({ canGoBack }) => {
      const path = window.location.pathname;
      if (canGoBack && path !== '/' && path !== '/login') {
        window.history.back();
      } else {
        CapApp.minimizeApp();
      }
    });
  } catch {
    // Ignore if App listener unavailable
  }
}
