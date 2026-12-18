import type { Prisma } from "@database/prisma/client.js"
import { createKeyedQueue } from "@lib/keyedQueue.js"

export const withCinemaLock = createKeyedQueue()

export async function lockCinemaTransaction(tx: Prisma.TransactionClient, guildId: string) {
  // Serializa votos e encerramento também no banco, sem manter transações durante chamadas ao Discord.
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${guildId}))`
}
