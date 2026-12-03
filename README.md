# Incentive Query

This repository contains scripts for managing Ekubo Protocol incentive campaigns and airdrops.

## Scripts

### Deploy Airdrop Contract (`deployAirdropContract.ts`)

Automatically deploys airdrop contracts for all generated drops that haven't been deployed yet.

**Features:**

- Finds all undeployed generated drops
- Validates that each drop uses a single token
- Deploys airdrop contracts to Starknet
- Sends Telegram notifications with deployment details

**Environment Variables:**

- `ACCOUNT_ADDRESS` - Starknet account address for deployment (required)
- `PRIVATE_KEY` - Private key for the deployment account (required)
- `NODE_URL` - Starknet RPC node URL (required, comma-separated list supported, tried in order)
- `FALLBACK_NODE_URL` - Additional Starknet RPC URL(s) tried when `NODE_URL` is down (optional, comma-separated list supported; a keyless public endpoint is used as a last resort when unset)
- `TELEGRAM_BOT_TOKEN` - Telegram bot token for notifications (optional)
- `TELEGRAM_CHAT_ID` - Telegram chat ID to send notifications to (optional)
- Database connection variables: `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD`

**Telegram Message Format:**

When configured, the script sends a message for each deployed contract containing:

- Campaign name(s) associated with the drop
- Drop start and end times (min/max of reward periods)
- Deployed contract address (hex format)
- Total token amount in the drop (formatted with 12 significant figures, rounded up)
- Total token amount in the campaign reward periods (before filtering)
- Number of recipient addresses
- Reward statistics: average, median, and maximum rewards

**Usage:**

```bash
npm run deploy-airdrop-contract
```

**GitHub Actions:**

The workflow can be triggered manually via GitHub Actions. It will automatically deploy all pending drops and send Telegram notifications.

### Other Scripts

- `sync-defi-spring` - Syncs DeFi Spring campaign data
- `sync-btcfi` - Syncs BTC-Fi campaign data
- `generate-drop` - Generates merkle drops from computed rewards
- `fund-drops` - Funds deployed airdrop contracts
- `check-database-tls` - Read-only check that the database connection verifies (also the `Check database TLS` workflow)

## Database TLS

Every script connects through `connectPostgres` (`src/util/postgres.ts`), which verifies the server certificate against `certs/ekubo-db-nyc1-ca.crt` and the host name in `PGHOST`, like `sslmode=verify-full`. There is no plaintext fallback, and `PGSSLMODE` is ignored. The file is the public CA of the DigitalOcean project hosting `ekubo-db-nyc1` (`doctl databases get-ca <cluster id>`); set `PGSSLROOTCERT` to a file path to use another CA.

## Development

### Setup

```bash
bun install
```

### Testing

```bash
bun run test
```

### Formatting

```bash
bun run format
```

### Lint and types

```bash
bun run lint
bun run typecheck
```

## Database Schema

The scripts interact with a PostgreSQL database containing:

- `incentives.campaigns` - Campaign definitions
- `incentives.campaign_reward_periods` - Reward periods for campaigns
- `incentives.computed_rewards` - Computed rewards for positions
- `incentives.generated_drop` - Generated merkle drops
- `incentives.generated_drop_reward_periods` - Links drops to reward periods
- `incentives.generated_drop_proof` - Merkle proofs for drop claims
- `incentives.deployed_airdrop_contracts` - Deployed contract addresses
