import { Module } from '@nestjs/common';
import { ActivityService } from './activity/activity.service';
import { BalancesService } from './balances/balances.service';
import { ExpensesController } from './expenses/expenses.controller';
import { ExpensesService } from './expenses/expenses.service';
import { GroupsController, InvitesController } from './groups/groups.controller';
import { GroupsService } from './groups/groups.service';
import { NotificationsController } from './notifications/notifications.controller';
import { NotificationsService } from './notifications/notifications.service';
import { PushService } from './notifications/push.service';
import { PaymentsController } from './payments/payments.controller';
import { PaymentsService } from './payments/payments.service';
import { RealtimeGateway } from './realtime/realtime.gateway';
import { UsersController } from './users/users.controller';

/** The domain: groups, ledger, payments, activity, notifications, realtime. */
@Module({
    controllers: [GroupsController, InvitesController, ExpensesController, PaymentsController, UsersController, NotificationsController],
    providers: [
        RealtimeGateway,
        ActivityService,
        NotificationsService,
        PushService,
        BalancesService,
        GroupsService,
        ExpensesService,
        PaymentsService
    ],
    exports: [GroupsService, NotificationsService, RealtimeGateway]
})
export class FeaturesModule {}
