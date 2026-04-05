var express = require('express');
var path = require('path');
var cookieParser = require('cookie-parser');
var logger = require('morgan');
var cors = require("cors");
var indexRouter = require('./routes/index');
var usersRouter = require('./routes/users');
var authRouter = require('./routes/auth');
var teachersRouter = require('./routes/teachers');
var tutorsRouter = require('./routes/tutors');
var messagesRouter = require('./routes/messages');
const { normalizeAndDeduplicateUsersByEmail, synchronizeTutorRolesWithTeachers, migrateTeacherCollectionIntoUsers } = require('./utils/userEmailMaintenance');

var app = express();
app.use(cors());
app.use(logger('dev'));
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
const mongoose = require("mongoose");
app.use('/', indexRouter);
app.use('/users', usersRouter);
app.use('/auth', authRouter);
app.use('/teachers', teachersRouter);
app.use('/tutors', tutorsRouter);
app.use('/messages', messagesRouter);

async function main() {
  await mongoose
    .connect(process.env.MONGO_URI, {
      dbName: "FYP",
    })
    .then(async (data) => {
      console.log("Database connected successfully", data.connection.name);
      const dedupe = await normalizeAndDeduplicateUsersByEmail();
      if (dedupe.removedCount > 0) {
        console.log(`Removed ${dedupe.removedCount} duplicate user account(s) by email.`);
      }

      const migration = await migrateTeacherCollectionIntoUsers();
      if (migration.migratedCount > 0 || migration.removedTeacherDocs > 0) {
        console.log(`Migrated ${migration.migratedCount} teacher profile(s) into users and removed ${migration.removedTeacherDocs} teacher document(s).`);
      }

      const sync = await synchronizeTutorRolesWithTeachers();
      if (sync.updatedUsersCount > 0) {
        console.log(`Synchronized ${sync.updatedUsersCount} user role(s) with active teacher profiles.`);
      }
    });

}
main().catch((err) => console.log(err));

// Catch-all JSON error handler — must be last
app.use(function (req, res) {
  res.status(404).json({ message: 'The requested resource was not found.' });
});

// eslint-disable-next-line no-unused-vars
app.use(function (err, req, res, next) {
  console.error(err);
  const status = err.status || err.statusCode || 500;
  res.status(status).json({ message: err.message || 'An unexpected server error occurred.' });
});

module.exports = app;
