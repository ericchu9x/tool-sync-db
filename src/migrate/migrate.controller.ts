import { Controller, Post, Get, Body, Res } from '@nestjs/common';
import { Response } from 'express';
import { MigrateService } from './migrate.service';

@Controller('migrate')
export class MigrateController {
  constructor(private readonly migrateService: MigrateService) {}

  @Get('test-connection')
  async testConnection(@Res() res: Response) {
    const result = await this.migrateService.testConnection();
    return res.json(result);
  }

  @Post()
  async migrate(
    @Body()
    body: {
      provider: string;
      rows: Record<string, any>[];
      targets: { entity: boolean; mkt: boolean };
      dryRun?: boolean;
    },
    @Res() res: Response,
  ) {
    if (!body.provider || !body.rows?.length) {
      return res.status(400).json({
        success: false,
        message: 'Missing provider or rows',
      });
    }

    const logs = await this.migrateService.migrate(
      body.provider,
      body.rows,
      body.targets || { entity: true, mkt: true },
      body.dryRun || false,
    );

    const hasError = logs.some((l) => l.type === 'error');
    return res.json({
      success: !hasError,
      logs,
    });
  }
}
