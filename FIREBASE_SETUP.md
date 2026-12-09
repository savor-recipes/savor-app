# SAVOR Firebase setup

This repository uses Firebase Authentication for Google sign-in and Cloud Firestore for owner-managed recipe updates.

## Firebase project

- Project ID: `savor-70083`
- Authentication provider: Google
- Authorized GitHub Pages domain: `savor-recipes.github.io`
- Firestore database: `(default)`, region `eur3`

## Admin account

The admin account is authorized by the document:

- Collection: `admins`
- Document ID: the owner's Firebase Authentication UID
- Field: `role`
- Value: `admin`

Never expose passwords or service-account credentials in this repository. The Firebase web configuration in `savor-config.js` is public client configuration; Firestore Security Rules are the access-control boundary.

## Publish Firestore rules

Open Firebase Console → Firestore Database → Rules. Replace the rules with the complete contents of `firestore.rules`, then click **Publish**.

These rules allow public reads of published recipe documents, but only the verified admin to create, update, or delete them. The `admins` collection cannot be changed by a client. Each signed-in user can read and write only their own `userData/{uid}` document, which stores private favorites, planner entries, shopping lists, notes, pantry, test recipes, and language preference. All other collections remain denied by default.

## App behavior

- The profile button opens Google sign-in.
- The app checks the signed-in UID against `admins/{uid}`.
- Only an account with `role: "admin"` sees Author Mode.
- Recipe changes are saved in the Firestore `recipes` collection and merged over `recipes.json`.
- Deletion is a soft-delete marker, so the static JSON feed does not restore a removed recipe.
- If Firestore is temporarily unavailable, the original bundled/static recipe library remains available.

## Important

Do not add a Firebase service-account JSON file or private key to this repository. Do not rely on hiding the Author Mode button for security; Firestore rules enforce the permissions.
