import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from './auth/auth.module.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { UsersModule } from './users/users.module.js';
import { RadiologistsModule } from './radiologists/radiologists.module.js';
import { XrayModule } from './xray/xray.module.js';
import { MriModule } from './mri/mri.module.js';
import { CtModule } from './ct/ct.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRoot({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      autoLoadEntities: true,
      synchronize: true,
    }),
    AuthModule,
    UsersModule,
    RadiologistsModule,
    XrayModule,
    MriModule,
    CtModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
