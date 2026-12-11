import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ConfigService } from './config/config.service';
import { loadEnv } from '@libs/env/load-env';

loadEnv();

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const configService = app.get(ConfigService);

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const corsOrigins = configService.getCorsOrigins();
  const corsConfig = corsOrigins
    ? {
        origin: corsOrigins,
        methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization'],
      }
    : {
        origin: true,
        methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization'],
      };

  app.enableCors(corsConfig);

  const port = configService.getPort();
  await app.listen(port, '0.0.0.0');

  console.log(`🚀 Meridiano API server running on http://0.0.0.0:${port}`);
  console.log(`📊 API endpoints:`);
  console.log(`   GET /api/briefings - List briefings`);
  console.log(`   GET /api/briefings/:id - Get briefing details`);
  console.log(`   GET /api/articles - List articles`);
  console.log(`   GET /api/articles/:id - Get article details`);
  console.log(`   GET /api/profiles - Get available feed profiles`);
  console.log(
    `   GET /api/youtube/transcriptions - List youtube transcriptions`,
  );
  console.log(
    `   GET /api/youtube/transcriptions/:id - Get youtube transcription details`,
  );
  console.log(`   GET /api/health - Health check`);
  console.log(`   GET /feeds/articles.xml - Public Articles RSS feed`);
}

void bootstrap();
