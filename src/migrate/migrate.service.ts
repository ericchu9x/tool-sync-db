import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Client } from 'pg';
import { createId } from '@paralleldrive/cuid2';
import { getProvider, IProviderConfig } from '../providers';

export interface MigrateLog {
  time: string;
  msg: string;
  type: 'info' | 'success' | 'error' | 'sql';
}

@Injectable()
export class MigrateService {
  constructor(private configService: ConfigService) {}

  private getEntityClient(): Client {
    return new Client({
      host: this.configService.get('DEV_DB_ENTITY_HOST'),
      port: parseInt(this.configService.get('DEV_DB_ENTITY_PORT')),
      database: this.configService.get('DEV_DB_ENTITY_DB_NAME'),
      user: this.configService.get('DEV_DB_ENTITY_USERNAME'),
      password: this.configService.get('DEV_DB_ENTITY_PASSWORD'),
    });
  }

  private getMktClient(): Client {
    return new Client({
      host: this.configService.get('DEV_DB_MKT_HOST'),
      port: parseInt(this.configService.get('DEV_DB_MKT_PORT')),
      database: this.configService.get('DEV_DB_MKT_DB_NAME'),
      user: this.configService.get('DEV_DB_MKT_USERNAME'),
      password: this.configService.get('DEV_DB_MKT_PASSWORD'),
    });
  }

  async testConnection(): Promise<{ entity: { ok: boolean; msg: string }; mkt: { ok: boolean; msg: string } }> {
    const result = { entity: { ok: false, msg: '' }, mkt: { ok: false, msg: '' } };

    // Test Entity DB
    try {
      const client = this.getEntityClient();
      await client.connect();
      await client.query('SELECT 1');
      await client.end();
      result.entity = { ok: true, msg: `Connected (${this.configService.get('DEV_DB_ENTITY_HOST')}:${this.configService.get('DEV_DB_ENTITY_PORT')}/${this.configService.get('DEV_DB_ENTITY_DB_NAME')})` };
    } catch (err) {
      result.entity = { ok: false, msg: err.message };
    }

    // Test Marketing DB
    try {
      const client = this.getMktClient();
      await client.connect();
      await client.query('SELECT 1');
      await client.end();
      result.mkt = { ok: true, msg: `Connected (${this.configService.get('DEV_DB_MKT_HOST')}:${this.configService.get('DEV_DB_MKT_PORT')}/${this.configService.get('DEV_DB_MKT_DB_NAME')})` };
    } catch (err) {
      result.mkt = { ok: false, msg: err.message };
    }

    return result;
  }

  async migrate(
    providerKey: string,
    rows: Record<string, any>[],
    targets: { entity: boolean; mkt: boolean },
    dryRun = false,
  ): Promise<MigrateLog[]> {
    const logs: MigrateLog[] = [];
    const log = (msg: string, type: MigrateLog['type'] = 'info') => {
      logs.push({ time: new Date().toISOString().slice(11, 19), msg, type });
    };

    const provider = getProvider(providerKey);
    if (!provider) {
      log(`Provider "${providerKey}" not found`, 'error');
      return logs;
    }

    const mode = dryRun ? '[DRY-RUN] ' : '';
    log(`${mode}Starting migration for ${provider.displayName || providerKey.toUpperCase()} — ${rows.length} games`);

    let entityClient: Client | null = null;
    let mktClient: Client | null = null;

    try {
      if (!dryRun) {
        if (targets.entity) {
          entityClient = this.getEntityClient();
          await entityClient.connect();
          log('Connected to Entity DB', 'success');
        }
        if (targets.mkt) {
          mktClient = this.getMktClient();
          await mktClient.connect();
          log('Connected to Marketing DB', 'success');
        }
      } else {
        log('Dry-run mode — no DB connections, only generating SQL', 'info');
      }

      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const resolved = this.resolveProvider(provider, row);
        const gameCode = resolved.key;
        const gameName = resolved.name;

        log(`${mode}[${i + 1}/${rows.length}] Processing: ${gameName} (${gameCode})`);

        if (targets.entity) {
          await this.migrateEntity(entityClient, resolved, row, log, dryRun);
        }

        if (targets.mkt) {
          if (dryRun) {
            const fakeGameId = `<game_id_of_${gameCode}>`;
            await this.migrateMkt(null, fakeGameId, gameName, resolved, log, dryRun);
          } else if (entityClient) {
            const existing = await entityClient.query(
              'SELECT id FROM games WHERE code = $1',
              [gameCode],
            );
            if (existing.rows.length > 0) {
              await this.migrateMkt(mktClient, existing.rows[0].id, gameName, resolved, log, dryRun);
            } else {
              log(`  Skipping mkt — game "${gameCode}" not found in entity DB`, 'error');
            }
          }
        }
      }

      log(`${mode}Migration complete — ${rows.length} games processed`, 'success');
    } catch (err) {
      log(`Fatal error: ${err.message}`, 'error');
    } finally {
      if (entityClient) await entityClient.end().catch(() => {});
      if (mktClient) await mktClient.end().catch(() => {});
    }

