import postgres from "postgres";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const NUMERIC_INTEGER_TYPE: postgres.PostgresType<bigint> = {
  from: [1700],
  to: 1700,
  parse(value: string) {
    try {
      return BigInt(value);
    } catch {
      throw new Error(`Failed to parse numeric integer type: "${value}"`);
    }
  },
  serialize(value: unknown) {
    if (typeof value === "string") {
      return value;
    }
    if (typeof value !== "bigint") {
      throw new Error(`Unexpected numeric integer type: "${value}"`);
    }
    return value.toString();
  },
};

// The CA of the DigitalOcean project that hosts ekubo-db-nyc1, from
// `doctl databases get-ca`. It is public. PGSSLROOTCERT overrides it, as in
// libpq, for another cluster or to prove that a wrong CA is rejected.
export const DEFAULT_CA_PATH = fileURLToPath(
  new URL("../../certs/ekubo-db-nyc1-ca.crt", import.meta.url),
);

export interface VerifiedSsl {
  ca: string;
  rejectUnauthorized: true;
}

// The equivalent of sslmode=verify-full: the server must present a
// certificate chained to the CA and naming the host we connect to. There is
// no plaintext fallback: a server that declines TLS fails the connection.
export function verifiedSsl(
  env: Record<string, string | undefined> = process.env,
): VerifiedSsl {
  return {
    ca: readFileSync(env.PGSSLROOTCERT || DEFAULT_CA_PATH, "utf8"),
    rejectUnauthorized: true,
  };
}

// Opens Postgres from the PG* environment variables with a verified TLS
// connection. `ssl` cannot be passed in, and it takes precedence over
// PGSSLMODE and any sslmode in a connection string.
export function connectPostgres<
  T extends Record<string, postgres.PostgresType> = {},
>(
  options: Omit<postgres.Options<T>, "ssl"> = {},
): ReturnType<typeof postgres<T>> {
  return postgres<T>({ ...options, ssl: verifiedSsl() });
}
