# PostgreSQL Replication

You save something, the page reloads, and it isn't there. A second later it shows up.

That's replication lag, and I built this to see it happen on my own machine. It runs a PostgreSQL primary and a replica in Docker, plus three small TypeScript scripts that poke at them.

## Running it

You'll need Node.js 22+ and Docker, with ports 5438 and 5439 free.

```bash
npm install
docker compose up -d --wait
```

Then run the scripts in this order. `failover` goes last because it breaks the cluster.

```bash
npm run lag
npm run ryw
npm run failover
```

## What I found

### lag

This writes a row to the primary and immediately looks for it on the replica. It was missing 199 times out of 200.

The replica was only about 2 ms behind, but the read got there faster.

### ryw

Short for "read your writes". This holds the replica 200 ms behind and tries three ways around the problem, next to doing nothing:

| Approach                              | Found it | Write  | Read   |
| ------------------------------------- | -------- | ------ | ------ |
| Do nothing                            | 0/30     | 2 ms   | 1 ms   |
| Read from the primary                 | 30/30    | 2 ms   | 1 ms   |
| Wait for the replica, then read       | 30/30    | 2 ms   | 201 ms |
| Make the write wait (`remote_apply`)  | 30/30    | 202 ms | 1 ms   |

All three work, but you pay somewhere: more load on the primary, slower reads, or slower writes.

### failover

This cuts the replica off, writes 20 more rows to the primary, kills the primary and promotes the replica.

All 20 writes had returned success. None of them were on the new primary.

## Starting over

After `failover`, this wipes both databases and gives you a fresh cluster:

```bash
docker compose down -v && docker compose up -d --wait
```

The passwords in here are only meant for local use, so don't reuse them anywhere real.
