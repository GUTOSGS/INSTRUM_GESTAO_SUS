import { closeDatabasePool } from "../server/db";
import { seed } from "../server/seed";

try {
  await seed();
  const hangMs = Number(process.env.SEED_TEST_HANG_MS ?? 0);
  if (hangMs > 0) {
    console.log(`Seed test worker hanging for ${hangMs}ms`);
    await new Promise((resolve) => setTimeout(resolve, hangMs));
  }
} finally {
  await closeDatabasePool();
}
