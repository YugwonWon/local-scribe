import { Module } from '@nestjs/common';
import { loadEnv } from '../config/env';
import { ShareClient } from './share-client';
import { shareEnabled } from './share-enabled';
import { SHARE_ENABLED, ShareEnabledGuard } from './share-enabled.guard';
import { MeetingShareController, SharesController } from './shares.controller';
import { SharesRepository } from './shares.repository';
import { SharesService } from './shares.service';
import { SharesSweeper } from './shares.sweeper';

@Module({
  controllers: [MeetingShareController, SharesController],
  providers: [
    SharesRepository,
    SharesService,
    SharesSweeper,
    ShareEnabledGuard,
    { provide: SHARE_ENABLED, useFactory: () => shareEnabled(loadEnv()) },
    { provide: ShareClient, // 꺼져 있으면 라우트가 404라 이 주소로 요청이 나가지 않는다. 생성자가 빈 주소를 거절해 자리만 채운다.
      useFactory: () => new ShareClient(loadEnv().SHARE_API_URL || 'http://127.0.0.1:1') },
  ],
  exports: [SharesRepository, SharesService, SHARE_ENABLED],
})
export class SharesModule {}
