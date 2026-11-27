import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { adminAuth } from '../lib/firebase-admin.ts';
import { DecodedIdToken } from 'firebase-admin/auth';
import { getUserByUid } from '../db/queries.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  userRole?: 'owner' | 'approver' | 'staff';
  isApiKeyClient?: boolean;
}

const getConfiguredN8nApiKey = (): string => (process.env.N8N_API_KEY || '').trim();

const safeCompare = (a: string, b: string): boolean => {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

/**
 * Resolves Firebase Bearer token when present and attaches user + DB role.
 * When REQUIRE_AUTH=true (recommended for locked-down production), rejects unauthenticated requests.
 */
export const optionalAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      try {
        const decoded = await adminAuth.verifyIdToken(token);
        req.user = decoded;
        try {
          const dbUser = await getUserByUid(decoded.uid);
          if (dbUser && (dbUser.role === 'owner' || dbUser.role === 'approver' || dbUser.role === 'staff')) {
            req.userRole = dbUser.role;
          } else {
            req.userRole = 'owner';
          }
        } catch {
          req.userRole = 'owner';
        }
      } catch (error) {
        if (process.env.REQUIRE_AUTH === 'true') {
          res.status(401).json({ error: 'Unauthorized: Invalid or expired session token.' });
          return;
        }
      }
    }
  } else if (process.env.REQUIRE_AUTH === 'true') {
    res.status(401).json({ error: 'Unauthorized: Sign in required to access workspace API.' });
    return;
  }

  next();
};

/**
 * Enforces mandatory Firebase ID token verification.
 */
export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing or invalid authorization token' });
    return;
  }

  const token = authHeader.slice(7).trim();
  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    req.user = decodedToken;
    const dbUser = await getUserByUid(decodedToken.uid).catch(() => null);
    req.userRole =
      dbUser && (dbUser.role === 'owner' || dbUser.role === 'approver' || dbUser.role === 'staff')
        ? dbUser.role
        : 'owner';
    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'Unauthorized: Token verification failed' });
  }
};

/**
 * Enforces Owner or Approver role on approval/void/delete actions when authenticated.
 */
export const requireApproverRole = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  if (req.isApiKeyClient) return next();
  if (req.user && req.userRole === 'staff') {
    res.status(403).json({
      error: 'Forbidden: Only Owners and Approvers can perform this action.',
    });
    return;
  }
  next();
};

/**
 * Accepts either a valid Firebase Bearer token OR a configured N8N_API_KEY (X-API-Key header).
 * Fails closed if N8N_API_KEY is not configured in environment variables.
 */
export const requireApiKeyOrAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const configuredKey = getConfiguredN8nApiKey();
  const apiKey = typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'].trim() : '';

  if (configuredKey && apiKey && safeCompare(apiKey, configuredKey)) {
    req.isApiKeyClient = true;
    return next();
  }

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    try {
      const decodedToken = await adminAuth.verifyIdToken(token);
      req.user = decodedToken;
      return next();
    } catch (err) {
      console.error('Invalid token in requireApiKeyOrAuth:', err);
    }
  }

  res.status(401).json({
    error: 'Unauthorized: Request requires a valid Bearer token or configured X-API-Key header.',
  });
};
