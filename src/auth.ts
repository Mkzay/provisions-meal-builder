import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { findUserByUsername } from "@/lib/db";
import { loginFailureLimiter } from "@/lib/rate-limit";
import { authConfig } from "./auth.config";

const MAX_USERNAME_LENGTH = 64;
const MAX_PASSWORD_LENGTH = 200;

// Compared against when the username does not exist, so a missing account takes
// as long to reject as a wrong password.
let placeholderHash: string | undefined;
function getPlaceholderHash(): string {
  placeholderHash ??= bcrypt.hashSync("not a real password", 10);
  return placeholderHash;
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      name: "Credentials",
      credentials: {
        username: { label: "Username", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.username || !credentials?.password) {
          return null;
        }

        const username = String(credentials.username).trim();
        const password = String(credentials.password);
        if (!username || username.length > MAX_USERNAME_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
          return null;
        }

        const throttleKey = username.toLowerCase();
        if (loginFailureLimiter.isBlocked(throttleKey)) {
          return null;
        }

        try {
          const user = await findUserByUsername(username);
          const isValid = await bcrypt.compare(password, user?.password_hash || getPlaceholderHash());

          if (!user || !user.password_hash || !isValid) {
            loginFailureLimiter.consume(throttleKey);
            return null;
          }

          loginFailureLimiter.reset(throttleKey);
          return {
            id: String(user.id),
            name: user.owner_name,
            username: user.username,
            ownerName: user.owner_name,
          };
        } catch {
          console.error("Auth error during authorize");
          return null;
        }
      },
    }),
  ],
});
