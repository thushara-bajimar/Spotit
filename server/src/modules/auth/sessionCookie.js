import { config } from '../../config/env.js';

const baseOptions = () => ({
  httpOnly: true, // not readable from JavaScript
  sameSite: 'lax', // not sent on cross-site POSTs (CSRF defence, together with the Origin check)
  secure: config.session.secureCookie,
  path: '/',
});

export function getSessionCookieName(tabId) {
  return /^[a-f0-9]{32}$/.test(tabId ?? '') ? `${config.session.cookieName}_${tabId}` : config.session.cookieName;
}

export function setSessionCookie(res, token, expiresAt, cookieName = config.session.cookieName) {
  res.cookie(cookieName, token, { ...baseOptions(), expires: expiresAt });
}

export function clearSessionCookie(res, cookieName = config.session.cookieName) {
  res.clearCookie(cookieName, baseOptions());
}
