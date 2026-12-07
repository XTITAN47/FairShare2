import { Global, Inject, Injectable, Logger, Module } from '@nestjs/common';
import { ENV, Env } from '../config/env';

export interface OutgoingEmail {
    to: string;
    subject: string;
    text: string;
    html?: string;
}

/** Sends one-time codes by SMS. */
export abstract class SmsSender {
    abstract sendOtp(phone: string, code: string): Promise<void>;
}

export abstract class EmailSender {
    abstract send(email: OutgoingEmail): Promise<void>;
}

/** Development and tests: log instead of sending, and keep the last messages around. */
@Injectable()
export class ConsoleSmsSender extends SmsSender {
    private readonly log = new Logger('SMS');
    readonly outbox: { phone: string; code: string }[] = [];

    async sendOtp(phone: string, code: string) {
        this.outbox.push({ phone, code });
        if (this.outbox.length > 50) this.outbox.shift();
        this.log.log(`OTP for ${phone}: ${code}`);
    }
}

@Injectable()
export class ConsoleEmailSender extends EmailSender {
    private readonly log = new Logger('Email');
    readonly outbox: OutgoingEmail[] = [];

    async send(email: OutgoingEmail) {
        this.outbox.push(email);
        if (this.outbox.length > 50) this.outbox.shift();
        this.log.log(`To ${email.to}: ${email.subject}\n${email.text}`);
    }
}

async function post(url: string, init: RequestInit, what: string) {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`${what} failed with ${res.status}: ${body.slice(0, 300)}`);
    }
}

/** MSG91 OTP flow. The DLT template must contain an ##otp## variable. */
@Injectable()
export class Msg91SmsSender extends SmsSender {
    constructor(@Inject(ENV) private readonly env: Env) {
        super();
    }

    async sendOtp(phone: string, code: string) {
        await post(
            'https://control.msg91.com/api/v5/flow',
            {
                method: 'POST',
                headers: { authkey: this.env.MSG91_AUTH_KEY!, 'content-type': 'application/json' },
                body: JSON.stringify({ template_id: this.env.MSG91_TEMPLATE_ID, short_url: '0', recipients: [{ mobiles: phone.replace(/^\+/, ''), otp: code }] })
            },
            'MSG91'
        );
    }
}

@Injectable()
export class TwilioSmsSender extends SmsSender {
    constructor(@Inject(ENV) private readonly env: Env) {
        super();
    }

    async sendOtp(phone: string, code: string) {
        const sid = this.env.TWILIO_ACCOUNT_SID!;
        await post(
            `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`,
            {
                method: 'POST',
                headers: {
                    authorization: `Basic ${Buffer.from(`${sid}:${this.env.TWILIO_AUTH_TOKEN}`).toString('base64')}`,
                    'content-type': 'application/x-www-form-urlencoded'
                },
                body: new URLSearchParams({ To: phone, From: this.env.TWILIO_FROM!, Body: `${code} is your FairShare code. It expires in 10 minutes.` })
            },
            'Twilio'
        );
    }
}

@Injectable()
export class ResendEmailSender extends EmailSender {
    constructor(@Inject(ENV) private readonly env: Env) {
        super();
    }

    async send(email: OutgoingEmail) {
        await post(
            'https://api.resend.com/emails',
            {
                method: 'POST',
                headers: { authorization: `Bearer ${this.env.RESEND_API_KEY}`, 'content-type': 'application/json' },
                body: JSON.stringify({ from: this.env.EMAIL_FROM, to: [email.to], subject: email.subject, text: email.text, html: email.html })
            },
            'Resend'
        );
    }
}

@Global()
@Module({
    providers: [
        {
            provide: SmsSender,
            inject: [ENV],
            useFactory: (env: Env) =>
                env.SMS_PROVIDER === 'msg91' ? new Msg91SmsSender(env) : env.SMS_PROVIDER === 'twilio' ? new TwilioSmsSender(env) : new ConsoleSmsSender()
        },
        {
            provide: EmailSender,
            inject: [ENV],
            useFactory: (env: Env) => (env.EMAIL_PROVIDER === 'resend' ? new ResendEmailSender(env) : new ConsoleEmailSender())
        }
    ],
    exports: [SmsSender, EmailSender]
})
export class MessagingModule {}
