import postgres from "@prisma/orm-postgres/runtime";
import { contractFromJson } from "@prisma/orm-postgres/static";
import citext from "@prisma/orm-postgres-contrib/citext/runtime";
import type { Contract } from "./contract";
import contractJson from "./contract.json";

const contract = contractFromJson<Contract>(contractJson);

export const createClient = (url: string) => postgres({ contract: contract, url, extensions: [citext] });