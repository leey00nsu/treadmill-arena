import { relations, sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  check,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { AchievementActivity, AchievementProgress } from "../../entities/achievements/rules.server";
import type { Equipment } from "../../entities/collection/types";
import type { AnnouncerPlan } from "../announcer/planner";
import type { Phrase, ReactionKind } from "../cheers";
import type { TrackPreset, TrackSettings } from "../replay/track";
import type { RaceSimulationResult } from "../replay/result";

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
    guestState: text("guest_state", { enum: ["member", "active", "held", "expired"] }).default("member").notNull(),
    guestLastActiveAt: timestamp("guest_last_active_at", { withTimezone: true, precision: 3 }),
    guestReturnHash: text("guest_return_hash"),
    guestBrowserHash: text("guest_browser_hash"),
    guestRequestHash: text("guest_request_hash"),
    points: integer("points").default(0).notNull(),
    reservedPayout: integer("reserved_payout").default(0).notNull(),
    betWins: integer("bet_wins").default(0).notNull(),
    betLosses: integer("bet_losses").default(0).notNull(),
    currentStreak: integer("current_streak").default(0).notNull(),
    maxWinStreak: integer("max_win_streak").default(0).notNull(),
    lastDailyClaimAt: timestamp("last_daily_claim_at", { withTimezone: true }),
  },
  (table) => [
    check("guest_state_check", sql`
      ${table.guestState} in ('member', 'active', 'held', 'expired')
      and (${table.guestState} = 'member' or (${table.role} = 'user' and not ${table.emailVerified}))
      and (${table.guestState} = 'held') = (${table.guestReturnHash} is not null)
      and (${table.guestState} in ('active','held')) = (${table.guestLastActiveAt} is not null)
    `),
    uniqueIndex("guest_return_unique").on(table.guestReturnHash),
    uniqueIndex("guest_browser_unique").on(table.guestBrowserHash),
    uniqueIndex("guest_request_unique").on(table.guestRequestHash),
    index("guest_expiry_idx").on(table.guestLastActiveAt).where(sql`${table.guestLastActiveAt} is not null`),
    check("user_role_check", sql`${table.role} in ('user', 'admin')`),
    check("user_points_check", sql`${table.points} >= 0`),
    check("user_reserved_payout_check", sql`
      ${table.reservedPayout} between 0 and 2147483647::bigint - ${table.points}
    `),
    check("user_bet_record_check", sql`
      ${table.betLosses} >= 0 and ${table.maxWinStreak} between 0 and ${table.betWins}
      and ${table.currentStreak} between -${table.betLosses}::bigint and ${table.maxWinStreak}
    `),
  ],
);

export const playerProfile = pgTable(
  "player_profile",
  {
    userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
    nickname: text("nickname").notNull(),
    rankingsPublic: boolean("rankings_public").default(true).notNull(),
    bettingProfitPublic: boolean("betting_profit_public").default(false).notNull(),
    holdingsPublic: boolean("holdings_public").default(false).notNull(),
    changedAt: timestamp("changed_at", { withTimezone: true, precision: 3 }),
  },
  (table) => [
    uniqueIndex("player_profile_nickname_unique").on(
      sql`translate(${table.nickname}, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz')`,
    ),
  ],
);

// Retained after rename or account deletion, without a reference to the owner.
export const nicknameIssuance = pgTable(
  "nickname_issuance",
  {
    stem: text("stem").notNull(),
    number: bigint("number", { mode: "bigint" }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.stem, table.number] }),
    check("nickname_issuance_positive", sql`${table.number} > 0`),
  ],
);

export const collectionOwnership = pgTable(
  "collection_ownership",
  {
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull(),
    acquiredAt: timestamp("acquired_at", { withTimezone: true }).default(sql`clock_timestamp()`).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.itemId] })],
);

export const collectionEquipment = pgTable("collection_equipment", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  avatar: text("avatar").default("default").notNull(),
  title: text("title"),
});

export const pointLedger = pgTable(
  "point_ledger",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "restrict" }),
    type: text("type").notNull(),
    amount: integer("amount").notNull(),
    balanceAfter: integer("balance_after").notNull(),
    referenceId: text("reference_id").notNull(),
    description: text("description").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).default(sql`clock_timestamp()`).notNull(),
  },
  (table) => [
    check("point_ledger_amount_check", sql`${table.amount} <> 0`),
    check("point_ledger_balance_check", sql`${table.balanceAfter} >= 0`),
    uniqueIndex("point_ledger_transaction_unique").on(table.userId, table.type, table.referenceId),
    index("point_ledger_created_idx").on(table.createdAt, table.id),
    index("point_ledger_user_id_idx").on(table.userId, table.id),
  ],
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

