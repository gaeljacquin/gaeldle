import { index, jsonb, pgTable, timestamp, varchar } from 'drizzle-orm/pg-core';

export type StoredChatMessage = {
  id: string;
  role: string;
  parts: unknown[];
};

export const chats = pgTable(
  'chat',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    userId: varchar('user_id', { length: 255 }).notNull(),
    title: varchar('title', { length: 255 }).notNull(),
    messages: jsonb('messages')
      .$type<StoredChatMessage[]>()
      .notNull()
      .default([]),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .defaultNow()
      .notNull(),
  },
  (table) => [index('chat_user_updated_idx').on(table.userId, table.updatedAt)],
);

export type Chat = typeof chats.$inferSelect;
export type ChatInsert = typeof chats.$inferInsert;
