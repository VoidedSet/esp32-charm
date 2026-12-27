# Charm accounts and location

## Set up a shared server

1. Run [schema.sql](../supabase/schema.sql) in the Supabase SQL editor for the project used by all clients. Enable email/password sign-in. The migration keeps older generic `primary` rows and sightings outside the new ownership flow. Existing users should pair and link their physical devices.
2. For local web development put `SUPABASE_URL` and `SUPABASE_ANON_KEY` in the root .env and run `python serve.py`. For static hosting serve an HTTPS `env.json` next to index.html with public values like the example below. Use only an anon or publishable key. Anyone can read these values.
3. For Android set GitHub Actions repository variables `SUPABASE_URL` and `SUPABASE_ANON_KEY` or provide those environment variables to the local Gradle build. Without defaults, open **sign in → Server settings** in either client and enter the same project URL and public key. Only use a trusted server.
4. Build and flash the new firmware and install the updated app. Use HTTPS or localhost for the browser. Allow Bluetooth and location permissions and turn on phone location services.

```json
{"supabaseUrl":"https://PROJECT.supabase.co","supabaseAnonKey":"PUBLIC_KEY"}
```

## Pair and claim

Tap the name in the top corner. Enter the six digits shown on the physical display. Sign up, confirm email if required, sign in, then tap **Link Charm**. Pairing also works offline. Linking requires both a signed-in account and a paired connection. The first account to submit the device proof owns the cloud record. Other accounts can still pair locally with physical access.

The first boot generates a persistent random 16-byte secret in NVS. The public ID is the first six bytes of SHA-256 of this secret. Firmware upgrades from older MAC-based builds change the ID once. The app reads the secret after pairing for linking and sends it to the claim RPC over HTTPS. The database derives the ID and reserves it for the caller. A pairing reset preserves ownership. Erasing NVS generates a new identity. There is no self-service transfer. Deleting an account leaves the ID reserved.

This proves access to the secret, not legal ownership. App pairing does not encrypt BLE traffic. Pair and claim privately before sharing the device. Avoid logging INFO payloads or claim request bodies. The stable ID can be observed by nearby scanners.

## Find a Charm

- **map** centers on the paired phone's position, or the latest available report when disconnected. It refreshes once a minute while following in the foreground. Pan and tap the area label to recenter. **account → Last sighting** selects a linked Charm. Check the source and time. An unpaired phone position is labeled separately.
- Linked users send connected fixes to the project. The companion uses OpenStreetMap tiles and third-party road and area services. Live roads can be sent to the connected display. Demo roads are for previews only.
- A volunteer signs in, opens **find**, opts into sending location and taps **Scan Nearby Charms**. A phone that sees a compatible advertising beacon submits its own location over its internet connection, including Wi-Fi or mobile data. Scanning stops when hidden or manually stopped. Use Android if the browser lacks Web Bluetooth scanning.
- The owner can read reports for that ID. Helpers cannot read other owners' reports. The server skips unknown IDs and limits reports to one per reporter and device every 30 seconds. Reports are estimates and can be wrong or fabricated. They are not live GPS from the ESP32. Nearby phones without a participating client do not contribute.

## Check the deployment

Run [test_ownership.sql](../supabase/test_ownership.sql) in a disposable test project after the migration. The tests run in a transaction and roll back.

On phone A, claim a Charm, verify settings sync, then disconnect so the Charm advertises. On phone B, sign in as a different user, allow location, enable sharing and scan near the Charm. On A, open **account → Last sighting** and check the report time and location. Verify that B cannot see A's cloud history. Stop scanning and verify the timestamp stops advancing. Test denied permissions and Bluetooth off, then reconnect A and check that its saved token works.

## Optional interaction learning

Enable **Learn from my interactions** in the account panel to collect event categories and numeric controls. It is off by default for each account. Events omit track names, repeated interactions are throttled and insights refresh after a short delay. Learning no longer changes the energy setting automatically. Reports carry phone accuracy estimates. See the schema retention and cleanup function for storage limits.

Sightings and places expire from view after 30 days, and interactions after 90 days. Schedule the schema cleanup function daily in Supabase Cron for physical deletion. Location reports coarser than 1,000 metres are withheld. The account owns cloud history. Optional local pairing remains available with physical access.

The map now uses key-free OpenStreetMap tiles with visible attribution and browser HTTP caching. Tile failures show a status and retry after 30 seconds. Requests cover the visible viewport only. CARTO keys are no longer used for map tiles.
