import "dotenv/config";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { sql } from "drizzle-orm";
import { hashPassword, validateNewPassword } from "../src/lib/auth/password";
import { createDb } from "../src/lib/db";
import { credentials, roleEnum, type Role } from "../src/lib/db/schema";

/**
 * Ustawia (lub zmienia) hasło roli i unieważnia wszystkie jej sesje.
 *   pnpm set-password viewer
 *   pnpm set-password editor
 *   pnpm set-password admin
 * Hasło wpisujesz w terminalu (nie jest wyświetlane). W automatyzacji: zmienna NEW_PASSWORD.
 */
async function readHidden(prompt: string): Promise<string> {
  if (process.env.NEW_PASSWORD) return process.env.NEW_PASSWORD;
  let muted = false;
  const mutedOut = new Writable({
    write(chunk, _enc, cb) {
      if (!muted) process.stdout.write(chunk);
      cb();
    },
  });
  const rl = createInterface({ input: process.stdin, output: mutedOut, terminal: true });
  return new Promise((resolve) => {
    rl.question(prompt, (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
    muted = true;
  });
}

async function main() {
  const role = process.argv[2] as Role | undefined;
  if (!role || !roleEnum.enumValues.includes(role)) {
    console.error(`Podaj rolę: ${roleEnum.enumValues.join(" | ")}`);
    process.exit(2);
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Ustaw DATABASE_URL (np. w .env.local).");

  const p1 = await readHidden(`Nowe hasło dla roli „${role}”${role === "editor" ? "" : " (min. 8 znaków)"}: `);
  const problem = validateNewPassword(p1, role);
  if (problem) {
    console.error(problem);
    process.exit(1);
  }
  if (!process.env.NEW_PASSWORD) {
    const p2 = await readHidden("Powtórz hasło: ");
    if (p1 !== p2) {
      console.error("Hasła się różnią.");
      process.exit(1);
    }
  }

  const { db, sql: client } = createDb(url);
  const passwordHash = await hashPassword(p1);
  await db
    .insert(credentials)
    .values({ role, passwordHash })
    .onConflictDoUpdate({
      target: credentials.role,
      set: { passwordHash, sessionVersion: sql`${credentials.sessionVersion} + 1`, updatedAt: new Date() },
    });
  await client.end();
  console.log(`Hasło roli „${role}” zapisane. Wszystkie dotychczasowe sesje tej roli zostały unieważnione.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
