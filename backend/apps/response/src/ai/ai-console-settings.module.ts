import { Module } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AiConsoleSettings } from './ai-console-settings';

@Module({
  providers: [{ provide: AiConsoleSettings, useFactory: (db: DataSource) => new AiConsoleSettings(db), inject: [DataSource] }],
  exports: [AiConsoleSettings],
})
export class AiConsoleSettingsModule {}
