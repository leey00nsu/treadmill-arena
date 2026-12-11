import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const user = pgTable(
  "user",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    emailVerified: boolean("email_verified").default(false).notNull(),
    image: text("image"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
    role: text("role", { enum: ["user", "admin"] }).default("user").notNull(),
  },
  (table) => [check("user_role_check", sql`${table.role} in ('user', 'admin')`)],
);

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .$onUpdate(() => new Date())
      .notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [index("session_userId_idx").on(table.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at"),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("account_userId_idx").on(table.userId),
    uniqueIndex("account_provider_account_idx").on(table.providerId, table.accountId),
  ],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

export const props = pgTable(
  "props",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    normalizedName: text("normalized_name").notNull(),
    creatorId: text("creator_id").references(() => user.id),
    status: text("status", { enum: ["GENERATING", "READY", "FAILED"] }).notNull(),
    archetype: text("archetype", { enum: ["CYLINDER", "ROUND", "BOX", "IRREGULAR"] }),
    glbUrl: text("glb_url"),
    thumbnailUrl: text("thumbnail_url"),
    colliderData: jsonb("collider_data").$type<{ version: 1; points: number[] }>(),
    mass: doublePrecision("mass"),
    friction: doublePrecision("friction"),
    restitution: doublePrecision("restitution"),
    rollingScore: integer("rolling_score"),
    stabilityScore: integer("stability_score"),
    tags: text("tags").array().default(sql`'{}'`).notNull(),
    totalRaces: integer("total_races").default(0).notNull(),
    totalWins: integer("total_wins").default(0).notNull(),
    priorityQueue: boolean("priority_queue").default(false).notNull(),
  },
  (table) => [
    uniqueIndex("props_normalized_name_unique").on(table.normalizedName),
    check("props_name_check", sql`
      ${table.name} ~ '[^[:space:]]' and ${table.normalizedName} ~ '[^[:space:]]'
    `),
    check("props_status_check", sql`${table.status} in ('GENERATING', 'READY', 'FAILED')`),
    check("props_archetype_check", sql`${table.archetype} in ('CYLINDER', 'ROUND', 'BOX', 'IRREGULAR')`),
    check("props_mass_check", sql`${table.mass} > 0 and ${table.mass} < 'Infinity'::double precision`),
    check("props_friction_check", sql`${table.friction} >= 0 and ${table.friction} < 'Infinity'::double precision`),
    check("props_restitution_check", sql`${table.restitution} between 0 and 1`),
    check("props_rolling_score_check", sql`${table.rollingScore} between 0 and 100`),
    check("props_stability_score_check", sql`${table.stabilityScore} between 0 and 100`),
    check("props_record_check", sql`${table.totalWins} >= 0 and ${table.totalRaces} >= ${table.totalWins}`),
    check("props_collider_data_check", sql`
      case
        when ${table.colliderData} is null then true
        when jsonb_typeof(${table.colliderData}) = 'object'
          and ${table.colliderData}->'version' = '1'::jsonb
          and jsonb_typeof(${table.colliderData}->'points') = 'array'
        then jsonb_array_length(${table.colliderData}->'points') >= 12
          and jsonb_array_length(${table.colliderData}->'points') % 3 = 0
          and not jsonb_path_exists(${table.colliderData}->'points', 'strict $[*] ? (@.type() != "number")')
        else false
      end
    `),
    check("props_ready_check", sql`
      ${table.status} <> 'READY' or (
        coalesce(${table.glbUrl}, '') ~ '[^[:space:]]'
        and coalesce(${table.thumbnailUrl}, '') ~ '[^[:space:]]'
        and ${table.colliderData} is not null
        and ${table.archetype} is not null
        and ${table.mass} is not null and ${table.friction} is not null and ${table.restitution} is not null
        and ${table.rollingScore} is not null and ${table.stabilityScore} is not null
      )
    `),
  ],
);

export const userRelations = relations(user, ({ many }) => ({
  sessions: many(session),
  accounts: many(account),
}));

export const sessionRelations = relations(session, ({ one }) => ({
  user: one(user, {
    fields: [session.userId],
    references: [user.id],
  }),
}));

export const accountRelations = relations(account, ({ one }) => ({
  user: one(user, {
    fields: [account.userId],
    references: [user.id],
  }),
}));
