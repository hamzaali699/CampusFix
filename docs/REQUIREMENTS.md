# Scope and requirements

CampusFix supports student management, complaint management, complaint assignment, complaint tracking, campus locations and QR codes, search and filtering, and feedback and ratings.

Students access their own reports. Administrators manage accounts, catalogs, assignments, and review. Maintenance staff work only on their assignments. The API enforces these boundaries for both records and private photographs. QR reporting requires a valid location and student authorization.

All three roles support email-based recovery when enabled. The system uses generic request responses, client and delivery limits, a cooldown, expiring single-use reset tokens, password validation, and session invalidation. Recovery requires private mail configuration, an exact approved origin, and the required database indexes.

The original project was verified through automated tests, local all-role recovery, and owner-confirmed hosted student recovery. Hosted staff and administrator recovery were not independently verified. See [testing evidence](TESTING.md).
