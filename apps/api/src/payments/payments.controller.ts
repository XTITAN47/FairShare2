import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { createPaymentSchema, paymentActionSchema, type CreatePaymentInput } from '@fairshare/shared';
import { z } from 'zod';
import { CurrentUser, type AuthUser } from '../common/current-user';
import { ZodPipe } from '../common/zod.pipe';
import { PaymentsService } from './payments.service';

const statusQuery = z.object({ status: z.enum(['PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED']).optional() });

@Controller('groups/:groupId')
export class PaymentsController {
    constructor(private readonly payments: PaymentsService) {}

    @Get('balances')
    summary(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string) {
        return this.payments.summary(groupId, user.id);
    }

    @Get('payments')
    list(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Query(new ZodPipe(statusQuery)) q: z.infer<typeof statusQuery>) {
        return this.payments.list(groupId, user.id, q.status);
    }

    @Post('payments')
    create(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Body(new ZodPipe(createPaymentSchema)) body: CreatePaymentInput) {
        return this.payments.create(groupId, user.id, body);
    }

    @Post('payments/:paymentId/respond')
    @HttpCode(200)
    respond(
        @CurrentUser() user: AuthUser,
        @Param('groupId') groupId: string,
        @Param('paymentId') paymentId: string,
        @Body(new ZodPipe(paymentActionSchema)) body: z.infer<typeof paymentActionSchema>
    ) {
        return this.payments.act(groupId, paymentId, user.id, body.action);
    }
}