// At most one live authorization or confirmation per initiating session.
export const guestFlow = pgTable("guest_flow", {
  sessionId: text("session_id").primaryKey().references(() => session.id, { onDelete: "cascade" }),
  stateHash: text("state_hash").notNull().unique(),
  phase: text("phase", { enum: ["start", "exchange", "confirm", "held"] }).notNull(),
  confirmationId: uuid("confirmation_id"),
  memberId: text("member_id").references(() => user.id, { onDelete: "cascade" }),
  subject: text("subject"),
  email: text("email"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, t => [index("guest_flow_expiry_idx").on(t.expiresAt)]);

export const guestIssue = pgTable("guest_issue", {
  browserHash: text("browser_hash").primaryKey(),
  issuedAt: timestamp("issued_at", { withTimezone: true }).notNull(),
  attempts: integer("attempts").notNull(),
}, t => [index("guest_issue_time_idx").on(t.issuedAt)]);

// Independent of account and browser identifiers. Only committed issues count.
export const guestIpIssue = pgTable("guest_ip_issue", {
  id: uuid("id").primaryKey().defaultRandom(),
  ipHash: text("ip_hash").notNull(),
  issuedAt: timestamp("issued_at", { withTimezone: true, precision: 3 }).notNull(),
}, t => [
  index("guest_ip_issue_window_idx").on(t.ipHash, t.issuedAt),
  index("guest_ip_issue_expiry_idx").on(t.issuedAt),
]);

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

export const racers = pgTable(
  "racers",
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
    uniqueIndex("racers_normalized_name_unique").on(table.normalizedName),
    check("racers_name_check", sql`
      ${table.name} ~ '[^[:space:]]' and ${table.normalizedName} ~ '[^[:space:]]'
    `),
    check("racers_status_check", sql`${table.status} in ('GENERATING', 'READY', 'FAILED')`),
    check("racers_archetype_check", sql`${table.archetype} in ('CYLINDER', 'ROUND', 'BOX', 'IRREGULAR')`),
    check("racers_mass_check", sql`${table.mass} > 0 and ${table.mass} < 'Infinity'::double precision`),
    check("racers_friction_check", sql`${table.friction} >= 0 and ${table.friction} < 'Infinity'::double precision`),
    check("racers_restitution_check", sql`${table.restitution} between 0 and 1`),
    check("racers_rolling_score_check", sql`${table.rollingScore} between 0 and 100`),
    check("racers_stability_score_check", sql`${table.stabilityScore} between 0 and 100`),
    check("racers_record_check", sql`${table.totalWins} >= 0 and ${table.totalRaces} >= ${table.totalWins}`),
    check("racers_collider_data_check", sql`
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
    check("racers_ready_check", sql`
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

const raceTime = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });

export const races = pgTable(
  "races",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    roundNumber: bigserial("round_number", { mode: "number" }).notNull().unique(),
    // The BEFORE INSERT trigger supplies both fields, including for older runners.
    roundDate: date("round_date").notNull().$defaultFn(() => sql`default`),
    dailyRoundNumber: integer("daily_round_number").notNull().$defaultFn(() => sql`default`),
    status: text("status", { enum: ["BETTING", "LOCKED", "RACING", "FINISHED", "CANCELLED"] }).notNull(),
    revision: integer("revision").default(1).notNull(),
    trackCondition: text("track_condition").$type<TrackPreset>().notNull(),
    trackConfig: jsonb("track_config").$type<TrackSettings>().notNull(),
    seed: bigint("seed", { mode: "number" }).notNull(),
    totalBetPool: integer("total_bet_pool").default(0).notNull(),
    createdAt: raceTime("created_at").notNull(),
    bettingEndsAt: raceTime("betting_ends_at").notNull(),
    bettingClosedAt: raceTime("betting_closed_at"),
    startedAt: raceTime("started_at"),
    privatePreparation: boolean("private_preparation").default(false).notNull(),
    fixedStart: boolean("fixed_start").default(false).notNull(),
    attempt: integer("attempt").default(0).notNull(),
    attemptExpiresAt: raceTime("attempt_expires_at"),
    publishedAt: raceTime("published_at"),
    raceStartsAt: raceTime("race_starts_at"),
    raceEndsAt: raceTime("race_ends_at"),
    replayUrl: text("replay_url"),
    fallsUrl: text("falls_url"),
    compacted: boolean("compacted").default(false).notNull(),
    archivedEndTick: integer("archived_end_tick"),
    strongCollisions: jsonb("strong_collisions").$type<Record<string, number>>(),
    announcerPlan: jsonb("announcer_plan").$type<AnnouncerPlan>(),
    preparedResult: jsonb("prepared_result").$type<Omit<RaceSimulationResult, "frames">>(),
    // Previous runners and rounds already in progress use the original tie-break.
    resultRule: text("result_rule", { enum: ["RANKED", "VOID_ALL_OUT"] }).default("RANKED").notNull(),
    resultReason: text("result_reason", { enum: ["ALL_OUT"] }),
    winnerRacerId: text("winner_racer_id").references(() => racers.id),
    finishedAt: raceTime("finished_at"),
    cancelledAt: raceTime("cancelled_at"),
    cancelReason: text("cancel_reason", { enum: ["PREPARATION_FAILED", "PREPARATION_TIMEOUT"] }),
  },
  (t) => [
    uniqueIndex("races_daily_round_unique").on(t.roundDate, t.dailyRoundNumber),
    check("races_daily_round_positive", sql`${t.dailyRoundNumber} > 0`),
    uniqueIndex("races_detail_state_unique").on(t.id, t.compacted),
    index("races_retention_idx").on(t.roundNumber).where(sql`not ${t.compacted}`),
    index("races_replay_dir_idx").on(sql`split_part(${t.replayUrl}, '/', -2)`),
    index("races_falls_dir_idx").on(sql`split_part(${t.fallsUrl}, '/', -2)`),
    check("races_detail_check", sql`
      case when ${t.compacted} then
        ${t.status} in ('FINISHED', 'CANCELLED') and ${t.preparedResult} is null
        and ${t.strongCollisions} is null and ${t.announcerPlan} is null
        and (${t.status} = 'FINISHED') = (${t.archivedEndTick} is not null)
        and (${t.archivedEndTick} is null or ${t.archivedEndTick} between 1 and
          case when ${t.trackConfig}->>'version' = '3' then 10800 else 5400 end)
      else ${t.archivedEndTick} is null end
    `),
    index("races_all_out_idx").on(t.id, t.finishedAt).where(sql`${t.resultReason} = 'ALL_OUT'`),
    uniqueIndex("races_one_active").on(sql`(1)`).where(sql`${t.status} in ('BETTING', 'LOCKED', 'RACING')`),
    check("races_round_check", sql`
      ${t.status} in ('BETTING', 'LOCKED', 'RACING', 'FINISHED', 'CANCELLED')
      and ${t.trackCondition} in ('STANDARD', 'STEEP_INCLINE', 'HIGH_SPEED', 'BRAWL', 'SLIPPERY')
      and ${t.seed} between 0 and 4294967295 and ${t.totalBetPool} >= 0
      and ${t.bettingEndsAt} = ${t.createdAt} + interval '60 seconds'
    `),
    check("races_attempt_check", sql`
      (${t.attempt} = 0 and ${t.attemptExpiresAt} is null and ${t.status} in ('BETTING', 'CANCELLED'))
      or (${t.attempt} in (1, 2) and ${t.status} <> 'BETTING' and ${t.attemptExpiresAt} is not null
        and ${t.attemptExpiresAt} = ${t.bettingEndsAt} +
          case when ${t.privatePreparation} then interval '2 seconds'
            when ${t.attempt} = 1 then interval '4 seconds' else interval '14 seconds' end)
    `),
    check("races_fixed_start_check", sql`not ${t.fixedStart} or ${t.privatePreparation}`),
    check("races_publication_check", sql`
      case when ${t.publishedAt} is null then
        ${t.status} in ('BETTING', 'LOCKED', 'CANCELLED') and ${t.raceStartsAt} is null
        and ${t.raceEndsAt} is null and ${t.replayUrl} is null and ${t.fallsUrl} is null and ${t.preparedResult} is null
      else
        ${t.status} in ('LOCKED', 'RACING', 'FINISHED') and ${t.publishedAt} between ${t.bettingEndsAt} and ${t.attemptExpiresAt}
        and ${t.raceStartsAt} is not null and ${t.raceEndsAt} is not null
        and case when ${t.fixedStart} then ${t.raceStartsAt} = ${t.bettingEndsAt} + interval '4 seconds'
          else ${t.raceStartsAt} = ${t.publishedAt} + interval '3500 milliseconds'
            or ${t.raceStartsAt} = greatest(${t.bettingEndsAt} + interval '3 seconds', ${t.publishedAt} + interval '1 second')
        end
        and ${t.raceEndsAt} > ${t.raceStartsAt} and ${t.raceEndsAt} <= ${t.raceStartsAt} +
          case when ${t.trackConfig}->>'version' = '3' then interval '120 seconds' else interval '70 seconds' end
        and ${t.replayUrl} is not null and ${t.fallsUrl} is not null and (${t.compacted} or ${t.preparedResult} is not null)
      end
    `),
    check("races_outcome_check", sql`
      (${t.status} = 'FINISHED') = (${t.finishedAt} is not null)
      and ${t.resultRule} in ('RANKED', 'VOID_ALL_OUT')
      and (${t.status} = 'FINISHED' and ${t.resultReason} is null) = (${t.winnerRacerId} is not null)
      and (${t.resultReason} is null or (
        ${t.resultReason} = 'ALL_OUT' and ${t.status} = 'FINISHED' and ${t.resultRule} = 'VOID_ALL_OUT'
      ))
      and case when not ${t.compacted} and ${t.status} = 'FINISHED' and ${t.resultRule} = 'VOID_ALL_OUT' then
        coalesce(jsonb_array_length(${t.preparedResult}->'racerIds') >= 2
          and (${t.resultReason} is not null) = (jsonb_array_length(${t.preparedResult}->'eliminations')
            = jsonb_array_length(${t.preparedResult}->'racerIds')), false)
      else true end
      and (${t.finishedAt} is null or ${t.finishedAt} = ${t.raceEndsAt})
      and (${t.status} = 'CANCELLED') = (${t.cancelledAt} is not null)
      and (${t.status} = 'CANCELLED') = (${t.cancelReason} is not null)
      and ${t.cancelReason} in ('PREPARATION_FAILED', 'PREPARATION_TIMEOUT')
    `),
  ],
);

// Never joined by public race reads. Only the current unpublished round needs a row.
export const racePreparations = pgTable("race_preparations", {
  raceId: uuid("race_id").primaryKey().references(() => races.id, { onDelete: "cascade" }),
  inputHash: text("input_hash").notNull(),
  attempt: integer("attempt").default(0).notNull(),
  token: uuid("token"),
  expiresAt: raceTime("expires_at"),
  payload: text("payload"),
  checksum: text("checksum"),
  completedAt: raceTime("completed_at"),
}, t => [
  check("race_preparations_attempt_check", sql`
    ${t.attempt} between 0 and 2 and (${t.token} is null or
      (${t.attempt} > 0 and ${t.expiresAt} is not null and ${t.completedAt} is null))
  `),
  check("race_preparations_payload_check", sql`
    (${t.completedAt} is null) = (${t.payload} is null)
    and (${t.completedAt} is null) = (${t.checksum} is null)
    and octet_length(${t.payload}) between 1 and 33554432
    and (${t.completedAt} is null or (${t.expiresAt} is not null and ${t.completedAt} <= ${t.expiresAt}))
  `),
]);

type RacerRow = typeof racers.$inferSelect;
export type EntrySnapshot = {
  [Key in "name" | "archetype" | "glbUrl" | "thumbnailUrl" | "tags" | "mass" | "friction" |
    "restitution" | "rollingScore" | "stabilityScore"]: NonNullable<RacerRow[Key]>;
};

export const raceEntries = pgTable(
  "race_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    raceId: uuid("race_id").notNull().references(() => races.id),
    racerId: text("racer_id").notNull().references(() => racers.id),
    laneIndex: integer("lane_index").notNull(),
    snapshot: jsonb("snapshot").$type<EntrySnapshot | Pick<EntrySnapshot, "name">>().notNull(),
    compacted: boolean("compacted").default(false).notNull(),
    colliderData: jsonb("collider_data").$type<NonNullable<RacerRow["colliderData"]>>(),
    seedPool: integer("seed_pool").default(0).notNull(),
    userBetPool: integer("user_bet_pool").default(0).notNull(),
    finalRank: integer("final_rank"),
    eliminatedAtTick: integer("eliminated_at_tick"),
    eliminatedAtMs: integer("eliminated_at_ms"),
  },
  (t) => [
    // The migration makes this FK deferrable only for the atomic retention transaction.
    foreignKey({
      name: "race_entries_detail_fk",
      columns: [t.raceId, t.compacted],
      foreignColumns: [races.id, races.compacted],
    }),
    check("race_entries_detail_check", sql`
      ${t.compacted} = (${t.colliderData} is null)
      and (not ${t.compacted} or coalesce(
        jsonb_typeof(${t.snapshot}->'name') = 'string' and length(${t.snapshot}->>'name') > 0
        and ${t.snapshot} - 'name' = '{}'::jsonb, false))
    `),
    uniqueIndex("race_entries_race_id_unique").on(t.raceId, t.id),
    uniqueIndex("race_entries_racer_unique").on(t.raceId, t.racerId),
    uniqueIndex("race_entries_lane_unique").on(t.raceId, t.laneIndex),
    uniqueIndex("race_entries_rank_unique").on(t.raceId, t.finalRank),
    index("race_entries_racer_idx").on(t.racerId),
    check("race_entries_lane_check", sql`${t.laneIndex} between 0 and 9 and ${t.seedPool} >= 0 and ${t.userBetPool} >= 0`),
    check("race_entries_result_check", sql`
      (${t.finalRank} is null or ${t.finalRank} between 1 and 10) and (${t.eliminatedAtTick} is null) = (${t.eliminatedAtMs} is null)
      and (${t.eliminatedAtTick} is null or (
        ${t.eliminatedAtTick} between 1 and 10800 and ${t.eliminatedAtMs} between 1 and 120000
      ))
    `),
  ],
);

