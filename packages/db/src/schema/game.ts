import { InferInsertModel, sql } from 'drizzle-orm';
import {
  pgTable,
  serial,
  varchar,
  timestamp,
  integer,
  json,
  pgMaterializedView,
  index,
  text,
  boolean,
} from 'drizzle-orm/pg-core';
import { createSelectSchema, createInsertSchema } from 'drizzle-zod';
import { z } from 'zod';
import {
  DotPaths,
  LIBRARY_STOREFRONTS,
  type LibraryStorefront,
} from '@workspace/shared';

export const SyncOperationSchema = z.enum(['created', 'updated']);

export type SyncOperation = z.infer<typeof SyncOperationSchema>;

export const games = pgTable(
  'game',
  {
    id: serial('id').primaryKey(),
    igdbId: integer('igdb_id').notNull().unique('games_igdb_key'),
    name: varchar('name', { length: 255 }).notNull(),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'date',
    }).defaultNow(),
    updatedAt: timestamp('updated_at', {
      withTimezone: true,
      mode: 'date',
    })
      .defaultNow()
      .$onUpdate(() => new Date()),
    imageUrl: varchar('image_url'),
    aiImageUrl: varchar('ai_image_url'),
    aiPrompt: varchar('ai_prompt'),
    imageGen: json('image_gen').$type<
      Array<
        Record<
          string,
          {
            url: string;
            prompt: string;
            provider: string;
          }
        >
      >
    >(),
    clue: json('clue').$type<{
      clue: string;
      prompt: string;
      provider: string;
      model: string;
      createdAt: string;
    }>(),
    artworks: json('artworks').$type<any>(),
    keywords: json('keywords').$type<any>(),
    franchises: json('franchises').$type<any>(),
    collections: json('collections').$type<any>(),
    gameEngines: json('game_engines').$type<any>(),
    gameModes: json('game_modes').$type<any>(),
    genres: json('genres').$type<any>(),
    involvedCompanies: json('involved_companies').$type<any>(),
    platforms: json('platforms').$type<any>(),
    playerPerspectives: json('player_perspectives').$type<any>(),
    releaseDates: json('release_dates').$type<any>(),
    themes: json('themes').$type<any>(),
    firstReleaseDate: integer('first_release_date'),
    summary: text('summary'),
    storyline: text('storyline'),
    steam: boolean('steam').default(false).notNull(),
    epic: boolean('epic').default(false).notNull(),
    gog: boolean('gog').default(false).notNull(),
    nintendo: boolean('nintendo').default(false).notNull(),
    amazon: boolean('amazon').default(false).notNull(),
    microsoft: boolean('microsoft').default(false).notNull(),
    xbox: boolean('xbox').default(false).notNull(),
    steamDemo: boolean('steam_demo').default(false).notNull(),
    epicDemo: boolean('epic_demo').default(false).notNull(),
    nintendoDemo: boolean('nintendo_demo').default(false).notNull(),
    hidden: boolean('hidden').default(false).notNull(),
    steamWishlist: boolean('steam_wishlist').default(false).notNull(),
    epicWishlist: boolean('epic_wishlist').default(false).notNull(),
    nintendoWishlist: boolean('nintendo_wishlist').default(false).notNull(),
    xboxWishlist: boolean('xbox_wishlist').default(false).notNull(),
    humbleBundleWishlist: boolean('humble_bundle_wishlist')
      .default(false)
      .notNull(),
  },
  (table) => [
    index('game_name_idx').on(table.name),
    index('game_steam_idx')
      .on(table.id)
      .where(sql`${table.steam} = true`),
    index('game_amazon_idx')
      .on(table.id)
      .where(sql`${table.amazon} = true`),
    index('game_gog_idx')
      .on(table.id)
      .where(sql`${table.gog} = true`),
    index('game_epic_idx')
      .on(table.id)
      .where(sql`${table.epic} = true`),
    index('game_xbox_idx')
      .on(table.id)
      .where(sql`${table.xbox} = true`),
    index('game_nintendo_idx')
      .on(table.id)
      .where(sql`${table.nintendo} = true`),
    index('game_steam_wishlist_idx')
      .on(table.id)
      .where(sql`${table.steamWishlist} = true`),
    index('game_epic_wishlist_idx')
      .on(table.id)
      .where(sql`${table.epicWishlist} = true`),
    index('game_nintendo_wishlist_idx')
      .on(table.id)
      .where(sql`${table.nintendoWishlist} = true`),
    index('game_humble_bundle_wishlist_idx')
      .on(table.id)
      .where(sql`${table.humbleBundleWishlist} = true`),
    index('game_hidden_idx')
      .on(table.id)
      .where(sql`${table.hidden} = false`),
  ],
);

