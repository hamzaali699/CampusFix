# Database design

Mongoose models represent users, complaints, categories, locations, notifications, and feedback. Production images are stored in private GridFS. Shared authentication counters and the complaint eligibility guard support serverless operation. Local development uses MongoDB Community Server, and database-writing automated tests use `campusfix_test` and isolated fixtures.

Users may have private `resetDigest`, `resetExpiresAt`, and `resetResendAt` fields. The `users.resetDigest_1` index is ascending and unique, with a partial filter that includes string digests. There is no TTL index on users. Expiry is enforced by the application so a recovery deadline cannot delete a user.

The production prerequisite is a verified required index manifest and coordination guard. The original release independently verified the recovery index before deploying the dependent backend.