export const bets = pgTable(
  "bets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull().references(() => user.id),
    raceId: uuid("race_id").notNull(),
    entryId: uuid("entry_id").notNull(),
    amount: integer("amount").notNull(),
    status: text("status", { enum: ["PENDING", "WON", "DRAW", "LOST", "REFUNDED"] }).default("PENDING").notNull(),
    payout: integer("payout"),
    firstEquipment: jsonb("first_equipment").$type<Equipment>(),
    settledAt: raceTime("settled_at"),
  },
  (t) => [
    foreignKey({
      name: "bets_race_entry_fk",
      columns: [t.raceId, t.entryId],
      foreignColumns: [raceEntries.raceId, raceEntries.id],
    }),
    uniqueIndex("bets_user_race_unique").on(t.userId, t.raceId),
    index("bets_rankings_idx").on(t.settledAt, t.userId).where(sql`${t.status} in ('WON', 'LOST')`),
    index("bets_race_idx").on(t.raceId),
    index("bets_pending_idx").on(t.userId, t.raceId).where(sql`${t.status} = 'PENDING'`),
    check("bets_amount_check", sql`${t.amount} between 1 and 2147483647 / 3`),
    check("bets_settlement_check", sql`
      case when ${t.status} = 'PENDING' then ${t.payout} is null and ${t.settledAt} is null
      else ${t.payout} is not null and ${t.settledAt} is not null and (
        (${t.status} = 'WON' and ${t.payout} > ${t.amount} and ${t.payout} <= ${t.amount}::bigint * 3)
        or (${t.status} in ('DRAW', 'REFUNDED') and ${t.payout} = ${t.amount})
        or (${t.status} = 'LOST' and ${t.payout} = 0)
      ) end
    `),
  ],
);

