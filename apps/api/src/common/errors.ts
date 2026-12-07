import { HttpException, HttpStatus } from '@nestjs/common';

/** Domain error with a stable machine-readable code for the apps. */
export class AppError extends HttpException {
    constructor(status: HttpStatus, code: string, message: string, details?: Record<string, unknown>) {
        super({ code, message, ...details }, status);
    }
}

export const notFound = (what: string) => new AppError(HttpStatus.NOT_FOUND, 'NOT_FOUND', `${what} not found`);
export const forbidden = (message = 'You do not have access to this') =>
    new AppError(HttpStatus.FORBIDDEN, 'FORBIDDEN', message);
export const badRequest = (code: string, message: string) => new AppError(HttpStatus.BAD_REQUEST, code, message);
export const conflict = (code: string, message: string) => new AppError(HttpStatus.CONFLICT, code, message);
export const unauthorized = (message = 'Please sign in again') =>
    new AppError(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', message);
