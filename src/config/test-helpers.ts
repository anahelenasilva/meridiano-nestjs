import { Config } from './config.entity';
import { ConfigService } from './config.service';

export const configsOf = (service: ConfigService): Config =>
  (service as unknown as { CONFIGS: Config }).CONFIGS;
