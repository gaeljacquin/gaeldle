import { Injectable, NotFoundException } from '@nestjs/common';
import { eq, inArray, sql, and, desc, or } from 'drizzle-orm';
import { ConfigService } from '@nestjs/config';
import sharp from 'sharp';
import { DatabaseService } from '@/db/database.service';
import {
  games,
  GAME_STOREFRONTS,
  type Game,
  gameObject,
  type SyncOperation,
  artStyles as artStylesView,
  type ArtStyleValue,
  GameInsert,
  domainEvents,
  queriedGames,
} from '@workspace/db';
import { IgdbService, type IgdbGame } from '@/lib/igdb.service';
import { AiService } from '@/lib/ai.service';
import { S3Service } from '@/lib/s3.service';
import { R2Service } from '@/lib/r2.service';
import type { AppConfiguration } from '@/config/configuration';
import { IMAGE_GEN_DIR } from '@workspace/shared';

interface GenerateImageInput {
  igdbId: number;
  includeStoryline?: boolean;
  includeGenres?: boolean;
  includeThemes?: boolean;
  artStyle?: ArtStyleValue; // effectively artStyleValue, not renaming this to be consistent with imageGen
  provider: string;
}

@Injectable()
export class GamesService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly igdbService: IgdbService,
    private readonly aiService: AiService,
    private readonly s3Service: S3Service,
    private readonly configService: ConfigService<AppConfiguration>,
    private readonly r2Service: R2Service,
  ) {}

  async getGameByIgdbId(igdbId: number): Promise<Game | null> {
    const [game] = await this.databaseService.db
      .select(gameObject)
      .from(games)
      .where(eq(games.igdbId, igdbId))
      .limit(1);

    return game || null;
  }

  async searchIgdbGames(searchText: string) {
    const candidates = await this.igdbService.searchGamesByName(searchText);

    if (candidates.length === 0) {
      return [];
    }

    const existing = await this.databaseService.db
      .select({
        igdbId: games.igdbId,
        steam: games.steam,
        epic: games.epic,
        gog: games.gog,
        nintendo: games.nintendo,
        amazon: games.amazon,
        xbox: games.xbox,
        steamDemo: games.steamDemo,
        epicDemo: games.epicDemo,
        nintendoDemo: games.nintendoDemo,
      })
      .from(games)
      .where(
        inArray(
          games.igdbId,
          candidates.map((candidate) => candidate.id),
        ),
      );
    const existingById = new Map(existing.map((game) => [game.igdbId, game]));

    return candidates.map((candidate) => {
      const game = existingById.get(candidate.id);
      const storefronts = game
        ? [
            game.steam && 'steam',
            game.epic && 'epic',
            game.gog && 'gog',
            game.nintendo && 'nintendo',
            game.amazon && 'amazon',
            game.xbox && 'xbox',
          ].filter((storefront): storefront is string => Boolean(storefront))
        : [];

      return {
        igdbId: candidate.id,
        name: candidate.name,
        firstReleaseDate: candidate.first_release_date ?? null,
        platforms:
          candidate.platforms?.flatMap((platform) =>
            platform.name ? [platform.name] : [],
          ) ?? [],
        inCatalogue: Boolean(game),
        storefronts,
      };
    });
  }

  async addGameToLibraryFromChat(
    igdbId: number,
    storefronts: string[],
    demoStorefronts: string[],
    actorId: string,
  ) {
    if (
      storefronts.length === 0 ||
      storefronts.some(
        (storefront) => !GAME_STOREFRONTS.some(({ id }) => id === storefront),
      )
    ) {
      throw new Error('Choose at least one supported storefront.');
    }

    if (
      demoStorefronts.some(
        (storefront) =>
          !GAME_STOREFRONTS.some(
            ({ id, demoField }) => id === storefront && demoField,
          ) || !storefronts.includes(storefront),
      )
    ) {
      throw new Error(
        'Demo storefronts must be selected storefronts with demo support.',
      );
    }

    let game = await this.getGameByIgdbId(igdbId);
    const alreadyInCatalogue = Boolean(game);

    if (!game) {
      const synced = await this.syncGameByIgdbId(igdbId, false, actorId);

      game = synced?.game ?? null;
    }

    if (!game) {
      throw new Error('Game not found on IGDB.');
    }

    const updates: Partial<GameInsert> = {};
    const addedStorefronts: string[] = [];
    const addedDemoStorefronts: string[] = [];

    for (const storefrontId of storefronts) {
      const storefront = GAME_STOREFRONTS.find(({ id }) => id === storefrontId);

      if (!storefront || game[storefront.id]) {
        continue;
      }

      updates[storefront.id] = true;
      addedStorefronts.push(storefront.id);
    }

    for (const storefrontId of demoStorefronts) {
      const storefront = GAME_STOREFRONTS.find(({ id }) => id === storefrontId);
      const demoField = storefront?.demoField;

      if (!demoField) {
        continue;
      }

      if (!game[demoField]) {
        updates[demoField] = true;
        addedDemoStorefronts.push(storefrontId);
      }
    }

    const updatedGame =
      Object.keys(updates).length > 0
        ? await this.updateGame(game.id, updates)
        : game;

    return {
      igdbId,
      name: updatedGame?.name ?? game.name,
      addedStorefronts,
      addedDemoStorefronts,
      alreadyInCatalogue,
    };
  }

  async getGamesByFilter(
    filterColumn:
      | 'steam'
      | 'amazon'
      | 'gog'
      | 'epic'
      | 'xbox'
      | 'nintendo'
      | 'steamWishlist'
      | 'epicWishlist'
      | 'nintendoWishlist'
      | 'xboxWishlist'
      | 'humbleBundleWishlist',
  ): Promise<Game[]> {
    const col = games[filterColumn];

    return this.databaseService.db
      .select(gameObject)
      .from(games)
      .where(eq(col, true))
      .orderBy(games.name);
  }

  private refreshTimeout: NodeJS.Timeout | null = null;
  private pendingRefresh: Promise<void> | null = null;

  async refreshAllGamesView(immediate = false) {
    if (this.refreshTimeout) {
      clearTimeout(this.refreshTimeout);
      this.refreshTimeout = null;
    }

    if (immediate) {
      await this.performRefresh();

      return;
    }

    return new Promise<void>((resolve) => {
      this.refreshTimeout = setTimeout(() => {
        void this.performRefresh().then(() => resolve());
      }, 1000);
    });
  }

  private pendingQueriedRefresh: Promise<void> | null = null;

  async refreshQueriedGamesView(): Promise<void> {
    if (this.pendingQueriedRefresh) {
      return this.pendingQueriedRefresh;
    }

    this.pendingQueriedRefresh = (async () => {
      try {
        await this.databaseService.db.execute(
          sql`REFRESH MATERIALIZED VIEW queried_games`,
        );
      } catch (e) {
        console.error('Failed to refresh queried_games materialized view', e);
      } finally {
        this.pendingQueriedRefresh = null;
      }
    })();

    return this.pendingQueriedRefresh;
  }

  private pendingClueHistoryRefresh: Promise<void> | null = null;

  async refreshGamesClueHistoryView(): Promise<void> {
    if (this.pendingClueHistoryRefresh) {
      return this.pendingClueHistoryRefresh;
    }

    this.pendingClueHistoryRefresh = (async () => {
      try {
        await this.databaseService.db.execute(
          sql`REFRESH MATERIALIZED VIEW games_clue_history`,
        );
      } catch (e) {
        console.error(
          'Failed to refresh games_clue_history materialized view',
          e,
        );
      } finally {
        this.pendingClueHistoryRefresh = null;
      }
    })();

    return this.pendingClueHistoryRefresh;
  }

  private async performRefresh() {
    if (this.pendingRefresh) {
      return this.pendingRefresh;
    }

    this.pendingRefresh = (async () => {
      try {
        await this.databaseService.db.execute(
          sql`REFRESH MATERIALIZED VIEW all_games`,
        );
        await this.refreshQueriedGamesView();
        await this.refreshGamesClueHistoryView();
      } catch (e) {
        console.error('Failed to refresh materialized view', e);
      } finally {
        this.pendingRefresh = null;
      }
    })();

    return this.pendingRefresh;
  }

  async syncGameByIgdbId(
    igdbId: number,
    shouldRefresh = true,
    actorId = 'unknown',
  ): Promise<{
    game: Game;
    operation: SyncOperation;
  } | null> {
    let success = false;
    let errorMessage = '';
    let operation: SyncOperation | null = null;
    let syncedGame: Game | null = null;

    try {
      let gameData: GameInsert | null = null;

      try {
        const [latestEvent] = await this.databaseService.db
          .select()
          .from(domainEvents)
          .where(
            and(
              eq(domainEvents.eventType, 'game.queried'),
              sql`${domainEvents.payload}->>'igdbId' = ${String(igdbId)}`,
            ),
          )
          .orderBy(desc(domainEvents.occurredAt))
          .limit(1);

        if (latestEvent) {
          const payload = latestEvent.payload as { gameInfo?: GameInsert };
          if (payload?.gameInfo) {
            gameData = payload.gameInfo;
          }
        }
      } catch (e) {
        console.error('Failed to retrieve game info from domain events:', e);
      }

      if (!gameData) {
        const igdbGame = await this.igdbService.getGameById(igdbId);

        if (!igdbGame) {
          errorMessage = 'Game not found on IGDB';
          return null;
        }

        gameData = this.mapIgdbToGame(igdbGame);
      }

      const [existingGame] = await this.databaseService.db
        .select()
        .from(games)
        .where(eq(games.igdbId, igdbId))
        .limit(1);

      if (existingGame) {
        const [updatedGame] = await this.databaseService.db
          .update(games)
          .set({
            ...gameData,
            updatedAt: new Date(),
          })
          .where(eq(games.igdbId, igdbId))
          .returning();

        if (shouldRefresh) {
          await this.refreshAllGamesView(true);
        }

        operation = 'updated';
        syncedGame = updatedGame;
        success = true;

        return { game: updatedGame, operation };
      }

      const [newGame] = await this.databaseService.db
        .insert(games)
        .values(gameData)
        .returning();

      if (shouldRefresh) {
        await this.refreshAllGamesView(true);
      }

      operation = 'created';
      syncedGame = newGame;
      success = true;

      return { game: newGame, operation };
    } catch (e) {
      errorMessage = e instanceof Error ? e.message : String(e);
      throw e;
    } finally {
      await this.databaseService.db.insert(domainEvents).values({
        eventType: 'game.added',
        actorId,
        payload: {
          success,
          igdbId,
          operation: operation ?? undefined,
          gameId: syncedGame?.id ?? undefined,
          gameName: syncedGame?.name ?? undefined,
          error: errorMessage || undefined,
        },
      });
    }
  }

  async updateGame(
    id: number,
    updates: Partial<GameInsert>,
    shouldRefresh = true,
  ): Promise<Game | null> {
    const [updatedGame] = await this.databaseService.db
      .update(games)
      .set({
        ...updates,
        updatedAt: new Date(),
      })
      .where(eq(games.id, id))
      .returning();

    if (updatedGame) {
      await this.recordWishlistRemovalEvents([updatedGame], updates);
    }

    if (updatedGame && shouldRefresh) {
      await this.refreshAllGamesView(true);
    }

    return updatedGame || null;
  }

  async deleteGame(id: number, shouldRefresh = true): Promise<number | null> {
    const [deletedGame] = await this.databaseService.db
      .delete(games)
      .where(eq(games.id, id))
      .returning({ id: games.id });

    if (deletedGame && shouldRefresh) {
      await this.refreshAllGamesView(true);
    }

    return deletedGame?.id ?? null;
  }

  async deleteGames(ids: number[], shouldRefresh = true): Promise<number[]> {
    const deletedRows = await this.databaseService.db
      .delete(games)
      .where(inArray(games.id, ids))
      .returning({ id: games.id });

    if (deletedRows.length > 0 && shouldRefresh) {
      await this.refreshAllGamesView(true);
    }

    return deletedRows.map((row) => row.id);
  }

  async updateBulkGames(
    ids: number[],
    updates: Partial<GameInsert>,
    shouldRefresh = true,
  ): Promise<number[]> {
    const updatedRows = await this.databaseService.db
      .update(games)
      .set({
        ...updates,
        updatedAt: new Date(),
      })
      .where(inArray(games.id, ids))
      .returning({ id: games.id, name: games.name });

    if (updatedRows.length > 0) {
      await this.recordWishlistRemovalEvents(updatedRows, updates);
    }

    if (updatedRows.length > 0 && shouldRefresh) {
      await this.refreshAllGamesView(true);
    }

    return updatedRows.map((row) => row.id);
  }

  private async recordWishlistRemovalEvents(
    rows: Array<{ id: number; name?: string }>,
    updates: Partial<GameInsert>,
  ): Promise<void> {
    const wishlistKeys = [
      'steamWishlist',
      'epicWishlist',
      'nintendoWishlist',
      'xboxWishlist',
      'humbleBundleWishlist',
    ] as const;

    const wishlistMap: Record<string, string> = {
      steamWishlist: 'steam',
      epicWishlist: 'epic',
      nintendoWishlist: 'nintendo',
      xboxWishlist: 'xbox',
      humbleBundleWishlist: 'humble-bundle',
    };

    const removedKeys = wishlistKeys.filter((key) => updates[key] === false);
    if (removedKeys.length === 0 || rows.length === 0) {
      return;
    }

    const events: Array<{
      eventType: string;
      actorId: string;
      payload: Record<string, unknown>;
    }> = [];
    for (const row of rows) {
      for (const key of removedKeys) {
        events.push({
          eventType: 'wishlist.game_removed',
          actorId: 'system',
          payload: {
            gameId: row.id,
            gameName: row.name,
            wishlist: wishlistMap[key],
            wishlistKey: key,
          },
        });
      }
    }

    try {
      await this.databaseService.db.insert(domainEvents).values(events);
    } catch (error) {
      console.error('Failed to record wishlist removal event:', error);
    }
  }

  async getWishlistLastRemovedAt(wishlistOrKey: string): Promise<Date | null> {
    const [latest] = await this.databaseService.db
      .select({ occurredAt: domainEvents.occurredAt })
      .from(domainEvents)
      .where(
        and(
          eq(domainEvents.eventType, 'wishlist.game_removed'),
          or(
            sql`${domainEvents.payload}->>'wishlist' = ${wishlistOrKey}`,
            sql`${domainEvents.payload}->>'wishlistKey' = ${wishlistOrKey}`,
          ),
        ),
      )
      .orderBy(desc(domainEvents.occurredAt))
      .limit(1);

    return latest?.occurredAt ?? null;
  }

  async updateGamesHidden(
    ids: number[],
    hidden: boolean,
    shouldRefresh = true,
  ): Promise<number[]> {
    return this.updateBulkGames(ids, { hidden }, shouldRefresh);
  }

  async validateGameForAdd(
    igdbId: number,
    actorId = 'unknown',
  ): Promise<{
    igdbId: number;
    existsOnIgdb: boolean;
    alreadyInDb: boolean;
    gameName: string | null;
    canAdd: boolean;
  }> {
    const [existingRow] = await this.databaseService.db
      .select({ id: games.id, name: games.name })
      .from(games)
      .where(eq(games.igdbId, igdbId))
      .limit(1);

    if (existingRow) {
      await this.databaseService.db.insert(domainEvents).values({
        eventType: 'game.queried',
        actorId,
        payload: {
          igdbId,
          gameName: existingRow.name ?? null,
          found: true,
          alreadyInDb: true,
        },
      });

      return {
        igdbId,
        existsOnIgdb: true,
        alreadyInDb: true,
        gameName: existingRow.name ?? null,
        canAdd: false,
      };
    }

    try {
      const [cachedQueriedGame] = await this.databaseService.db
        .select()
        .from(queriedGames)
        .where(eq(queriedGames.igdbId, igdbId))
        .limit(1);

      if (cachedQueriedGame) {
        await this.databaseService.db.insert(domainEvents).values({
          eventType: 'game.queried',
          actorId,
          payload: {
            igdbId,
            gameName: cachedQueriedGame.name ?? null,
            found: true,
            alreadyInDb: false,
            gameInfo: cachedQueriedGame.gameInfo ?? undefined,
          },
        });

        return {
          igdbId,
          existsOnIgdb: true,
          alreadyInDb: false,
          gameName: cachedQueriedGame.name ?? null,
          canAdd: true,
        };
      }
    } catch (e) {
      console.error('Failed to query queried_games materialized view:', e);
    }

    try {
      const igdbGame = await this.igdbService.getGameById(igdbId);

      if (!igdbGame) {
        await this.databaseService.db.insert(domainEvents).values({
          eventType: 'game.queried',
          actorId,
          payload: {
            igdbId,
            found: false,
            alreadyInDb: false,
          },
        });

        return {
          igdbId,
          existsOnIgdb: false,
          alreadyInDb: false,
          gameName: null,
          canAdd: false,
        };
      }

      const gameData = this.mapIgdbToGame(igdbGame);

      await this.databaseService.db.insert(domainEvents).values({
        eventType: 'game.queried',
        actorId,
        payload: {
          igdbId,
          gameName: igdbGame.name ?? null,
          found: true,
          alreadyInDb: false,
          gameInfo: gameData,
        },
      });

      await this.refreshQueriedGamesView();

      return {
        igdbId,
        existsOnIgdb: true,
        alreadyInDb: false,
        gameName: igdbGame.name ?? null,
        canAdd: true,
      };
    } catch (error) {
      await this.databaseService.db.insert(domainEvents).values({
        eventType: 'game.queried',
        actorId,
        payload: {
          igdbId,
          found: false,
          alreadyInDb: false,
          error: error instanceof Error ? error.message : String(error),
        },
      });

      return {
        igdbId,
        existsOnIgdb: false,
        alreadyInDb: false,
        gameName: null,
        canAdd: false,
      };
    }
  }

  private mapIgdbToGame(igdbGame: IgdbGame): GameInsert {
    const formatUrl = (url?: string) => {
      if (!url) {
        return undefined;
      }

      const fullUrl = url.startsWith('//') ? `https:${url}` : url;

      return fullUrl.replace('t_thumb', 't_720p');
    };

    return {
      igdbId: igdbGame.id,
      name: igdbGame.name,
      summary: igdbGame.summary,
      storyline: igdbGame.storyline,
      firstReleaseDate: igdbGame.first_release_date,
      imageUrl: formatUrl(igdbGame.cover?.url),
      artworks: igdbGame.artworks?.map((art) => ({
        ...art,
        url: formatUrl(art.url),
      })),
      platforms: igdbGame.platforms?.map((p) => p.name),
      genres: igdbGame.genres?.map((g) => g.name),
      themes: igdbGame.themes?.map((t) => t.name),
      gameModes: igdbGame.game_modes?.map((m) => m.name),
      playerPerspectives: igdbGame.player_perspectives?.map((p) => p.name),
      gameEngines: igdbGame.game_engines?.map((e) => e.name),
      involvedCompanies: igdbGame.involved_companies?.map((c) => ({
        name: c.company?.name,
        developer: c.developer,
        publisher: c.publisher,
      })),
      keywords: igdbGame.keywords?.map((k) => k.name),
      franchises: igdbGame.franchises?.map((f) => f.name),
      collections: (() => {
        const list = igdbGame.collections
          ?.map((c) => c.name)
          .filter(
            (name): name is string =>
              typeof name === 'string' && name.trim().length > 0,
          );
        return list && list.length > 0 ? list : undefined;
      })(),
      releaseDates: igdbGame.release_dates?.map((rd) => ({
        date: rd.date,
        platform: rd.platform?.name,
      })),
    };
  }

  async generateImage(
    input: GenerateImageInput,
  ): Promise<{ success: boolean; url: string; data: Game } | null> {
    const {
      igdbId,
      includeStoryline,
      includeGenres,
      includeThemes,
      artStyle: artStyleValue, // effectively artStyleValue, not renaming this to be consistent with imageGen
      provider,
    } = input;
    const game = await this.getGameByIgdbId(igdbId);
    const artStyles = await this.databaseService.db
      .select()
      .from(artStylesView);

    if (!game || !artStyleValue) {
      return null;
    }

    const artStyleDescription = artStyles.find(
      (artStyle) =>
        artStyle.value.toLowerCase() === artStyleValue.toLowerCase(),
    )?.description;
    const prompt = this.buildImagePrompt(
      game,
      {
        includeStoryline: includeStoryline ?? false,
        includeGenres: includeGenres ?? false,
        includeThemes: includeThemes ?? false,
      },
      artStyleDescription!,
    );
    const rawBuffer = await this.aiService.generateImage(prompt, provider);
    const imageBuffer = await sharp(rawBuffer).jpeg({ quality: 85 }).toBuffer();
    const timestamp = Date.now();
    const key = `${IMAGE_GEN_DIR}/${igdbId}_${timestamp}.jpg`;

    await this.s3Service.uploadImage(key, imageBuffer, 'image/jpeg');

    const publicUrl = `${this.r2Service.r2PublicUrl}/${key}`;
    const list = game.imageGen ? [...game.imageGen] : [];
    const newItem = {
      [artStyleValue]: {
        url: publicUrl,
        prompt,
        provider,
      },
    };
    const existingIndex = list.findIndex(
      (item) =>
        item &&
        typeof item === 'object' &&
        Object.keys(item).some(
          (k) => k.toLowerCase() === artStyleValue.toLowerCase(),
        ),
    );

    let replacedImageUrl: string | null = null;

    if (existingIndex >= 0) {
      const matchedKey = Object.keys(list[existingIndex]).find(
        (k) => k.toLowerCase() === artStyleValue.toLowerCase(),
      )!;
      replacedImageUrl = list[existingIndex][matchedKey]?.url ?? null;
      list[existingIndex] = newItem;
    } else {
      list.push(newItem);
    }

    const updatedGame = await this.updateGame(game.id, {
      aiImageUrl: publicUrl,
      aiPrompt: prompt,
      imageGen: list,
    });

    if (!updatedGame) {
      throw new NotFoundException('Failed to update game record');
    }

    if (replacedImageUrl) {
      try {
        let oldKey = replacedImageUrl;
        if (
          this.r2Service.r2PublicUrl &&
          replacedImageUrl.startsWith(this.r2Service.r2PublicUrl)
        ) {
          oldKey = replacedImageUrl
            .slice(this.r2Service.r2PublicUrl.length)
            .replace(/^\/+/, '');
        } else {
          try {
            const urlObj = new URL(replacedImageUrl);
            oldKey = urlObj.pathname.replace(/^\/+/, '');
          } catch {
            oldKey = replacedImageUrl.replace(/^\/+/, '');
          }
        }
        oldKey = decodeURIComponent(oldKey);
        await this.s3Service.deleteFile(oldKey);
      } catch (err) {
        console.error(
          `Failed to delete replaced image file from R2 for igdbId ${igdbId}:`,
          err,
        );
      }
    }

    return { success: true, url: publicUrl, data: updatedGame };
  }

  private buildImagePrompt(
    game: Pick<
      Game,
      'name' | 'summary' | 'storyline' | 'keywords' | 'genres' | 'themes'
    >,
    options: {
      includeStoryline: boolean;
      includeGenres: boolean;
      includeThemes: boolean;
    },
    artStyleDescription: string,
  ): string {
    const parts: string[] = [];

    parts.push(
      `${artStyleDescription} of iconic characters from "${game.name}" set within the game's distinct world`,
    );

    if (game.summary) {
      parts.push(game.summary);
    }

    if (options.includeStoryline && game.storyline) {
      parts.push(game.storyline);
    }

    if (options.includeGenres && (game.genres as string[])?.length > 0) {
      parts.push(`Genre: ${(game.genres as string[]).join(', ')}`);
    }

    if (options.includeThemes && (game.themes as string[])?.length > 0) {
      parts.push(`Themes: ${(game.themes as string[]).join(', ')}`);
    }

    if ((game.keywords as string[])?.length > 0) {
      parts.push(`Keywords: ${(game.keywords as string[]).join(', ')}`);
    }

    return parts.join('. ');
  }
}