export const gameObject = {
  id: games.id,
  igdbId: games.igdbId,
  name: games.name,
  imageUrl: games.imageUrl,
  aiImageUrl: games.aiImageUrl,
  aiPrompt: games.aiPrompt,
  imageGen: games.imageGen,
  clue: games.clue,
  artworks: games.artworks,
  keywords: games.keywords,
  franchises: games.franchises,
  collections: games.collections,
  gameEngines: games.gameEngines,
  gameModes: games.gameModes,
  genres: games.genres,
  involvedCompanies: games.involvedCompanies,
  platforms: games.platforms,
  playerPerspectives: games.playerPerspectives,
  releaseDates: games.releaseDates,
  themes: games.themes,
  firstReleaseDate: games.firstReleaseDate,
  summary: games.summary,
  storyline: games.storyline,
  steam: games.steam,
  epic: games.epic,
  gog: games.gog,
  nintendo: games.nintendo,
  amazon: games.amazon,
  microsoft: games.microsoft,
  xbox: games.xbox,
  steamDemo: games.steamDemo,
  epicDemo: games.epicDemo,
  nintendoDemo: games.nintendoDemo,
  hidden: games.hidden,
  steamWishlist: games.steamWishlist,
  epicWishlist: games.epicWishlist,
  nintendoWishlist: games.nintendoWishlist,
  xboxWishlist: games.xboxWishlist,
  humbleBundleWishlist: games.humbleBundleWishlist,
  createdAt: games.createdAt,
};

export const gameModeGameObject = {
  id: games.id,
  igdbId: games.igdbId,
  name: games.name,
  imageUrl: games.imageUrl,
  aiImageUrl: games.aiImageUrl,
  aiPrompt: games.aiPrompt,
  imageGen: games.imageGen,
  clue: games.clue,
  artworks: games.artworks,
  keywords: games.keywords,
  franchises: games.franchises,
  collections: games.collections,
  gameEngines: games.gameEngines,
  gameModes: games.gameModes,
  genres: games.genres,
  involvedCompanies: games.involvedCompanies,
  platforms: games.platforms,
  playerPerspectives: games.playerPerspectives,
  releaseDates: games.releaseDates,
  themes: games.themes,
  firstReleaseDate: games.firstReleaseDate,
  summary: games.summary,
  storyline: games.storyline,
  createdAt: games.createdAt,
};

export const allGames = pgMaterializedView('all_games').as((qb) => {
  return qb.select(gameObject).from(games).orderBy(games.name);
});

export const GameSelectSchema = createSelectSchema(allGames);
export const GameInsertSchema = createInsertSchema(games);
const gameUpdateExcludedFields = {
  id: true,
  createdAt: true,
  updatedAt: true,
  igdbId: true,
} as const;

export const GameUpdateInputSchema = GameInsertSchema.omit(
  gameUpdateExcludedFields as any,
).partial();

export type GameInsert = InferInsertModel<typeof games>;

type GameDemoField = `${LibraryStorefront}Demo` & keyof GameInsert;

export const GAME_STOREFRONTS = LIBRARY_STOREFRONTS.map(({ id, label }) => {
  const demoField = `${id}Demo`;

  return {
    id,
    label,
    demoField: demoField in games ? (demoField as GameDemoField) : null,
  };
});

export type Game = typeof allGames.$inferSelect;

export type GameModeGame = Omit<
  Game,
  | 'steam'
  | 'epic'
  | 'gog'
  | 'nintendo'
  | 'amazon'
  | 'microsoft'
  | 'xbox'
  | 'steamDemo'
  | 'epicDemo'
  | 'nintendoDemo'
  | 'hidden'
  | 'steamWishlist'
  | 'epicWishlist'
  | 'nintendoWishlist'
  | 'xboxWishlist'
  | 'humbleBundleWishlist'
>;

export const queriedGames = pgMaterializedView('queried_games', {
  igdbId: integer('igdb_id'),
  name: varchar('name', { length: 255 }),
  gameInfo: json('game_info').$type<GameInsert>(),
}).as(
  sql`SELECT DISTINCT ON ((payload->>'igdbId')::integer)
    (payload->>'igdbId')::integer AS igdb_id,
    payload->>'gameName' AS name,
    payload->'gameInfo' AS game_info
  FROM domain_event
  WHERE event_type = 'game.queried'
    AND (payload->>'alreadyInDb')::boolean = false
    AND (payload->>'found')::boolean = true
    AND NOT EXISTS (
      SELECT 1 FROM game WHERE game.igdb_id = (payload->>'igdbId')::integer
    )
  ORDER BY (payload->>'igdbId')::integer, occurred_at DESC`,
);

