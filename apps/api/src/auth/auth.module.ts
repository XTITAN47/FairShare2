import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { UsersService } from '../users/users.service';
import { AccessGuard } from './access.guard';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { GoogleVerifier } from './google.verifier';
import { OtpService } from './otp.service';
import { SessionService } from './session.service';
import { TokenService } from './token.service';

@Global()
@Module({
    imports: [JwtModule.register({})],
    controllers: [AuthController],
    providers: [TokenService, SessionService, OtpService, GoogleVerifier, AuthService, UsersService, { provide: APP_GUARD, useClass: AccessGuard }],
    exports: [TokenService, SessionService, UsersService]
})
export class AuthModule {}
