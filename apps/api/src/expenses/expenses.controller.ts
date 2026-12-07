import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { commentSchema, expenseInputSchema, listExpensesQuerySchema, type ExpenseInput } from '@fairshare/shared';
import { z } from 'zod';
import { CurrentUser, type AuthUser } from '../common/current-user';
import { ZodPipe } from '../common/zod.pipe';
import { ExpensesService } from './expenses.service';

const updateExpenseSchema = z.object({ version: z.number().int().positive() }).and(expenseInputSchema);

@Controller('groups/:groupId/expenses')
export class ExpensesController {
    constructor(private readonly expenses: ExpensesService) {}

    @Get()
    list(
        @CurrentUser() user: AuthUser,
        @Param('groupId') groupId: string,
        @Query(new ZodPipe(listExpensesQuerySchema)) q: z.infer<typeof listExpensesQuerySchema>
    ) {
        return this.expenses.list(groupId, user.id, q);
    }

    @Post()
    create(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Body(new ZodPipe(expenseInputSchema)) body: ExpenseInput) {
        return this.expenses.create(groupId, user.id, body);
    }

    @Get(':expenseId')
    get(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('expenseId') expenseId: string) {
        return this.expenses.get(groupId, expenseId, user.id);
    }

    @Put(':expenseId')
    update(
        @CurrentUser() user: AuthUser,
        @Param('groupId') groupId: string,
        @Param('expenseId') expenseId: string,
        @Body(new ZodPipe(updateExpenseSchema)) body: z.infer<typeof updateExpenseSchema>
    ) {
        const { version, ...input } = body;
        return this.expenses.update(groupId, expenseId, user.id, input as ExpenseInput, version);
    }

    @Delete(':expenseId')
    remove(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('expenseId') expenseId: string) {
        return this.expenses.remove(groupId, expenseId, user.id);
    }

    @Post(':expenseId/restore')
    @HttpCode(200)
    restore(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('expenseId') expenseId: string) {
        return this.expenses.restore(groupId, expenseId, user.id);
    }

    @Get(':expenseId/comments')
    comments(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('expenseId') expenseId: string) {
        return this.expenses.listComments(groupId, expenseId, user.id);
    }

    @Post(':expenseId/comments')
    addComment(
        @CurrentUser() user: AuthUser,
        @Param('groupId') groupId: string,
        @Param('expenseId') expenseId: string,
        @Body(new ZodPipe(commentSchema)) body: { body: string }
    ) {
        return this.expenses.addComment(groupId, expenseId, user.id, body.body);
    }

    @Delete(':expenseId/comments/:commentId')
    deleteComment(
        @CurrentUser() user: AuthUser,
        @Param('groupId') groupId: string,
        @Param('expenseId') expenseId: string,
        @Param('commentId') commentId: string
    ) {
        return this.expenses.deleteComment(groupId, expenseId, commentId, user.id);
    }
}
