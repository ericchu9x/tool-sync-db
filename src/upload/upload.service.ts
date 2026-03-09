import { Injectable } from '@nestjs/common';
import * as XLSX from 'xlsx';
import { IProviderConfig } from '../providers';

@Injectable()
export class UploadService {
  parseExcel(filePath: string): Record<string, any[]> {
    const workbook = XLSX.readFile(filePath);
    const result: Record<string, any[]> = {};

    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      result[sheetName] = XLSX.utils.sheet_to_json(sheet, { defval: '' });
    }

    return result;
  }

  generateTemplate(provider: IProviderConfig): XLSX.WorkBook {
    const wb = XLSX.utils.book_new();

    // Scan ALL placeholders {xxx} from entire provider JSON
    const columns = this.extractAllPlaceholders(provider);

    // Empty example row
    const exampleRow: Record<string, any> = {};
    for (const col of columns) {
      exampleRow[col] = '';
    }

    const ws = XLSX.utils.json_to_sheet([exampleRow], { header: columns });

    // Set column widths
    ws['!cols'] = columns.map((col) => ({
      wch: Math.max(col.length + 4, 18),
    }));

    XLSX.utils.book_append_sheet(wb, ws, 'Games');

    return wb;
  }

  private extractAllPlaceholders(provider: IProviderConfig): string[] {
    // Use raw JSON (before key override) to find all {placeholder} patterns
    const json = provider._rawJson || JSON.stringify(provider);
    const matches = json.match(/\{(\w+)\}/g) || [];
    const placeholders = matches.map((m: string) => m.slice(1, -1));

    // Deduplicate while preserving order
    return [...new Set(placeholders)];
  }
}
