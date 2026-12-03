// Read-only: connects the way every job does and reports the TLS session the
// server sees. Exits non-zero if the server certificate does not verify.
import { connectPostgres } from "./util/postgres.js";

const sql = connectPostgres({ max: 1, connect_timeout: 15 });

try {
  const [session] = await sql<
    { ssl: boolean; version: string; cipher: string }[]
  >`
SELECT ssl, version, cipher FROM pg_stat_ssl WHERE pid = pg_backend_pid()
`;
  if (!session?.ssl) throw new Error("Connection is not encrypted");
  console.log(
    `Verified TLS connection to the database: ${session.version}, ${session.cipher}`,
  );
} finally {
  await sql.end();
}
