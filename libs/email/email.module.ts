import { DynamicModule, InjectionToken, Module, Type } from '@nestjs/common';
import { EmailService, MAILGUN_CONFIG } from './email.service';
import { MailgunConfig } from './interfaces/mailgun-config.interface';

type Injected<Tokens extends readonly InjectionToken[]> = {
  [K in keyof Tokens]: Tokens[K] extends Type<infer Instance>
    ? Instance
    : unknown;
};

@Module({})
export class EmailModule {
  static forRootAsync<const Tokens extends readonly InjectionToken[]>(options: {
    inject: Tokens;
    useFactory: (
      ...deps: Injected<Tokens>
    ) => MailgunConfig | Promise<MailgunConfig>;
  }): DynamicModule {
    return {
      module: EmailModule,
      providers: [
        {
          provide: MAILGUN_CONFIG,
          inject: [...options.inject],
          useFactory: options.useFactory,
        },
        EmailService,
      ],
      exports: [EmailService],
    };
  }
}