export const betReceipts = pgTable(
  "bet_receipts",
  {
    userId: text("user_id").notNull(),
    requestId: uuid("request_id").notNull(),
    raceId: uuid("race_id").notNull(),
    racerId: text("racer_id").notNull(),
    allIn: boolean("all_in").notNull(),
    // A successful ALL-IN always equals the balance displayed in the request.
    amount: integer("amount").notNull(),
    acceptedAt: raceTime("accepted_at").default(sql`clock_timestamp()`).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.requestId] }),
    foreignKey({
      name: "bet_receipts_bet_fk",
      columns: [t.userId, t.raceId],
      foreignColumns: [bets.userId, bets.raceId],
    }),
    check("bet_receipts_amount_check", sql`
      ${t.amount} between 1 and 2147483647 / 3 and (${t.allIn} or ${t.amount} in (1, 5, 10))
    `),
  ],
);

const achievementUser = () => text("user_id").notNull().references(() => user.id, { onDelete: "cascade" });
const eventTime = (name: string) => raceTime(name).default(sql`clock_timestamp()`).notNull();

// Once processed, retain the source key and version but discard the private inputs.
export const achievementActivity = pgTable(
  "achievement_activity",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    userId: achievementUser(),
    kind: text("kind").$type<AchievementActivity["type"] | "admin">().notNull(),
    sourceId: text("source_id").notNull(),
    version: integer("version").notNull(),
    occurredAt: eventTime("occurred_at"),
    payload: jsonb("payload").$type<{ event: AchievementActivity; owned: string[] }>(),
    attempts: integer("attempts").notNull().default(0),
    retryAt: raceTime("retry_at"),
    processedAt: raceTime("processed_at"),
  },
  (t) => [
    uniqueIndex("achievement_activity_source_unique").on(t.userId, t.kind, t.sourceId),
    index("achievement_activity_view_idx").on(t.sourceId, t.userId).where(sql`${t.kind} = 'view'`),
    index("achievement_activity_pending_source_idx").on(t.sourceId).where(sql`${t.processedAt} is null`),
    index("achievement_activity_pending_idx").on(t.userId, t.id).where(sql`${t.processedAt} is null`),
    check("achievement_activity_state_check", sql`
      (${t.processedAt} is null) = (${t.payload} is not null)
      and ${t.attempts} >= 0 and length(${t.sourceId}) > 0
    `),
  ],
);

