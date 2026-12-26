import { performance } from 'node:perf_hooks';
import {
    app,
    closeAll,
    primary,
    scalarText,
    setApplyDelay,
    Task,
    waitForCatchUp,
    waitForReplay,
} from './db';

const DELAY_MS = 200;
const ITERATIONS = 30;

type Strategy = {
    label: string;
    writeThenRead: () => Promise<{ found: boolean; writeMs: number; readMs: number }>;
};

async function timed<T>(fn: () => Promise<T>): Promise<{ value: T; ms: number }> {
    const started = performance.now();
    const value = await fn();
    return {
        value,
        ms: performance.now() - started,
    };
}

const strategies: Strategy[] = [
    {
        label: 'a. nothing (read from the replica)',
        writeThenRead: async () => {
            const w = await timed(() => Task.create({ title: 'naive' }));
            const r = await timed(() => Task.findByPk(w.value.id));

            return {
                found: r.value !== null,
                writeMs: w.ms,
                readMs: r.ms,
            };
        },
    },
    {
        label: 'b. useMaster: true (from the primary)',
        writeThenRead: async () => {
            const w = await timed(() => Task.create({ title: 'use-master' }));
            const r = await timed(() => Task.findByPk(w.value.id, { useMaster: true }));

            return {
                found: r.value !== null,
                writeMs: w.ms,
                readMs: r.ms,
            };
        },
    },
    {
        label: 'c. LSN token - wait the replica',
        writeThenRead: async () => {
            const w = await timed(async () => {
                const task = await Task.create({ title: 'lsn-wait' });
                const lsn = await scalarText(primary, 'SELECT pg_current_wal_lsn()::text AS v');
                return { task, lsn };
            });
            const r = await timed(async () => {
                await waitForReplay(w.value.lsn);
                return Task.findByPk(w.value.task.id);
            });

            return {
                found: r.value !== null,
                writeMs: w.ms,
                readMs: r.ms,
            };
        },
    },
    {
        label: 'd. synchronous_commit = remote_apply',
        writeThenRead: async () => {
            const w = await timed(() =>
                app.transaction(async (transaction) => {
                    await app.query('SET LOCAL synchronous_commit = remote_apply', { transaction });
                    return Task.create({ title: 'remote-apply' }, { transaction });
                }),
            );

            const r = await timed(() => Task.findByPk(w.value.id));

            return {
                found: r.value !== null,
                writeMs: w.ms,
                readMs: r.ms,
            };
        },
    },
];

function median(values: number[]) {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

async function main() {
    await app.sync({ force: true });
    await setApplyDelay(DELAY_MS);

    console.log(
        `\n replica ${DELAY_MS} ms behind; ${ITERATIONS} times "write -> read immediately" for each strategy`,
    );

    console.log(`${'strategy'.padEnd(42)}   found write median     read median`);

    for (const strategy of strategies) {
        await waitForCatchUp();
        let found = 0;
        const writes: number[] = [];
        const reads: number[] = [];

        for (let i = 0; i < ITERATIONS; i++) {
            const result = await strategy.writeThenRead();
            if (result.found) {
                found++;
            }
            writes.push(result.writeMs);
            reads.push(result.readMs);
        }

        console.log(
            `${strategy.label.padEnd(42)} ${String(found).padStart(4)}/${ITERATIONS} ${median(writes).toFixed(1).padStart(8)} ms ${median(reads).toFixed(1).padStart(8)} ms`,
        );
    }

    await setApplyDelay(0);
    console.log('');
    await closeAll();
}

main().catch(async (error) => {
    console.error('ryw failed:', error instanceof Error ? error.message : String(error));
    await setApplyDelay(0).catch(() => undefined);
    await closeAll();
    process.exit(1);
});
