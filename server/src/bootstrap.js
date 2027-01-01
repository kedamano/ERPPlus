const { initDatabase } = require('./database/schema');
const { getDb } = require('./database/db');
const { seedDatabase } = require('./database/seed');
const { seedOperations } = require('./database/seed-operations');
const { migratePermissions, migrateDatabase } = require('./database/migrate');

function bootstrapDatabase() {
  initDatabase();
  migratePermissions();
  migrateDatabase();
  seedDatabase();
  seedOperations(getDb());
}

module.exports = { bootstrapDatabase };
