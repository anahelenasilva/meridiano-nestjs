import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import Mailgun from 'mailgun.js';
import { EmailModule } from './email.module';
import { EmailService } from './email.service';

jest.mock('mailgun.js');

class AppConfig {
  getMailgunConfig() {
    return Promise.resolve({
      apiKey: 'app-key',
      domain: 'app-domain.com',
      url: 'https://api.eu.mailgun.net',
    });
  }
}

@Global()
@Module({ providers: [AppConfig], exports: [AppConfig] })
class GlobalAppConfigModule {}

describe('EmailModule', () => {
  const mailgunClient = jest
    .fn()
    .mockReturnValue({ messages: { create: jest.fn() } });

  beforeEach(() => {
    jest
      .mocked(Mailgun)
      .mockImplementation(
        () => ({ client: mailgunClient }) as unknown as Mailgun,
      );
  });

  it('builds the Mailgun client from the config its factory resolves', async () => {
    const testingModule = await Test.createTestingModule({
      imports: [
        GlobalAppConfigModule,
        EmailModule.forRootAsync({
          inject: [AppConfig],
          useFactory: (config) => config.getMailgunConfig(),
        }),
      ],
    }).compile();

    expect(testingModule.get(EmailService)).toBeInstanceOf(EmailService);
    expect(mailgunClient).toHaveBeenCalledWith({
      username: 'api',
      key: 'app-key',
      url: 'https://api.eu.mailgun.net',
    });
  });

  it('types the factory arguments from inject', () => {
    EmailModule.forRootAsync({
      inject: [AppConfig],
      // @ts-expect-error inject hands the factory an AppConfig, not a string
      useFactory: (config: string) => ({ apiKey: config, domain: config }),
    });
  });
});
