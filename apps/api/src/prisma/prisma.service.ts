import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '../generated/prisma/client';

/** Driver adapter for Prisma; Postgres (pg) in production, PGlite in tests. */
export const PRISMA_ADAPTER = Symbol('PRISMA_ADAPTER');

type AdapterFactory = ConstructorParameters<typeof PrismaClient>[0] extends infer O
    ? O extends { adapter?: infer A } ? A : never
    : never;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
    constructor(@Inject(PRISMA_ADAPTER) adapter: NonNullable<AdapterFactory>) {
        super({ adapter });
    }

    async onModuleDestroy() {
        await this.$disconnect();
    }
}

/** Interactive transaction client type. */
export type Tx = Parameters<Parameters<PrismaService['$transaction']>[0]>[0];
