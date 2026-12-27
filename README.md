# PostgreSQL Replication

A PostgreSQL 17 primary and streaming replica in Docker, with three TypeScript scripts that show what replication lag does to an application.

| Script             | What it shows                                                       |
| ------------------ | ------------------------------------------------------------------- |
| `npm run lag`      | A row you just wrote is missing when you read it from the replica   |
| `npm run ryw`      | Three ways to read your own writes, and what each one costs         |
| `npm run failover` | Which writes are lost when the primary dies and the replica takes over |

## Setup

Requires Node.js 22+, Docker Compose v2, and free ports 5438 (primary) and 5439 (replica).

```bash
npm install
docker compose up -d --wait
```

Check that the replica is following the primary:

```bash
docker compose exec replica psql -U taskflow -tAc "SELECT pg_is_in_recovery()"
# t
```

## Results

Measured with both databases on one machine. Your timings will vary.

### Lag

Each row is written to the primary, then read from the replica straight away.

| Situation             | Not found | Visible after (p50) |
| --------------------- | --------- | ------------------- |
| Normal                | 199/200   | 2.1 ms              |
| Replica 200 ms behind | 50/50     | 200.7 ms            |

### Read your own writes

The replica is kept 200 ms behind.

| Strategy                                | Found | Write    | Read     |
| --------------------------------------- | ----- | -------- | -------- |
| Read from the replica                   | 0/30  | 2.1 ms   | 0.6 ms   |
| Read from the primary (`useMaster`)     | 30/30 | 2.1 ms   | 0.6 ms   |
| Wait for the replica to reach the write's WAL position (LSN) | 30/30 | 1.9 ms | 200.9 ms |
| `synchronous_commit = remote_apply`     | 30/30 | 202.1 ms | 0.8 ms   |

### Failover

The replica is disconnected, more events are written, then the primary is killed and the replica is promoted.

| Events written                      | On the new primary |
| ----------------------------------- | ------------------ |
| Before the disconnect               | 10/10              |
| After it, async                     | 0/20               |
| After it, `remote_apply`, cancelled | 0/1                |
| After the failover                  | 1/1                |

The 20 async writes were all reported as successful before they were lost.

## Reset

`npm run failover` leaves the cluster broken on purpose. This deletes all data and starts again:

```bash
docker compose down -v && docker compose up -d --wait
```

The credentials in this repo are for local use only.
