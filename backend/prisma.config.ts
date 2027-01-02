import "dotenv/config";
import {
  defineConfig as orm,
  postgres18,
  postgresDriver,
} from "@prisma/orm-postgres/config";
import citext from "@prisma/orm-postgres-contrib/citext/control";
import { definePrismaConfig } from "prisma/config";

export default definePrismaConfig({
  orm: orm({
    contract: {
      path: "src/prisma/contract.prisma",
      requiredCapabilities: [...postgres18, ...postgresDriver],
    },
    output: "src/prisma",
    extensions: [citext],
    db: { connection: process.env["DATABASE_URL"]! },
  }),
});
