# Interface design

CampusFix uses a navy and neutral foundation, clear status colors, responsive public navigation, and role-specific dashboard layouts. Forms, tables, cards, loading states, empty states, and access-denied pages share reusable components. Public images are decorative assets distinct from authorized complaint photos.

Forgot Password displays a generic confirmation, prevents duplicate submission while pending, and handles unavailable and rate-limited responses. Reset Password removes the token fragment from the visible URL after capturing it in memory. It explains password rules and offers manual return to Login after success. Valid student QR context can survive ordinary navigation into Forgot Password and back. The emailed reset link itself carries no QR location context.

The public candidate uses an original campus illustration and favicon at the existing asset paths. See [artwork provenance](../THIRD_PARTY_NOTICES.md).
