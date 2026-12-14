import { Module } from '@nestjs/common';
import { AuthModule } from '@/auth/auth.module';
import { DatabaseModule } from '@/db/database.module';
import { GamesModule } from '@/games/games.module';
import { ChatRouter } from '@/chat/chat.router';

@Module({
  imports: [AuthModule, DatabaseModule, GamesModule],
  controllers: [ChatRouter],
})
export class ChatModule {}
