import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ActivityService } from './activity/activity.service';
import { AccessGuard } from './auth/access.guard';
import { TokenService } from './auth/token.service';
import { BalancesService } from './balances/balances.service';
import { ExpensesController } from './expenses/expenses.controller';
import { ExpensesService } from './expenses/expenses.service';
import { GroupsController, InvitesController } from './groups/groups.controller';
import { GroupsService } from './groups/groups.service';
import { NotificationsController } from './notifications/notifications.controller';
import { NotificationsService } from './notifications/notifications.service';
import { PaymentsController } from './payments/payments.controller';
import { PaymentsService } from './payments/payments.service';
import { RealtimeGateway } from './realtime/realtime.gateway';
import { UsersController } from './users/users.controller';
import { UsersService } from './users/users.service';

/** The domain: groups, ledger, payments, activity, notifications, realtime. */
@Module({
    imports: [JwtModule.register({})],
    controllers: [GroupsController, InvitesController, ExpensesController, PaymentsController, UsersController, NotificationsController],
    providers: [
        TokenService,
        { provide: APP_GUARD, useClass: AccessGuard },
        RealtimeGateway,
        ActivityService,
        NotificationsService,
        BalancesService,
        GroupsService,
        ExpensesService,
        PaymentsService,
        UsersService
    ],
    exports: [TokenService, GroupsService, UsersService, NotificationsService, RealtimeGateway]
})
export class FeaturesModule {}
