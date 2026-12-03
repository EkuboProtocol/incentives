import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type AddressInfo, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TLSSocket } from "node:tls";
import { DEFAULT_CA_PATH, connectPostgres, verifiedSsl } from "./postgres.js";

let dir: string;

function openssl(args: string[], input = "") {
  execFileSync("openssl", args, {
    cwd: dir,
    input,
    stdio: ["pipe", "ignore", "ignore"],
  });
}

// A throwaway CA and a server certificate it signs for "localhost".
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "pg-tls-"));
  openssl(
    "req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=test-ca -keyout ca.key -out ca.crt".split(
      " ",
    ),
  );
  openssl(
    "req -newkey rsa:2048 -nodes -subj /CN=localhost -keyout server.key -out server.csr".split(
      " ",
    ),
  );
  openssl(
    "x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 1 -out server.crt -extfile /dev/stdin".split(
      " ",
    ),
    "subjectAltName=DNS:localhost\n",
  );
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

function errorResponse(message: string): Buffer {
  const fields = Buffer.from(`SFATAL\0C28000\0M${message}\0\0`);
  const header = Buffer.alloc(5);
  header.write("E");
  header.writeInt32BE(fields.length + 4, 1);
  return Buffer.concat([header, fields]);
}

interface FakeServer {
  server: Server;
  port: number;
  handshakes: number;
}

// Answers the SSLRequest like Postgres: "S" then a TLS handshake, or "N".
async function fakePostgres(acceptTls: boolean): Promise<FakeServer> {
  const fake = { handshakes: 0 } as FakeServer;
  fake.server = createServer((socket) => {
    socket.once("data", () => {
      if (!acceptTls) {
        socket.write("N");
        socket.once("data", () => socket.destroy());
        return;
      }
      socket.write("S");
      const tls = new TLSSocket(socket, {
        isServer: true,
        key: readFileSync(join(dir, "server.key")),
        cert: readFileSync(join(dir, "server.crt")),
      });
      tls.on("secure", () => {
        fake.handshakes++;
        // Refuse the login so the client fails fast after a good handshake.
        tls.once("data", () => tls.end(errorResponse("handshake ok")));
      });
      tls.on("error", () => tls.destroy());
    });
    socket.on("error", () => socket.destroy());
  });
  await new Promise<void>((r) => fake.server.listen(0, "127.0.0.1", r));
  fake.port = (fake.server.address() as AddressInfo).port;
  return fake;
}

async function connectTo(
  fake: FakeServer,
  host: string,
  caPath: string | undefined,
): Promise<Error | null> {
  const previous = process.env.PGSSLROOTCERT;
  if (caPath === undefined) delete process.env.PGSSLROOTCERT;
  else process.env.PGSSLROOTCERT = caPath;
  const sql = connectPostgres({
    host,
    port: fake.port,
    user: "test",
    password: "test",
    max: 1,
    connect_timeout: 5,
  });
  if (previous === undefined) delete process.env.PGSSLROOTCERT;
  else process.env.PGSSLROOTCERT = previous;
  try {
    await sql`SELECT 1`;
    return null;
  } catch (error) {
    return error as Error;
  } finally {
    await sql.end({ timeout: 0 });
    fake.server.close();
  }
}

describe(verifiedSsl, () => {
  it("verifies against the bundled DigitalOcean CA by default", () => {
    const ssl = verifiedSsl({});
    expect(ssl.rejectUnauthorized).toBe(true);
    expect(ssl.ca).toBe(readFileSync(DEFAULT_CA_PATH, "utf8"));
    expect(ssl.ca).toContain("BEGIN CERTIFICATE");
  });

  it("uses PGSSLROOTCERT when set", () => {
    const ssl = verifiedSsl({ PGSSLROOTCERT: join(dir, "ca.crt") });
    expect(ssl.ca).toBe(readFileSync(join(dir, "ca.crt"), "utf8"));
  });
});

describe(connectPostgres, () => {
  it("ignores PGSSLMODE", () => {
    const previous = process.env.PGSSLMODE;
    process.env.PGSSLMODE = "disable";
    const sql = connectPostgres();
    if (previous === undefined) delete process.env.PGSSLMODE;
    else process.env.PGSSLMODE = previous;
    expect(sql.options.ssl).toEqual(verifiedSsl());
  });

  it("completes the handshake with a certificate from the trusted CA", async () => {
    const fake = await fakePostgres(true);
    const error = await connectTo(fake, "localhost", join(dir, "ca.crt"));
    expect(fake.handshakes).toBe(1);
    expect(error?.message).toContain("handshake ok");
  });

  it("rejects a certificate from another CA", async () => {
    const fake = await fakePostgres(true);
    const error = await connectTo(fake, "localhost", undefined);
    expect(fake.handshakes).toBe(0);
    expect(error?.message).toMatch(/certificate/i);
  });

  it("rejects a certificate for another host name", async () => {
    const fake = await fakePostgres(true);
    const error = await connectTo(fake, "127.0.0.1", join(dir, "ca.crt"));
    expect(fake.handshakes).toBe(0);
    expect(error?.message).toMatch(/IP|altnames|hostname/i);
  });

  it("does not fall back to plaintext when the server declines TLS", async () => {
    const fake = await fakePostgres(false);
    const error = await connectTo(fake, "localhost", join(dir, "ca.crt"));
    expect(error).toBeInstanceOf(Error);
  });
});
