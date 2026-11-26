import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { DomainError } from '../../common/domain/domain-error.js';

export class InvalidOAuthStateError extends DomainError {
  readonly code = 'INVALID_OAUTH_STATE';
  constructor(reason: string) {
    super(`The Google sign-in link is invalid or expired (${reason}). Start the connection again.`);
  }
}

export class GmailNotConnectedError extends DomainError {
  readonly code = 'GMAIL_NOT_CONNECTED';
  constructor() {
    super('Connect your Gmail account before running an analysis');
  }
}

export class GmailAccountUnknownError extends DomainError {
  readonly code = 'GMAIL_ACCOUNT_UNKNOWN';
  constructor() {
    super('Google did not say which account was connected. Start the connection again.');
  }
}

export class GmailAccessRevokedError extends DomainError {
  readonly code = 'GMAIL_ACCESS_REVOKED';
  constructor(googleEmail: string) {
    super(`Gmail access for ${googleEmail} expired or was revoked. Reconnect it (or disconnect it) in Settings and run the analysis again.`);
  }
}

export class GmailScopeMissingError extends DomainError {
  readonly code = 'GMAIL_SCOPE_MISSING';
  constructor(googleEmail?: string) {
    super(
      `FinSift wasn't given permission to read ${googleEmail ? `the email of ${googleEmail}` : 'your email'}. ` +
        'Connect Gmail again and tick "View your email messages and settings" on the Google screen.',
    );
  }
}

export const GMAIL_READ_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';

/**
 * Google's consent screen lets people untick individual permissions, so a successful sign-in does not
 * mean Gmail can be read: the granted scopes must be checked.
 */
export function grantsGmailRead(grantedScopes: string | null | undefined): boolean {
  return (grantedScopes ?? '').split(/\s+/).includes(GMAIL_READ_SCOPE);
}

/** What the user was doing when they went to Google: starting an analysis, or only linking an account. */
export const OAUTH_INTENTS = ['analyze', 'connect'] as const;
export type OAuthIntent = (typeof OAUTH_INTENTS)[number];

export interface OAuthStatePayload {
  userId: string;
  intent: OAuthIntent;
  nonce: string;
  exp: number;
}

const STATE_TTL_MS = 10 * 60 * 1000;

/** Signed, short-lived OAuth `state`: binds the Google callback to the Clerk user who started it and to why. */
export function signOAuthState(userId: string, intent: OAuthIntent, secret: string, now: Date): string {
  const payload: OAuthStatePayload = { userId, intent, nonce: randomBytes(12).toString('hex'), exp: now.getTime() + STATE_TTL_MS };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${sign(body, secret)}`;
}

export function verifyOAuthState(state: string, secret: string, now: Date): OAuthStatePayload {
  const [body, signature] = state.split('.');
  if (!body || !signature) throw new InvalidOAuthStateError('malformed');

  const expected = Buffer.from(sign(body, secret));
  const received = Buffer.from(signature);
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
    throw new InvalidOAuthStateError('bad signature');
  }

  const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as OAuthStatePayload;
  if (payload.exp < now.getTime()) throw new InvalidOAuthStateError('expired');
  return { ...payload, intent: payload.intent === 'connect' ? 'connect' : 'analyze' };
}

function sign(body: string, secret: string): string {
  return createHmac('sha256', secret).update(body).digest('base64url');
}
