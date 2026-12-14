// Runs ONCE, the first time the MongoDB container starts with an empty data volume.
// Creates the FTB application user with read/write access to the FTB database only.
const dbName = process.env.DB_NAME;
const user = process.env.MONGO_APP_USER;
const pwd = process.env.MONGO_APP_PASSWORD;

db.getSiblingDB(dbName).createUser({
  user: user,
  pwd: pwd,
  roles: [{ role: "readWrite", db: dbName }],
});
print(`FTB: created application user '${user}' on database '${dbName}'`);
