import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

export interface IBetSetting {
  currency: string;
  betSizes: number[];
  betLevels: number[];
  betSizeDefault: number;
  betLevelDefault: number;
  minBet: number;
  maxBet: number;
}

export interface IProviderConfig {
  key: string;
  name: string;
  displayName?: string;
  providerId: string;
  urlPattern: string;
  logicUrlPattern: string;
  operatorCodes: string[];
  defaultCheats: string[];
  betSettings: IBetSetting[];
  _rawJson?: string; // original JSON for placeholder extraction
}

const providersDir = join(__dirname);
const providerConfigs: Map<string, IProviderConfig> = new Map();

// Auto-load all .json files from this directory
// Use filename (without extension) as provider key
const jsonFiles = readdirSync(providersDir).filter((f) => f.endsWith('.json'));
for (const file of jsonFiles) {
  const raw = readFileSync(join(providersDir, file), 'utf-8');
  const config: IProviderConfig = JSON.parse(raw);
  const fileKey = file.replace('.json', '');
  config.key = fileKey;
  config._rawJson = raw;
  // If name is a placeholder like {name}, use displayName or capitalize file key
  if (!config.displayName) {
    config.displayName = config.name.startsWith('{')
      ? fileKey.toUpperCase()
      : config.name;
  }
  providerConfigs.set(fileKey, config);
}

export function getProvider(key: string): IProviderConfig | undefined {
  return providerConfigs.get(key);
}

export function getAllProviders(): IProviderConfig[] {
  return Array.from(providerConfigs.values());
}

export function getProviderList(): { key: string; name: string }[] {
  return getAllProviders().map((p) => ({ key: p.key, name: p.name }));
}
