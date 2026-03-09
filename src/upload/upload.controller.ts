import {
  Controller,
  Post,
  Get,
  Render,
  UploadedFile,
  UseInterceptors,
  Res,
  Param,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname, join } from 'path';
import { Response } from 'express';
import * as XLSX from 'xlsx';
import { UploadService } from './upload.service';
import { getAllProviders, getProvider } from '../providers';

const storage = diskStorage({
  destination: join(__dirname, '..', '..', 'uploads'),
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, uniqueSuffix + extname(file.originalname));
  },
});

@Controller('upload')
export class UploadController {
  constructor(private readonly uploadService: UploadService) {}

  @Get()
  @Render('upload')
  uploadPage() {
    return {
      title: 'Import Excel',
      activeSection: 'upload',
      providers: getAllProviders().map((p) => ({ key: p.key, name: p.displayName || p.name })),
    };
  }

  @Post()
  @UseInterceptors(FileInterceptor('file', { storage }))
  async handleUpload(
    @UploadedFile() file: Express.Multer.File,
    @Res() res: Response,
  ) {
    if (!file) {
      return res.status(400).json({ success: false, message: 'No file uploaded' });
    }

    try {
      const data = this.uploadService.parseExcel(file.path);
      return res.json({
        success: true,
        filename: file.originalname,
        sheets: data,
      });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  @Get('provider/:key')
  async getProviderConfig(@Param('key') key: string, @Res() res: Response) {
    const provider = getProvider(key);
    if (!provider) {
      return res.status(404).json({ success: false, message: 'Provider not found' });
    }
    return res.json({ success: true, provider });
  }

  @Get('template/:key')
  async downloadTemplate(@Param('key') key: string, @Res() res: Response) {
    const provider = getProvider(key);
    if (!provider) {
      return res.status(404).json({ success: false, message: 'Provider not found' });
    }

    const wb = this.uploadService.generateTemplate(provider);
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=template-${key}.xlsx`);
    return res.send(buf);
  }
}
