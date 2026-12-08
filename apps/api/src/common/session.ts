import { BadRequestException, createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

export const SESSION_HEADER = 'x-mediaflow-session';
const SESSION_RE = /^[A-Za-z0-9_-]{16,64}$/;

/**
 * Anonymous guest session: a random id the browser generates and keeps in
 * localStorage. It scopes jobs/history without accounts or cookies. It is
 * not authentication — anyone with the id sees that history, so it is random
 * and never shown in URLs except for SSE (EventSource can't send headers).
 */
export const SessionId = createParamDecorator((_: unknown, ctx: ExecutionContext): string => {
  const req = ctx.switchToHttp().getRequest<Request>();
  const raw = (req.headers[SESSION_HEADER] as string | undefined) ?? (typeof req.query.session === 'string' ? req.query.session : undefined);
  if (!raw || !SESSION_RE.test(raw)) {
    throw new BadRequestException({ message: 'Missing or invalid session id.', code: 'INVALID_SESSION' });
  }
  return raw;
});
