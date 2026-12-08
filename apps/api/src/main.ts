import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import type { AppConfig } from './config';
import { CONFIG } from './core/tokens';
import { SESSION_HEADER } from './common/session';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: false });
  const cfg = app.get<AppConfig>(CONFIG);

  if (cfg.trustProxy) app.set('trust proxy', 1); // correct client IPs for rate limiting behind Render/Railway proxies
  app.disable('x-powered-by');
  app.useBodyParser('json', { limit: '16kb' });
  app.setGlobalPrefix('api');
  app.enableCors({
    origin: cfg.corsOrigins,
    methods: ['GET', 'POST', 'DELETE'],
    allowedHeaders: ['content-type', SESSION_HEADER],
    exposedHeaders: ['content-disposition', 'content-length'],
    maxAge: 600,
  });
  app.use((_req: unknown, res: { setHeader(k: string, v: string): void }, next: () => void) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    next();
  });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.enableShutdownHooks();

  const doc = new DocumentBuilder()
    .setTitle('MediaFlow API')
    .setDescription('Analyze media links from authorized sources and produce downloads. See README for platform capabilities.')
    .setVersion('0.1.0')
    .build();
  SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, doc));

  await app.listen(cfg.port, '0.0.0.0');
  new Logger('Bootstrap').log(`MediaFlow API on http://localhost:${cfg.port}/api (docs: /api/docs) · queue=${cfg.queueDriver} · temp=${cfg.tempDir}`);
}

void bootstrap();
