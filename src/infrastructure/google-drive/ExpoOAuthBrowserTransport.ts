import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import { DEFAULT_GOOGLE_OAUTH_REDIRECT_URI, type OAuthBrowserPort, type OAuthHttpPostFn } from './GoogleOAuthPkceClient';

WebBrowser.maybeCompleteAuthSession();

export class ExpoOAuthBrowserAdapter implements OAuthBrowserPort {
  async openAuthSessionAsync(
    authUrl: string,
    redirectUri: string
  ): Promise<{ type: 'success'; url: string } | { type: 'cancel' | 'dismiss' | 'locked' }> {
    const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectUri);
    if (result.type === 'success' && 'url' in result && typeof result.url === 'string') {
      return { type: 'success', url: result.url };
    }
    if (result.type === 'dismiss' || result.type === 'locked') {
      return { type: result.type };
    }
    return { type: 'cancel' };
  }
}

export function resolveRuntimeRedirectUri(): string {
  const configured =
    typeof process !== 'undefined' && process.env
      ? process.env.EXPO_PUBLIC_GOOGLE_OAUTH_REDIRECT_URI?.trim()
      : undefined;
  if (configured) {
    return configured;
  }
  try {
    return AuthSession.makeRedirectUri({
      scheme: 'ruvilo',
      path: 'oauth2redirect',
    });
  } catch {
    return DEFAULT_GOOGLE_OAUTH_REDIRECT_URI;
  }
}

export const defaultOAuthHttpPost: OAuthHttpPostFn = async (url, options) => {
  const response = await fetch(url, options);
  return {
    ok: response.ok,
    status: response.status,
    text: () => response.text(),
  };
};
