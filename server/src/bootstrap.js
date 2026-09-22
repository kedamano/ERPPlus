const { initDatabase } = require('./database/schema');
const { seedDatabase } = require('./database/seed');
const { migratePermissions, migrateDatabase } = require('./database/migrate');

function bootstrapDatabase() {
  initDatabase();
  migratePermissions();
  migrateDatabase();
  seedDatabase();
}

module.exports = { bootstrapDatabase };