export type QueriedGame = typeof queriedGames.$inferSelect;

export const gamesClueHistory = pgMaterializedView('games_clue_history', {
  id: integer('id'),
  gameId: integer('game_id'),
  igdbId: integer('igdb_id'),
  name: varchar('name', { length: 255 }),
  clue: text('clue'),
  prompt: text('prompt'),
  provider: varchar('provider', { length: 255 }),
  model: varchar('model', { length: 255 }),
  occurredAt: timestamp('occurred_at', { withTimezone: true, mode: 'date' }),
}).as(
  sql`SELECT
    de.id AS id,
    (de.payload->>'gameId')::integer AS game_id,
    (de.payload->>'igdbId')::integer AS igdb_id,
    g.name AS name,
    de.payload->>'clue' AS clue,
    de.payload->>'prompt' AS prompt,
    de.payload->>'provider' AS provider,
    de.payload->>'model' AS model,
    de.occurred_at AS occurred_at
  FROM domain_event de
  JOIN game g ON g.id = (de.payload->>'gameId')::integer
  WHERE de.event_type IN ('clue.generated', 'clue.restored')
    AND NOT EXISTS (
      SELECT 1
      FROM domain_event deleted_event
      WHERE deleted_event.event_type IN ('clue.history_deleted', 'clue.deleted')
        AND (deleted_event.payload->>'deletedHistoryId')::integer = de.id
    )
    AND NOT EXISTS (
      SELECT 1
      FROM domain_event restored_event
      WHERE restored_event.event_type = 'clue.restored'
        AND (restored_event.payload->>'restoredFromId')::integer = de.id
    )
  ORDER BY de.occurred_at DESC`,
);

export const GameClueHistorySchema = createSelectSchema(gamesClueHistory);
export type GameClueHistory = typeof gamesClueHistory.$inferSelect;

export interface GameApiResponse {
  success: boolean;
  data: Game | Game[];
  error?: string;
}

export interface ArtworkImage {
  url: string;
  image_id: string;
}

export interface GameState {
  targetGame: Game | null;
  selectedGameId: number | null;
  wrongGuesses: number[];
  attemptsLeft: number;
  isGameOver: boolean;
  isCorrect: boolean;
  currentPixelSize: number;
}

export type MatchType = 'exact' | 'partial' | 'none';

export interface CellMatch {
  type: MatchType;
  value: string | string[] | null;
}

export interface SpecificationGuess {
  gameId: number;
  gameName: string;
  imageUrl: string | null;
  aiImageUrl: string | null;
  matches: {
    platforms: CellMatch;
    genres: CellMatch;
    themes: CellMatch;
    releaseDate: CellMatch;
    gameModes: CellMatch;
    gameEngines: CellMatch;
    publisher: CellMatch;
    perspective: CellMatch;
  };
}

export type MatchKey = keyof SpecificationGuess['matches'];

export interface RevealedClue {
  field: keyof SpecificationGuess['matches'];
  value: string | string[];
  revealedAtGuessCount: number;
}

export type IgdbGame = {
  id: number;
  name: string;
  summary?: string;
  storyline?: string;
  url?: string;
  total_rating?: number;
  total_rating_count?: number;
  first_release_date?: number;
  cover?: { image_id?: string; url?: string };
  artworks?: Array<{ image_id?: string; url?: string }>;
  keywords?: Array<{ name?: string }>;
  franchises?: Array<{ name?: string }>;
  collections?: Array<{ name?: string }>;
  game_engines?: Array<{ name?: string }>;
  game_modes?: Array<{ name?: string }>;
  genres?: Array<{ name?: string }>;
  involved_companies?: Array<{
    company?: { name?: string };
    publisher?: boolean;
    developer?: boolean;
  }>;
  platforms?: Array<{ name?: string }>;
  player_perspectives?: Array<{ name?: string }>;
  release_dates?: Array<{
    human?: string;
    date?: number;
    platform?: { name?: string };
  }>;
  themes?: Array<{ id?: number; name?: string }>;
  category?: number;
  status?: number;
};

export type IgdbGameField = DotPaths<IgdbGame>;