export const achievementProgress = pgTable("achievement_progress", {
  userId: achievementUser().primaryKey(),
  version: integer("version").notNull(),
  state: jsonb("state").$type<AchievementProgress>().notNull(),
});

export const achievementCompletion = pgTable(
  "achievement_completion",
  {
    userId: achievementUser(),
    achievementId: text("achievement_id").notNull(),
    activityId: bigint("activity_id", { mode: "bigint" }).notNull().references(() => achievementActivity.id),
    version: integer("version").notNull(),
    completedAt: raceTime("completed_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.achievementId] }),
    index("achievement_completion_rankings_idx").on(t.completedAt, t.userId),
    index("achievement_completion_achievement_idx").on(t.achievementId),
  ],
);

export const achievementNotification = pgTable(
  "achievement_notification",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull(),
    achievementId: text("achievement_id").notNull(),
    createdAt: eventTime("created_at"),
    claimToken: uuid("claim_token"),
    claimedAt: raceTime("claimed_at"),
    acknowledgedAt: raceTime("acknowledged_at"),
  },
  (t) => [
    foreignKey({
      name: "achievement_notification_completion_fk",
      columns: [t.userId, t.achievementId],
      foreignColumns: [achievementCompletion.userId, achievementCompletion.achievementId],
    }).onDelete("cascade"),
    uniqueIndex("achievement_notification_unique").on(t.userId, t.achievementId),
    index("achievement_notification_pending_idx").on(t.userId, t.createdAt).where(sql`${t.acknowledgedAt} is null`),
    check("achievement_notification_claim_check", sql`
      (${t.claimToken} is null) = (${t.claimedAt} is null)
      and (${t.acknowledgedAt} is null or ${t.claimedAt} is not null)
    `),
  ],
);

export const achievementFeatured = pgTable(
  "achievement_featured",
  {
    userId: text("user_id").notNull(),
    slot: integer("slot").notNull(),
    achievementId: text("achievement_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.slot] }),
    uniqueIndex("achievement_featured_unique").on(t.userId, t.achievementId),
    check("achievement_featured_slot_check", sql`${t.slot} between 1 and 3`),
    foreignKey({
      name: "achievement_featured_completion_fk",
      columns: [t.userId, t.achievementId],
      foreignColumns: [achievementCompletion.userId, achievementCompletion.achievementId],
    }).onDelete("cascade"),
  ],
);

export const achievementReaction = pgTable(
  "achievement_reaction",
  {
    userId: achievementUser(),
    requestId: uuid("request_id").notNull(),
    raceId: uuid("race_id").notNull(),
    racerId: text("racer_id").notNull(),
    kind: text("kind").$type<ReactionKind>().notNull(),
    golden: boolean("golden").default(false).notNull(),
    phrase: text("phrase").$type<Phrase>(),
    viewingMs: integer("viewing_ms").notNull(),
    acceptedAt: eventTime("accepted_at"),
    broadcastAt: raceTime("broadcast_at"),
    processedAt: raceTime("processed_at"),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.requestId] }),
    foreignKey({
      name: "achievement_reaction_entry_fk",
      columns: [t.raceId, t.racerId],
      foreignColumns: [raceEntries.raceId, raceEntries.racerId],
    }),
    uniqueIndex("achievement_reaction_golden_unique").on(t.userId, t.raceId).where(sql`${t.golden}`),
    check("achievement_reaction_golden_check", sql`
      (not ${t.golden} and ${t.phrase} is null) or
      (${t.golden} and ${t.kind} = 'cheer' and ${t.phrase} is not null
        and ${t.phrase} in ('WIN', 'HOLD_ON', 'PUSH', 'ALL_IN'))
    `),
    check("achievement_reaction_broadcast_check", sql`${t.golden} or ${t.broadcastAt} is null`),
    index("achievement_reaction_free_idx").on(t.acceptedAt, t.userId).where(sql`not ${t.golden}`),
    index("achievement_reaction_broadcast_idx").on(t.broadcastAt, t.userId).where(sql`${t.golden} and ${t.broadcastAt} is not null`),
    index("achievement_reaction_cooldown_idx").on(t.userId, t.acceptedAt),
    index("achievement_reaction_race_idx").on(t.raceId),
    index("achievement_reaction_pending_idx").on(t.raceId, t.userId).where(sql`${t.processedAt} is null`),
    check("achievement_reaction_check", sql`${t.kind} in ('cheer', 'boo') and ${t.viewingMs} between 0 and 120000`),
  ],
);

