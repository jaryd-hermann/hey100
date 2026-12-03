import * as WebBrowser from 'expo-web-browser';
import { Linking } from 'react-native';

import { htg } from '@/theme/tokens';

/**
 * Opens web links in the in-app browser (Safari view) so people stay in htg.chat.
 * Anything else (mailto:, tel:, sms:, app schemes) goes to the system.
 */
export async function openLink(url: string): Promise<void> {
  const trimmed = url.trim();
  if (!trimmed) return;
  const href = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
  if (!/^https?:\/\//i.test(href)) {
    await Linking.openURL(href).catch(() => {});
    return;
  }
  try {
    await WebBrowser.openBrowserAsync(href, {
      presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
      controlsColor: htg.yours,
      toolbarColor: '#0E100F',
      dismissButtonStyle: 'done',
    });
  } catch {
    await Linking.openURL(href).catch(() => {});
  }
}
