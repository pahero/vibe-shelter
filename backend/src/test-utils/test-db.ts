import { getGarageTestConnection, getUnitTestDatabaseUrl } from "./test-db-env";
import { Prisma, PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  CreateBucketCommand,
  DeleteBucketCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
  S3Client,
} from "@aws-sdk/client-s3";
import { RealPrisma8Service } from "@/database/prisma8.service";
import { TransactedPrisma8Service } from "./transactedPrisma8Service";

const PRISMA8_ROLLBACK_MESSAGE = "Prisma 8 test transaction rollback";

function getTestDatabase(): PrismaClient {
  const databaseUrl = getUnitTestDatabaseUrl();
  const prisma = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: databaseUrl,
    }),
    log: ["error", "warn"],
  });
  return prisma;
}

export function getS3Client() {
  const connection = getGarageTestConnection();
  return new S3Client({
    endpoint: connection.endpoint,
    region: connection.region,
    forcePathStyle: true,
    credentials: {
      accessKeyId: connection.accessKey,
      secretAccessKey: connection.secretAccessKey,
    },
  });
}

export async function createBucket(
  prefix: string,
  s3Client: S3Client,
): Promise<string> {
  const safePrefix = prefix
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-")
    .slice(0, 12);
  const bucketName = `${safePrefix}-${crypto.randomUUID().replaceAll("-", "")}`;
  await s3Client.send(new CreateBucketCommand({ Bucket: bucketName }));
  return bucketName;
}

export async function deleteBucket(
  bucketName: string,
  s3Client: S3Client,
): Promise<void> {
  for (const object of await s3Client
    .send(new ListObjectsV2Command({ Bucket: bucketName }))
    .then((res) => res.Contents ?? [])) {
    await s3Client.send(
      new DeleteObjectCommand({ Bucket: bucketName, Key: object.Key! }),
    );
  }
  await s3Client.send(new DeleteBucketCommand({ Bucket: bucketName }));
}

export async function runInTestTransaction(
  fn: (tx: Prisma.TransactionClient) => Promise<void>,
): Promise<void> {
  const testConnection = getTestDatabase();
  try {
    await testConnection.$transaction(async (tx) => {
      await fn(tx);
      throw new Error("Rollback successful");
    });
  } catch (err) {
    if (!(err instanceof Error && err.message === "Rollback successful")) {
      throw err;
    }
  } finally {
    await testConnection.$disconnect();
  }
}

export async function createTestTransaction(
  fn: (
    tx: TransactedPrisma8Service,
  ) => Promise<void>,
): Promise<void> {
  const realService = new RealPrisma8Service(getUnitTestDatabaseUrl());
  try {
    await realService.db.transaction(async (tx) => {
      await fn(new TransactedPrisma8Service(tx));
      throw new Error(PRISMA8_ROLLBACK_MESSAGE);
    });
  } catch (error) {
    if (!(error instanceof Error && error.message === PRISMA8_ROLLBACK_MESSAGE)) {
      throw error;
    }
  } finally {
    await realService.onModuleDestroy();
  }
}
