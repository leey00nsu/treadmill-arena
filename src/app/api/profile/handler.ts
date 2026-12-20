import { CollectionError, readCollection } from "@/entities/collection/store";
import { nextChangeAt, nicknameError, publicProfile } from "@/entities/player-profile/policy";
import { readProfile, saveNickname, saveVisibility } from "@/entities/player-profile/store";
import { visibilityFields } from "@/shared/rankings";
import { database, invalid, json, jsonBody, pointContext, pointSession } from "../points";

export async function profileRequest(request: Request, api = { session: pointSession, database }) {
  try {
    const session = await api.session(request.headers);
    if (!session || session.session.expiresAt.getTime() <= Date.now()) return json(401, { code: "LOGIN_REQUIRED" });
    const access = pointContext(request, session);
    if (access instanceof Response) return access;
    const { owner, context, post, cursor } = access;
    if (cursor !== undefined || (post && !request.headers.has("x-wallet-scope"))) return invalid();

    let profile;
    let appearance;
    if (post) {
      if (session.guest) return json(403, { code: "MEMBER_REQUIRED" });
      const body = await jsonBody(request);
      if (!body || Object.keys(body).length !== 1) return invalid();
      const field = visibilityFields.find(key => Object.hasOwn(body, key));
      if (field && typeof body[field] === "boolean") {
        // Complete the response lookup before committing a visibility change.
        appearance = (await readCollection(api.database(), session)).equipped;
        const result = await saveVisibility(api.database(), owner, field, body[field], session.session);
        if (result.status === "expired") return json(401, { code: "LOGIN_REQUIRED" });
        profile = result.profile;
      } else {
        if (typeof body.nickname !== "string") return invalid();
        const code = nicknameError(body.nickname);
        if (code) return json(400, { code });
        const result = await saveNickname(api.database(), owner, body.nickname, session.session);
        if (result.status === "expired") return json(401, { code: "LOGIN_REQUIRED" });
        if (result.status === "taken") return json(409, { code: "NICKNAME_TAKEN" });
        if (result.status === "cooldown") {
          return json(409, { code: "NICKNAME_COOLDOWN", nextChangeAt: nextChangeAt(result.profile.changedAt) });
        }
        profile = result.profile;
      }
    } else {
      profile = await readProfile(api.database(), owner);
    }
    const equipped = appearance ?? (await readCollection(api.database(), session)).equipped;
    return json(200, {
      ...context,
      publicProfile: publicProfile(profile, equipped),
      rankingsPublic: !session.guest && profile.rankingsPublic,
      bettingProfitPublic: !session.guest && profile.bettingProfitPublic,
      holdingsPublic: !session.guest && profile.holdingsPublic,
      isDefault: profile.changedAt === null,
      nextChangeAt: nextChangeAt(profile.changedAt),
    });
  } catch (error) {
    if (error instanceof CollectionError && error.code === "LOGIN_REQUIRED") return json(401, { code: error.code });
    return json(503, { code: "PROFILE_UNAVAILABLE" });
  }
}
