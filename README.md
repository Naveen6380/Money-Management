# Monthwise

Monthwise is a monthly income and expense tracker. The Expo app targets Android and also runs in the browser for demos.

## Browser demo

```powershell
npm ci
npm run web
```

Open the local URL printed by Expo. Select **Sample data**, then add an expense under **Transportation**. Check that both the Transportation total and the monthly budget remaining update. Open the saved expense to edit it. **My ledger** returns to the device's saved records. Sample edits reset when sample mode is opened again.

## Android

With Android SDK and Java configured, run these commands to generate the Android project and assemble a local APK.

```powershell
npx expo prebuild --platform android --no-install
cd android
.\gradlew.bat assembleRelease
```

The standard Expo-generated release build uses the debug signing key until you configure release signing. The local APK is generated under `android/app/build/outputs/apk/release/`. The EAS `preview` profile is configured for an installable APK with managed signing after connecting the app to an Expo account.

## First release scope

- INR, monthly income, overall spending budget, and optional limits for the included categories.
- Single-person ledger with device-local storage. Android and browser each have their own local data.
- Independent user accounts and staff permissions are a later phase to scope after the demo. Decide who may add, see, edit, and approve expenses before implementing shared storage and access control.
