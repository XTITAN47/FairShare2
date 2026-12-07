import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { existsSync } from 'node:fs';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { ErrorReporter } from './common/error-reporter';
import { loadEnv } from './config/env';

async function bootstrap() {
    // Local .env for development; real deployments set variables in the environment.
    if (existsSync('.env')) process.loadEnvFile('.env');
    const env = loadEnv();
    const reporter = await new ErrorReporter().init(env);
    process.on('unhandledRejection', (reason) => reporter.capture(reason));

    const app = await NestFactory.create(AppModule.register(env), { bufferLogs: true });
    configureApp(app, reporter);
    // Slightly longer than the load balancer's idle timeout, so it never reuses a closed socket.
    app.getHttpServer().keepAliveTimeout = 65_000;
    await app.listen(env.PORT, '0.0.0.0');

    // Deploys send SIGTERM: stop taking requests, finish the ones in flight, then exit.
    for (const signal of ['SIGTERM', 'SIGINT'] as const) {
        process.once(signal, async () => {
            await app.close();
            await reporter.flush();
            process.exit(0);
        });
    }
}

bootstrap().catch((err) => {
    console.error(err);
    process.exit(1);
});
