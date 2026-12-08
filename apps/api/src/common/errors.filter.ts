import { ArgumentsHost, Catch, HttpException, HttpStatus, Logger, type ExceptionFilter } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { PlatformError } from '@mediaflow/platform-adapters';
import type { ApiErrorBody } from '@mediaflow/shared';
import type { Response } from 'express';

/**
 * Centralized error handling. Only messages we wrote for users leave the
 * server; unexpected errors become a generic 500 and are logged.
 */
@Catch()
export class AllErrorsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Errors');

  catch(err: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (res.headersSent) {
      res.end();
      return;
    }
    let body: ApiErrorBody;
    if (err instanceof PlatformError) {
      body = { statusCode: err.httpStatus, error: HttpStatus[err.httpStatus] ?? 'Error', message: err.message, code: err.code };
    } else if (err instanceof ThrottlerException) {
      body = { statusCode: 429, error: 'Too Many Requests', message: 'Too many requests. Please slow down and try again in a minute.', code: 'RATE_LIMITED' };
    } else if (err instanceof HttpException) {
      const status = err.getStatus();
      const r = err.getResponse() as string | { message?: string | string[]; code?: string };
      const msg = typeof r === 'string' ? r : Array.isArray(r.message) ? r.message.join('; ') : (r.message ?? err.message);
      body = { statusCode: status, error: HttpStatus[status] ?? 'Error', message: msg, code: typeof r === 'object' ? r.code : undefined };
    } else {
      this.logger.error((err as Error)?.message ?? String(err), (err as Error)?.stack);
      body = { statusCode: 500, error: 'Internal Server Error', message: 'Something went wrong on our side. Please try again.' };
    }
    res.status(body.statusCode).json(body);
  }
}
