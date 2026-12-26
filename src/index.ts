import { sequelize } from './db.js';

async function main() {
    await sequelize.authenticate();
    const [rows] = await sequelize.query('SELECT version() AS version');
    console.log('Connected:', rows[0]);
}

main()
    .catch((err: unknown) => {
        console.error(err);
        process.exitCode = 1;
    })
    .finally(() => sequelize.close());
