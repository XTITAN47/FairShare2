import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Prisma } from '../generated/prisma/client';
import { ErrorReporter } from './error-reporter';

/** Every error leaves as { code, message, ...details } JSON. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
    constructor(private readonly reporter: ErrorReporter = new ErrorReporter()) {}

    catch(exception: unknown, host: ArgumentsHost) {
        const http = host.switchToHttp();
        const res = http.getResponse<Response>();

        if (exception instanceof HttpException) {
            const status = exception.getStatus();
            const body = exception.getResponse();
            if (typeof body === 'object' && body !== null && 'code' in body) {
                return res.status(status).json(body);
            }
            const message = typeof body === 'string' ? body : ((body as { message?: string | string[] }).message ?? exception.message);
            return res.status(status).json({
                code: HttpStatus[status] ?? 'ERROR',
                message: Array.isArray(message) ? message[0] : message
            });
        }

        if (exception instanceof Prisma.PrismaClientKnownRequestError) {
            if (exception.code === 'P2002') {
                return res.status(409).json({ code: 'ALREADY_EXISTS', message: 'That already exists' });
            }
            if (exception.code === 'P2025') {
                return res.status(404).json({ code: 'NOT_FOUND', message: 'Not found' });
            }
        }

        const req = http.getRequest<Request & { user?: { id: string } }>();
        this.reporter.capture(exception, { method: req?.method, route: req?.route?.path as string | undefined, userId: req?.user?.id });
        return res.status(500).json({ code: 'INTERNAL', message: 'Something went wrong on our side' });
    }
}
