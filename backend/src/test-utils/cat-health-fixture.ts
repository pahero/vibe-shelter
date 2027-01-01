import { Prisma } from "@prisma/client";

export async function createCatHealthFixture(tx: Prisma.TransactionClient) {
  const cat = await tx.cat.create({
    data: {
      name: crypto.randomUUID(),
      currentLocation: { create: { name: "Fixture location" } },
      isTest: true,
    },
  });
  const actor = await tx.user.create({
    data: {
      fullName: "Test staff",
      email: `${crypto.randomUUID()}@example.test`,
      isTest: true,
    },
  });
  return { cat, actor };
}
