import type { NextAuthConfig } from "next-auth";

// The signing secret comes from the environment only. There is deliberately no
// fallback: without AUTH_SECRET, Auth.js refuses to issue or accept sessions.
const AUTH_SECRET = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || undefined;

const SESSION_MAX_AGE_SECONDS = 14 * 24 * 60 * 60;

export const authConfig: NextAuthConfig = {
  pages: {
    signIn: "/login",
  },
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.username = user.username;
        token.ownerName = user.ownerName;
      }
      return token;
    },
    session({ session, token }) {
      if (session.user && token) {
        const ownerName = typeof token.ownerName === "string" ? token.ownerName : "";
        session.user.id = typeof token.id === "string" ? token.id : session.user.id;
        session.user.username = typeof token.username === "string" ? token.username : "";
        session.user.ownerName = ownerName;
        session.user.name = ownerName || session.user.name;
      }
      return session;
    },
  },
  session: {
    strategy: "jwt",
    maxAge: SESSION_MAX_AGE_SECONDS,
  },
  secret: AUTH_SECRET,
  providers: [],
};