    return logs;
  }

  private resolveProvider(
    provider: IProviderConfig,
    row: Record<string, any>,
  ): IProviderConfig & Record<string, any> {
    const rawJson = provider._rawJson || JSON.stringify(provider);

    // Replace all {placeholder} with row values
    const resolved = rawJson.replace(/\{(\w+)\}/g, (match, key) => {
      return row[key] !== undefined && row[key] !== '' ? String(row[key]) : match;
    });

    const config = JSON.parse(resolved);
    config.key = config.key || row.gameCode || row.code || '';
    config.name = config.name || row.name || '';
    config.providerId = provider.providerId; // never from placeholder
    config.operatorCodes = provider.operatorCodes;
    config.defaultCheats = provider.defaultCheats;
    config.betSettings = provider.betSettings;

    return config;
  }

  private async migrateEntity(
    client: Client | null,
    config: any,
    row: Record<string, any>,
    log: (msg: string, type?: MigrateLog['type']) => void,
    dryRun: boolean,
  ) {
    const gameCode = config.key;
    const gameName = config.name;
    const url = config.urlPattern || '';
    const logicUrl = config.logicUrlPattern || '';
    const providerId = config.providerId;
    const gameId = dryRun ? createId() : undefined;

    // 1. Insert game
    if (!dryRun) {
      const existingGame = await client.query(
        'SELECT id FROM games WHERE code = $1',
        [gameCode],
      );

      let gId: string;
      if (existingGame.rows.length > 0) {
        gId = existingGame.rows[0].id;
        log(`  Game "${gameCode}" already exists — skipping insert`);
      } else {
        gId = createId();
        const params = [gId, gameName, gameCode, 'ACTIVE', url, logicUrl, Number(row.rtp || config.rtp) || 0, Number(row.maxWin || config.maxWin) || 0, Number(row.baseBet || config.baseBet) || 1, row.series || '', providerId, config.providerOriginalId || row.providerOriginalId || gameCode];
        await client.query(
          `INSERT INTO games ("id","name","code","status","url","logic_url","rtp","max_win","base_bet","series","provider_id","provider_original_id")
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          params,
        );
        log(`  Inserted game: ${gameName}`, 'success');
      }

      // 2. game_details
      const existingDetail = await client.query(
        'SELECT id FROM game_details WHERE game_id = $1 AND language = $2',
        [gId, 'en'],
      );
      if (existingDetail.rows.length === 0) {
        await client.query(
          `INSERT INTO game_details ("id","game_id","language","name","description","preview","icon","background")
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [createId(), gId, 'en', gameName, '', '', '', ''],
        );
        log(`  Inserted game_details`, 'success');
      } else {
        log(`  game_details already exists — skipping`);
      }

      // 3. available_games
      for (const opCode of config.operatorCodes) {
        const brand = await client.query('SELECT id FROM brands WHERE code = $1', [opCode]);
        if (brand.rows.length === 0) {
          log(`  Brand "${opCode}" not found — skipping available_games`, 'error');
          continue;
        }
        const brandId = brand.rows[0].id;
        const existingAg = await client.query(
          'SELECT id FROM available_games WHERE brand_id = $1 AND game_id = $2',
          [brandId, gId],
        );
        if (existingAg.rows.length === 0) {
          await client.query(
            `INSERT INTO available_games ("id","brand_id","game_id","status","url","logic_url","feature_set_id","tags")
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [createId(), brandId, gId, 'ACTIVE', '', '', '', '{}'],
          );
          log(`  Inserted available_games for brand "${opCode}"`, 'success');
        } else {
          log(`  available_games for "${opCode}" already exists — skipping`);
        }
      }

      // 4. bet_settings
      for (const bs of config.betSettings) {
        const betSizes = JSON.stringify(bs.betSizes.map((v: number) => ({ value: v, default: v === bs.betSizeDefault })));
        const betLevels = JSON.stringify(bs.betLevels.map((v: number) => ({ value: v, default: v === bs.betLevelDefault })));
        const totalBetLimit = JSON.stringify([bs.minBet, bs.maxBet]);
        const existingBs = await client.query('SELECT id FROM bet_settings WHERE game_id = $1 AND currency = $2', [gId, bs.currency]);
        if (existingBs.rows.length === 0) {
          await client.query(
            `INSERT INTO bet_settings ("id","game_id","currency","total_bet_limit","bet_sizes","bet_levels") VALUES ($1,$2,$3,$4,$5,$6)`,
            [createId(), gId, bs.currency, totalBetLimit, betSizes, betLevels],
          );
          log(`  Inserted bet_settings for ${bs.currency}`, 'success');
        } else {
          await client.query(
            `UPDATE bet_settings SET "bet_sizes" = $1, "bet_levels" = $2, "total_bet_limit" = $3, "updated" = NOW() WHERE "game_id" = $4 AND "currency" = $5`,
            [betSizes, betLevels, totalBetLimit, gId, bs.currency],
          );
          log(`  Updated bet_settings for ${bs.currency}`, 'success');
        }
      }
    } else {
      // === DRY RUN: just log SQL ===
      const gId = gameId;
      const provOrigId = config.providerOriginalId || row.providerOriginalId || gameCode;

      const gameParams = [gId, gameName, gameCode, 'ACTIVE', url, logicUrl, Number(row.rtp || config.rtp) || 0, Number(row.maxWin || config.maxWin) || 0, Number(row.baseBet || config.baseBet) || 1, row.series || '', providerId, provOrigId];
      log(`  INSERT INTO games ("id","name","code","status","url","logic_url","rtp","max_win","base_bet","series","provider_id","provider_original_id")`, 'sql');
      log(`    VALUES (${gameParams.map((p) => typeof p === 'string' ? `'${p}'` : p).join(', ')})`, 'sql');

      const detailId = createId();
      log(`  INSERT INTO game_details ("id","game_id","language","name","description","preview","icon","background")`, 'sql');
      log(`    VALUES ('${detailId}', '${gId}', 'en', '${gameName}', '', '', '', '')`, 'sql');

      for (const opCode of config.operatorCodes) {
        const agId = createId();
        log(`  INSERT INTO available_games ("id","brand_id","game_id","status","url","logic_url","feature_set_id","tags")`, 'sql');
        log(`    VALUES ('${agId}', <brand_id_of_${opCode}>, '${gId}', 'ACTIVE', '', '', '', '{}')`, 'sql');
      }

      for (const bs of config.betSettings) {
        const betSizes = JSON.stringify(bs.betSizes.map((v: number) => ({ value: v, default: v === bs.betSizeDefault })));
        const betLevels = JSON.stringify(bs.betLevels.map((v: number) => ({ value: v, default: v === bs.betLevelDefault })));
        const totalBetLimit = JSON.stringify([bs.minBet, bs.maxBet]);
        const bsId = createId();
        log(`  INSERT INTO bet_settings ("id","game_id","currency","total_bet_limit","bet_sizes","bet_levels")`, 'sql');
        log(`    VALUES ('${bsId}', '${gId}', '${bs.currency}', '${totalBetLimit}', '${betSizes}', '${betLevels}')`, 'sql');
      }
    }
  }

  private async migrateMkt(
    client: Client | null,
    gameId: string,
    gameName: string,
    config: any,
    log: (msg: string, type?: MigrateLog['type']) => void,
    dryRun: boolean,
  ) {
    for (const cheat of config.defaultCheats) {
      const cheatName = `${gameName} - ${cheat}`;
      const script = JSON.stringify([{ mode: cheat, remainingSpin: 1 }]);

      if (!dryRun) {
        const existing = await client.query(
          'SELECT id FROM trigger_templates WHERE game_id = $1 AND name LIKE $2',
          [gameId, `%${cheat}%`],
        );
        if (existing.rows.length === 0) {
          await client.query(
            `INSERT INTO trigger_templates ("id","game_id","name","description","enabled","script") VALUES ($1,$2,$3,$4,$5,$6)`,
            [createId(), gameId, cheatName, 'Default', true, script],
          );
          log(`  Inserted trigger_template: ${cheat}`, 'success');
        } else {
          log(`  trigger_template "${cheat}" already exists — skipping`);
        }
      } else {
        const ttId = createId();
        log(`  INSERT INTO trigger_templates ("id","game_id","name","description","enabled","script")`, 'sql');
        log(`    VALUES ('${ttId}', '${gameId}', '${cheatName}', 'Default', true, '${script}')`, 'sql');
      }
    }
  }
}
