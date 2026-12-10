import { config } from '../config/env.js';
import { HttpError } from '../utils/httpError.js';
import { readCookie } from '../utils/cookies.js';
import { createSession, deleteUserSessions, findSession, touchSession } from '../modules/auth/session.service.js';
import { clearSessionCookie, getSessionCookieName, setSessionCookie } from '../modules/auth/sessionCookie.js';

/**
 * Runs on every API request. If the session cookie is valid, sets
 * req.user = { id, role } and req.sessionToken. Suspended users are logged
 * out immediately (all their sessions are deleted).
 */
export function createSessionLoader({ db }) {
  return (req, res, next) => {
    req.user = null;
    req.sessionToken = null;
    const tabId = req.get('X-Spotit-Tab-Id');
    req.sessionCookieName = getSessionCookieName(tabId);
    const hasTabScope = req.sessionCookieName !== config.session.cookieName;
    const legacyToken = hasTabScope ? readCookie(req, config.session.cookieName) : null;
    req.legacySessionToken = legacyToken;
    if (hasTabScope) res.setHeader('X-Spotit-Tab-Ready', '1');

    let token = readCookie(req, req.sessionCookieName);
    const needsLegacyMigration =
      hasTabScope && !token && req.get('X-Spotit-Tab-Ready') !== '1' && Boolean(legacyToken);
    if (needsLegacyMigration) token = legacyToken;
    if (!token) return next();

    const session = findSession(db, token);
    if (!session) {
      clearSessionCookie(res, req.sessionCookieName);
      return next();
    }
    if (session.accountStatus !== 'active') {
      deleteUserSessions(db, session.userId);
      clearSessionCookie(res, req.sessionCookieName);
      return next();
    }

    if (needsLegacyMigration) {
      // Give this tab a separate server session before assigning its own cookie.
      const migrated = createSession(db, session.userId, config.session.ttlDays);
      token = migrated.token;
      setSessionCookie(res, token, migrated.expiresAt, req.sessionCookieName);
    }

    const activeSession = needsLegacyMigration ? findSession(db, token) : session;
    touchSession(db, activeSession.id);
    req.user = { id: session.userId, role: session.role };
    req.sessionToken = token;
    return next();
  };
}

/** Rejects anonymous requests with 401. */
export function requireAuth(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'AUTH_REQUIRED', 'Please log in.'));
  return next();
}

/**
 * Allows only the given roles. Use on routers or individual routes:
 *   router.use(requireRole('admin'))
 */
export function requireRole(...roles) {
  return [
    requireAuth,
    (req, _res, next) => {
      if (!roles.includes(req.user.role)) {
        return next(new HttpError(403, 'FORBIDDEN', 'You do not have access to this resource.'));
      }
      return next();
    },
  ];
}
