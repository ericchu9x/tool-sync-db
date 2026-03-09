import { Controller, Get, Render } from '@nestjs/common';

@Controller()
export class AppController {
  @Get()
  @Render('index')
  root() {
    return {
      title: 'Game Init Tool',
      activeSection: 'dashboard',
    };
  }
}
