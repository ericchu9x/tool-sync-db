import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { UploadModule } from './upload/upload.module';
import { MigrateModule } from './migrate/migrate.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    UploadModule,
    MigrateModule,
  ],
  controllers: [AppController],
})
export class AppModule {}
