import { closeDatabasePool } from "../server/db";
import { seed } from "../server/seed";

try {
  await seed();
} finally {
  await closeDatabasePool();
}