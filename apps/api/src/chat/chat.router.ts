import {
  BadRequestException,
  Controller,
  Get,
  Delete,
  Patch,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import { Readable } from 'node:stream';
import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import {
  convertToModelMessages,
  stepCountIs,
  streamText,
  tool,
  type UIMessage,
} from 'ai';
import { z } from 'zod';
import { chats, GAME_STOREFRONTS, type StoredChatMessage } from '@workspace/db';
import { asNonEmptyTuple } from '@workspace/shared';
import { DatabaseService } from '@/db/database.service';
import {
  HexclaveGuard,
  type AuthenticatedRequest,
} from '@/auth/hexclave.guard';
import { GamesService } from '@/games/games.service';
import type { AppConfiguration } from '@/config/configuration';

const STOREFRONT_IDS = asNonEmptyTuple(GAME_STOREFRONTS.map(({ id }) => id));
const DEMO_STOREFRONTS = GAME_STOREFRONTS.filter(({ demoField }) => demoField);
const DEMO_STOREFRONT_IDS = asNonEmptyTuple(
  DEMO_STOREFRONTS.map(({ id }) => id),
);
const STOREFRONT_LABELS = GAME_STOREFRONTS.map(({ label }) => label).join(', ');
const DEMO_STOREFRONT_LABELS = DEMO_STOREFRONTS.map(({ label }) => label).join(
  ', ',
);

const ChatRequestSchema = z.object({
  chatId: z.string().uuid(),
  messages: z
    .array(
      z.object({
        id: z.string(),
        role: z.string(),
        parts: z.array(z.unknown()),
      }),
    )
    .min(1)
    .max(40),
});
const RenameChatSchema = z.object({ title: z.string().trim().min(1).max(80) });

function getMessageText(message: Pick<UIMessage, 'parts'>): string {
  return message.parts
    .flatMap((part) =>
      part.type === 'text' && 'text' in part ? [part.text] : [],
    )
    .join('\n')
    .trim();
}

function toStoredMessages(messages: UIMessage[]): StoredChatMessage[] {
  return messages.map((message) => ({
    id: message.id,
    role: message.role,
    parts: message.parts,
  }));
}

@ApiTags('chat')
@Controller('api/chat')
@UseGuards(HexclaveGuard)
export class ChatRouter {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly gamesService: GamesService,
    private readonly configService: ConfigService<AppConfiguration>,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List the current user’s saved chats' })
  async list(@Req() req: AuthenticatedRequest) {
    const userId = req.hexclave?.sub;

    if (typeof userId !== 'string') {
      throw new NotFoundException('Authenticated user not found');
    }

    const data = await this.databaseService.db
      .select({
        id: chats.id,
        title: chats.title,
        createdAt: chats.createdAt,
        updatedAt: chats.updatedAt,
      })
      .from(chats)
      .where(eq(chats.userId, userId))
      .orderBy(desc(chats.updatedAt))
      .limit(50);

    return { success: true, data };
  }

  @Post()
  @ApiOperation({ summary: 'Create a saved chat' })
  async create(@Req() req: AuthenticatedRequest) {
    const userId = req.hexclave?.sub;

    if (typeof userId !== 'string') {
      throw new NotFoundException('Authenticated user not found');
    }

    const id = randomUUID();
    const [data] = await this.databaseService.db
      .insert(chats)
      .values({ id, userId, title: 'New chat' })
      .returning({ id: chats.id, title: chats.title });

    return { success: true, data };
  }

  @Patch(':chatId')
  @ApiOperation({ summary: 'Rename a saved chat' })
  async rename(
    @Param('chatId') chatId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const userId = req.hexclave?.sub;

    if (typeof userId !== 'string') {
      throw new NotFoundException('Authenticated user not found');
    }

    const parsed = RenameChatSchema.safeParse(req.body);

    if (!parsed.success) {
      throw new BadRequestException('Chat title must be 1 to 80 characters');
    }

    const [data] = await this.databaseService.db
      .update(chats)
      .set({ title: parsed.data.title, updatedAt: new Date() })
      .where(and(eq(chats.id, chatId), eq(chats.userId, userId)))
      .returning({ id: chats.id, title: chats.title });

    if (!data) {
      throw new NotFoundException('Chat not found');
    }

    return { success: true, data };
  }

  @Delete(':chatId')
  @ApiOperation({ summary: 'Delete a saved chat' })
  async delete(
    @Param('chatId') chatId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const userId = req.hexclave?.sub;

    if (typeof userId !== 'string') {
      throw new NotFoundException('Authenticated user not found');
    }

    const [data] = await this.databaseService.db
      .delete(chats)
      .where(and(eq(chats.id, chatId), eq(chats.userId, userId)))
      .returning({ id: chats.id });

    if (!data) {
      throw new NotFoundException('Chat not found');
    }

    return { success: true, data };
  }

  @Get(':chatId')
  @ApiOperation({ summary: 'Get a saved chat owned by the current user' })
  async get(@Param('chatId') chatId: string, @Req() req: AuthenticatedRequest) {
    const userId = req.hexclave?.sub;

    if (typeof userId !== 'string') {
      throw new NotFoundException('Authenticated user not found');
    }

    const [data] = await this.databaseService.db
      .select({
        id: chats.id,
        title: chats.title,
        messages: chats.messages,
        createdAt: chats.createdAt,
        updatedAt: chats.updatedAt,
      })
      .from(chats)
      .where(and(eq(chats.id, chatId), eq(chats.userId, userId)))
      .limit(1);

    if (!data) {
      throw new NotFoundException('Chat not found');
    }

    return { success: true, data };
  }

  @Post('messages')
  @ApiOperation({ summary: 'Send a message and stream an AI reply' })
  async sendMessage(
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ): Promise<void> {
    const userId = req.hexclave?.sub;

    if (typeof userId !== 'string') {
      throw new NotFoundException('Authenticated user not found');
    }

    const parsed = ChatRequestSchema.safeParse(req.body);

    if (!parsed.success) {
      throw new BadRequestException('Invalid chat message payload');
    }

    const { chatId } = parsed.data;
    const [chat] = await this.databaseService.db
      .select()
      .from(chats)
      .where(and(eq(chats.id, chatId), eq(chats.userId, userId)))
      .limit(1);

    if (!chat) {
      throw new NotFoundException('Chat not found');
    }

    const incomingMessages = parsed.data.messages as UIMessage[];
    const latestMessage = incomingMessages[incomingMessages.length - 1];

    if (
      latestMessage.role !== 'user' ||
      getMessageText(latestMessage).length > 4000
    ) {
      throw new BadRequestException(
        'Send a user message under 4,000 characters',
      );
    }

    const previousMessages = chat.messages as UIMessage[];
    const modelMessages = [...previousMessages, latestMessage];
    const accountId = this.configService.get('cfAccountId', { infer: true });
    const apiToken = this.configService.get('cfApiToken', { infer: true });

    if (!accountId || !apiToken) {
      throw new Error('Cloudflare Workers AI is not configured');
    }

    const cloudflare = createOpenAICompatible({
      name: 'cloudflare-workers-ai',
      apiKey: apiToken,
      baseURL: `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1`,
    });
    const searchedGameIdsThisTurn = new Set<number>();
    const result = streamText({
      model: cloudflare('@cf/google/gemma-4-26b-a4b-it'),
      system: `You are Gaeldle’s game-library assistant. Your only supported action is adding a game to the shared catalogue and selected storefront libraries. You may search IGDB to identify games. Never claim a game was added unless the addGameToLibrary tool succeeded. Only add when the user explicitly asks to add the game, a unique game candidate is identified, and at least one storefront is specified. In the same turn that you call addGameToLibrary, first call searchGames and use an ID from those results. If a user message is not clearly asking to add a game to their library, including casual conversation, tests, general questions, or requests outside this action, respond with exactly: “That request isn’t supported yet.” Do not explain the supported features, list storefronts, or ask which game or storefront they mean in that case. When a clear add request is missing required details, ask one short, natural question about only the missing details. Supported storefronts: ${STOREFRONT_LABELS}. Demo flags are available only for: ${DEMO_STOREFRONT_LABELS}. Do not invent storefronts, IDs, or details; use search results and the user’s instructions. Do not perform any other actions.`,
      messages: await convertToModelMessages(modelMessages),
      tools: {
        searchGames: tool({
          description:
            'Search IGDB for games by title. Use this to identify a game before adding it. Returns candidates and whether they are already in the catalogue.',
          inputSchema: z.object({
            title: z.string().min(2).max(100),
          }),
          execute: async ({ title }) => {
            const results = await this.gamesService.searchIgdbGames(title);
            results.forEach((candidate) =>
              searchedGameIdsThisTurn.add(candidate.igdbId),
            );

            return results;
          },
        }),
        addGameToLibrary: tool({
          description:
            'Add a game selected from searchGames to one or more storefront libraries. Call only after the user explicitly asked to add it and specified storefronts.',
          inputSchema: z.object({
            igdbId: z.number().int().positive(),
            storefronts: z.array(z.enum(STOREFRONT_IDS)).min(1),
            demoStorefronts: z.array(z.enum(DEMO_STOREFRONT_IDS)).default([]),
          }),
          execute: ({ igdbId, storefronts, demoStorefronts }) => {
            if (!searchedGameIdsThisTurn.has(igdbId)) {
              throw new Error(
                'Search for the game in this turn and select a returned candidate before adding it.',
              );
            }
            return this.gamesService.addGameToLibraryFromChat(
              igdbId,
              storefronts,
              demoStorefronts,
              userId,
            );
          },
        }),
      },
      stopWhen: stepCountIs(5),
    });

    const response = result.toUIMessageStreamResponse({
      originalMessages: modelMessages,
      onFinish: async ({ messages }) => {
        const storedMessages = toStoredMessages(messages);
        const firstUserText =
          storedMessages
            .find((message) => message.role === 'user')
            ?.parts.flatMap((part) =>
              typeof part === 'object' &&
              part !== null &&
              'type' in part &&
              part.type === 'text' &&
              'text' in part &&
              typeof part.text === 'string'
                ? [part.text]
                : [],
            )
            .join(' ')
            .slice(0, 80) || 'New chat';

        await this.databaseService.db
          .update(chats)
          .set({
            messages: storedMessages,
            title: chat.title === 'New chat' ? firstUserText : chat.title,
            updatedAt: new Date(),
          })
          .where(and(eq(chats.id, chatId), eq(chats.userId, userId)));
      },
    });

    res.status(response.status);
    response.headers.forEach((value, key) => res.setHeader(key, value));
    res.flushHeaders();

    if (response.body) {
      Readable.fromWeb(
        response.body as import('node:stream/web').ReadableStream,
      )
        .on('error', (error) => res.destroy(error))
        .pipe(res);
    } else {
      res.end();
    }
  }
}
