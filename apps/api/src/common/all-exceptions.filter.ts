import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { Prisma } from '../generated/prisma/client';

/** Every error leaves as { code, message, ...details } JSON. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
    private readonly logger = new Logger('Exceptions');

    catch(exception: unknown, host: ArgumentsHost) {
        const res = host.switchToHttp().getResponse<Response>();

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

        this.logger.error(exception instanceof Error ? exception.stack : String(exception));
        return res.status(500).json({ code: 'INTERNAL', message: 'Something went wrong on our side' });
    }
}
