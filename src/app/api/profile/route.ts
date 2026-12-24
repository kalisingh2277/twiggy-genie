import { profileInput, updateProfile } from "@/core/users";
import { readBody, userRoute } from "@/server/http";

export const GET = userRoute(async ({ user }) => ({ name: user.name, email: user.email, profile: user.profile }));

export const PUT = userRoute(async ({ request, db, user }) => ({
  profile: await updateProfile(db, user.id, await readBody(request, profileInput)),
}));
