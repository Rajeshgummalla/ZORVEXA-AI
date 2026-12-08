// MongoDB initialization script executed on first container boot.
const dbName = process.env.MONGO_INITDB_DATABASE || 'devcrew_ai';
const database = db.getSiblingDB(dbName);

database.createCollection('system_metadata');
database.system_metadata.updateOne(
  { key: 'schema_version' },
  {
    $setOnInsert: {
      key: 'schema_version',
      value: '0.1.0-phase1',
      createdAt: new Date(),
    },
  },
  { upsert: true }
);
