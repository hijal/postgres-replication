#!/bin/sh
set -e
if [ ! -s "$PGDATA/PG_VERSION" ]; then
    until pg_isready -h primary -p 5432 -U taskflow; do sleep 1; done
    PGPASSWORD=replicator pg_basebackup -h primary -p 5432 -U replicator -D "$PGDATA" -R -X stream -P
    chmod 0700 "$PGDATA"
fi
exec docker-entrypoint.sh postgres