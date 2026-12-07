import { Global, Module } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { ENV, Env } from '../config/env';
import { PRISMA_ADAPTER, PrismaService } from './prisma.service';

@Global()
@Module({
    providers: [
        {
            provide: PRISMA_ADAPTER,
            inject: [ENV],
            useFactory: (env: Env) => {
                if (!env.DATABASE_URL) {
                    throw new Error('DATABASE_URL is not set');
                }
                return new PrismaPg({ connectionString: env.DATABASE_URL, max: 10 });
            }
        },
        PrismaService
    ],
    exports: [PrismaService]
})
export class PrismaModule {}