// All order transitions lock this single row before any wallet. Only workers
// renew their own heartbeats (Unix ms). An empty set means playback is paused.
export const marqueeState = pgTable("marquee_state", {
  id: integer("id").primaryKey().default(1),
  revision: bigint("revision", { mode: "number" }).notNull().default(0),
  observedAt: raceTime("observed_at"),
  checkpointAt: raceTime("checkpoint_at"),
  workers: jsonb("workers").$type<Record<string, number>>().notNull().default({}),
  // Old writers omit this field. The first new timeline transaction upgrades it.
  durationMs: integer("duration_ms").notNull().default(30_000),
  remainingMs: integer("remaining_ms"),
}, t => [
  check("marquee_singleton", sql`${t.id} = 1`),
  check("marquee_duration_check", sql`${t.durationMs} in (10000, 30000)`),
  check("marquee_remaining_check", sql`${t.remainingMs} between 1 and 30000`),
]);

export const marqueeOrder = pgTable("marquee_order", {
  id: uuid("id").primaryKey().defaultRandom(),
  sequence: bigserial("sequence", { mode: "bigint" }).notNull().unique(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "restrict" }),
  requestId: uuid("request_id").notNull(),
  nickname: text("nickname").notNull(),
  title: text("title"),
  message: text("message").notNull(),
  price: integer("price").notNull(),
  status: text("status", { enum: ["WAITING", "ACTIVE", "COMPLETED", "CANCELLED"] }).notNull(),
  acceptedAt: raceTime("accepted_at").notNull(),
  startedAt: raceTime("started_at"),
  completedAt: raceTime("completed_at"),
  cancelledAt: raceTime("cancelled_at"),
}, t => [
  uniqueIndex("marquee_request_unique").on(t.userId, t.requestId),
  uniqueIndex("marquee_one_active").on(t.status).where(sql`${t.status} = 'ACTIVE'`),
  index("marquee_queue_idx").on(t.sequence).where(sql`${t.status} = 'WAITING'`),
  index("marquee_owner_idx").on(t.userId, t.sequence),
  check("marquee_purchase_check", sql`${t.price} = 30 and length(trim(${t.message})) > 0`),
  check("marquee_status_check", sql`
    ${t.status} in ('WAITING','ACTIVE','COMPLETED','CANCELLED')
    and (${t.startedAt} is not null) = (${t.status} in ('ACTIVE','COMPLETED'))
    and (${t.completedAt} is not null) = (${t.status} = 'COMPLETED')
    and (${t.cancelledAt} is not null) = (${t.status} = 'CANCELLED')
    and ${t.startedAt} >= ${t.acceptedAt} and ${t.completedAt} >= ${t.startedAt}
    and ${t.cancelledAt} >= ${t.acceptedAt}
  `),
]);

const reviewKey = () => ({
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  fingerprint: text("fingerprint").notNull(),
  model: text("model").notNull(),
  policy: text("policy").notNull(),
});

// Retain the quota debit even after a failed call or expired lease. No raw input.
export const marqueeReviewCall = pgTable("marquee_review_call", {
  id: uuid("id").primaryKey().defaultRandom(),
  ...reviewKey(),
  requestId: uuid("request_id").notNull(),
  browserHash: text("browser_hash"),
  guest: boolean("guest").notNull().default(false),
  calledAt: raceTime("called_at").notNull().default(sql`clock_timestamp()`),
  outcome: text("outcome"),
}, t => [
  index("marquee_calls_by_browser").on(t.browserHash, t.calledAt),
  index("marquee_calls_by_account").on(t.userId, t.calledAt),
  uniqueIndex("marquee_call_request_unique").on(t.userId, t.requestId),
]);

// Joined submissions share a single provider call and do not consume quota again.
export const marqueeReviewJoin = pgTable("marquee_review_join", {
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  requestId: uuid("request_id").notNull(),
  callId: uuid("call_id").notNull().references(() => marqueeReviewCall.id, { onDelete: "cascade" }),
}, t => [primaryKey({ columns: [t.userId, t.requestId] })]);

export const marqueeReview = pgTable("marquee_review", {
  ...reviewKey(),
  callId: uuid("call_id").notNull().references(() => marqueeReviewCall.id),
  leaseUntil: raceTime("lease_until"),
  approvedUntil: raceTime("approved_until"),
}, t => [
  primaryKey({ columns: [t.userId, t.fingerprint, t.model, t.policy] }),
  check("marquee_review_phase", sql`(${t.leaseUntil} is null) <> (${t.approvedUntil} is null)`),
]);

// This watermark survives rotation, including periods without any logins.
export const operationCollection = pgTable("operation_collection", {
  id: boolean("id").primaryKey().default(true),
  startedAt: eventTime("started_at"),
}, t => [check("operation_collection_singleton", sql`${t.id}`)]);

