import { BadRequestException, PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';

/**
 * Validates and parses input with a shared Zod schema.
 * Usage: @Body(new ZodPipe(createGroupSchema)) body: CreateGroupInput
 */
export class ZodPipe<T> implements PipeTransform<unknown, T> {
    constructor(private readonly schema: ZodType<T>) {}

    transform(value: unknown): T {
        const result = this.schema.safeParse(value);
        if (!result.success) {
            const issues = result.error.issues.map((issue) => ({
                path: issue.path.join('.'),
                message: issue.message
            }));
            throw new BadRequestException({
                code: 'VALIDATION_FAILED',
                message: issues[0]?.message ?? 'Invalid input',
                issues
            });
        }
        return result.data;
    }
}
