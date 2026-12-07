import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { existsSync } from 'node:fs';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { loadEnv } from './config/env';

async function bootstrap() {
    // Local .env for development; real deployments set variables in the environment.
    if (existsSync('.env')) process.loadEnvFile('.env');
    const env = loadEnv();
    const app = await NestFactory.create(AppModule.register(env), { bufferLogs: true });
    configureApp(app);
    await app.listen(env.PORT, '0.0.0.0');
}

bootstrap().catch((err) => {
    console.error(err);
    process.exit(1);
});