export const operationEvent = pgTable("operation_event", {
  sourceId: uuid("source_id").primaryKey().defaultRandom(),
  kind: text("kind", { enum: [
    "LOGIN", "NICKNAME_CHANGED", "SERVER_STARTED", "PREPARATION_FAILED", "DB_RETRY", "DB_RECOVERED", "LOG_RECOVERED",
  ] }).notNull(),
  code: text("code", { enum: [
    "SUCCESS", "WEB", "RUNNER", "ATTEMPT_1", "ATTEMPT_2", "TIMEOUT_1", "TIMEOUT_2",
    "RACE", "SETTLEMENT", "ACHIEVEMENTS", "SPECTATORS", "MARQUEE", "RETENTION",
  ] }).notNull(),
  userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
  raceId: uuid("race_id").references(() => races.id),
  occurredAt: eventTime("occurred_at"),
  count: integer("count").notNull().default(1),
}, t => [
  index("operation_event_time_idx").on(t.occurredAt, t.sourceId),
  index("operation_event_user_idx").on(t.userId, t.occurredAt).where(sql`${t.userId} is not null`),
  index("operation_event_race_idx").on(t.raceId, t.occurredAt).where(sql`${t.raceId} is not null`),
  check("operation_event_fields", sql`
    (${t.userId} is not null) = (${t.kind} in ('LOGIN','NICKNAME_CHANGED'))
    and (${t.raceId} is not null) = (${t.kind} = 'PREPARATION_FAILED')
    and ${t.count} > 0 and (
      (${t.kind} in ('LOGIN','NICKNAME_CHANGED') and ${t.code} = 'SUCCESS')
      or (${t.kind} in ('SERVER_STARTED','LOG_RECOVERED') and ${t.code} in ('WEB','RUNNER'))
      or (${t.kind} = 'PREPARATION_FAILED' and ${t.code} in ('ATTEMPT_1','ATTEMPT_2','TIMEOUT_1','TIMEOUT_2'))
      or (${t.kind} in ('DB_RETRY','DB_RECOVERED')
        and ${t.code} in ('RACE','SETTLEMENT','ACHIEVEMENTS','SPECTATORS','MARQUEE','RETENTION'))
    )
  `),
]);

export const adminAction = pgTable("admin_action", {
  id: uuid("id").primaryKey().defaultRandom(),
  actorId: text("actor_id").notNull().references(() => user.id),
  requestId: uuid("request_id").notNull(),
  targetId: text("target_id").notNull().references(() => user.id),
  kind: text("kind", { enum: ["POINTS", "ACHIEVEMENT"] }).notNull(),
  reason: text("reason").notNull(),
  occurredAt: eventTime("occurred_at"),
  beforePoints: integer("before_points"),
  afterPoints: integer("after_points"),
  ledgerId: bigint("ledger_id", { mode: "bigint" }).unique().references(() => pointLedger.id),
  achievementId: text("achievement_id"),
  beforeEnabled: boolean("before_enabled"),
  afterEnabled: boolean("after_enabled"),
}, t => [
  uniqueIndex("admin_action_request_unique").on(t.actorId, t.requestId),
  index("admin_action_time_idx").on(t.occurredAt, t.id),
  index("admin_action_target_idx").on(t.targetId, t.occurredAt),
  check("admin_action_fields", sql`
    ${t.reason} ~ '[^[:space:]]' and (
      (${t.kind} = 'POINTS' and ${t.ledgerId} is not null
        and ${t.beforePoints} is not null and ${t.afterPoints} is not null
        and ${t.beforePoints} >= 0 and ${t.afterPoints} >= 0 and ${t.beforePoints} <> ${t.afterPoints}
        and ${t.achievementId} is null and ${t.beforeEnabled} is null and ${t.afterEnabled} is null)
      or (${t.kind} = 'ACHIEVEMENT' and ${t.ledgerId} is null
        and ${t.beforePoints} is null and ${t.afterPoints} is null and ${t.achievementId} is not null
        and ${t.beforeEnabled} is not null and ${t.afterEnabled} is not null and ${t.beforeEnabled} <> ${t.afterEnabled})
    )
  `),
]);

export const achievementFirstCompletion = pgTable("achievement_first_completion", {
  userId: achievementUser(),
  achievementId: text("achievement_id").notNull(),
  completedAt: raceTime("completed_at").notNull(),
  activityId: bigint("activity_id", { mode: "bigint" }).notNull().references(() => achievementActivity.id),
  version: integer("version").notNull(),
}, t => [primaryKey({ columns: [t.userId, t.achievementId] })]);

export const achievementTransition = pgTable("achievement_transition", {
  id: bigserial("id", { mode: "bigint" }).primaryKey(),
  userId: achievementUser(),
  achievementId: text("achievement_id").notNull(),
  enabled: boolean("enabled").notNull(),
  occurredAt: eventTime("occurred_at"),
  activityId: bigint("activity_id", { mode: "bigint" }).references(() => achievementActivity.id),
  actionId: uuid("action_id").unique().references(() => adminAction.id),
}, t => [
  uniqueIndex("achievement_transition_source_unique").on(t.userId, t.achievementId, t.activityId),
  index("achievement_transition_time_idx").on(t.occurredAt, t.id),
  index("achievement_transition_user_idx").on(t.userId, t.achievementId, t.id),
  check("achievement_transition_source", sql`
    (${t.enabled} and ${t.activityId} is not null)
    or (not ${t.enabled} and ${t.activityId} is null and ${t.actionId} is not null)
  `),
]);

// Keep each generation's original identity even after cancellation or rollback.
export const runtimeDeployment = pgTable("runtime_deployment", {
  requestId: text("request_id").primaryKey(),
  generation: integer("generation").unique().notNull(),
  previousVersion: text("previous_version"),
  targetVersion: text("target_version").notNull(),
  status: text("status", { enum: [
    "DRAINING", "SWITCHING", "ROLLING_BACK", "FAILED", "CANCELLED", "EXPIRED", "SUCCEEDED", "ROLLED_BACK",
  ] }).notNull(),
  requestedAt: raceTime("requested_at").notNull(),
  deadlineAt: raceTime("deadline_at"),
  switchingAt: raceTime("switching_at"),
  rollbackAt: raceTime("rollback_at"),
  rollbackReason: text("rollback_reason"),
  failedAt: raceTime("failed_at"),
  reason: text("reason"),
  completedAt: raceTime("completed_at"),
  publicStartedAt: raceTime("public_started_at"),
  publicConfirmedAt: raceTime("public_confirmed_at"),
  publicWarnedAt: raceTime("public_warned_at"),
}, t => [
  check("runtime_public_check", sql`
    (${t.publicStartedAt} is null and ${t.publicConfirmedAt} is null and ${t.publicWarnedAt} is null)
    or (${t.publicStartedAt} is not null and ${t.status} in ('SUCCEEDED','ROLLED_BACK')
      and (${t.publicConfirmedAt} is null or ${t.publicConfirmedAt} >= ${t.publicStartedAt})
      and (${t.publicWarnedAt} is null or ${t.publicWarnedAt} >= ${t.publicStartedAt} + interval '30 seconds'))
  `),
  check("runtime_identity_check", sql`
    ${t.generation} > 0 and length(${t.requestId}) between 1 and 128
    and length(${t.targetVersion}) between 1 and 128
    and ${t.targetVersion} is distinct from ${t.previousVersion}
    and (${t.previousVersion} is null) = (${t.deadlineAt} is null)
  `),
  check("runtime_status_check", sql`
    ${t.status} in ('DRAINING','SWITCHING','ROLLING_BACK','FAILED','CANCELLED','EXPIRED','SUCCEEDED','ROLLED_BACK')
    and (${t.completedAt} is not null) = (${t.status} in ('CANCELLED','EXPIRED','SUCCEEDED','ROLLED_BACK'))
    and (${t.switchingAt} is null) = (${t.status} in ('DRAINING','CANCELLED','EXPIRED'))
    and (${t.switchingAt} is not null or ${t.deadlineAt} is not null)
    and (${t.rollbackAt} is null or ${t.previousVersion} is not null)
    and (${t.rollbackAt} is null) = (${t.rollbackReason} is null)
    and (${t.status} not in ('ROLLING_BACK','ROLLED_BACK') or ${t.rollbackAt} is not null)
    and (${t.status} <> 'FAILED' or ${t.failedAt} is not null)
  `),
]);

// A null pointer is a closed installation. Only an explicit install can bind it.
export const runtimeState = pgTable("runtime_state", {
  id: integer("id").primaryKey().default(1),
  requestId: text("request_id").references(() => runtimeDeployment.requestId),
}, t => [check("runtime_singleton_check", sql`${t.id} = 1`)]);

// A replacement process claims its role. Subsequent writes must match its instance ID.
export const runtimeSignal = pgTable("runtime_signal", {
  role: text("role", { enum: ["web", "runner"] }).primaryKey(),
  instanceId: uuid("instance_id").notNull(),
  generation: integer("generation").notNull(),
  version: text("version").notNull(),
  startedAt: raceTime("started_at").notNull(),
  seenAt: raceTime("seen_at").notNull(),
  readyAt: raceTime("ready_at"),
  stoppedAt: raceTime("stopped_at"),
}, t => [
  check("runtime_signal_check", sql`
    ${t.role} in ('web','runner') and ${t.generation} >= 0 and length(${t.version}) between 1 and 128
    and ${t.startedAt} <= ${t.seenAt} and ${t.readyAt} between ${t.startedAt} and ${t.seenAt}
  `),
]);

export type RaceRetentionMetrics = {
  databaseBytes: number;
  raceBytes: number;
  eligible: number;
  protected: Record<"latest" | "active" | "recent" | "unsettled" | "activity" | "reaction" | "allOut" | "invalid", number>;
  achievementPending: number;
  achievementRecent: number;
  achievementEvidence: number;
  achievementEligible: number;
};

export type ReplayRetentionMetrics = {
  bytes: number;
  eligible: number;
  protected: Record<"reference" | "recent" | "unsafe", number>;
};

// One current snapshot per job. A failed attempt never replaces a previous measurement with zero.
export const retentionStatus = pgTable("retention_status", {
  job: text("job", { enum: ["races", "replays"] }).primaryKey(),
  attemptedAt: raceTime("attempted_at").notNull(),
  succeededAt: raceTime("succeeded_at"),
  failedAt: raceTime("failed_at"),
  processed: integer("processed").notNull(),
  failures: integer("failures").notNull(),
  measuredAt: raceTime("measured_at"),
  metrics: jsonb("metrics").$type<RaceRetentionMetrics | ReplayRetentionMetrics>(),
}, t => [
  check("retention_status_check", sql`
    ${t.job} in ('races', 'replays') and ${t.processed} >= 0 and ${t.failures} >= 0
    and (${t.measuredAt} is null) = (${t.metrics} is null)
  `),
]);
