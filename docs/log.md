# Build log

Problems we hit, how we fixed them, and who did what.
The final report's "Challenges", "Lessons learned" and contribution table come from here.

| Date | Who | What happened | Fix |
|---|---|---|---|
| Nov 19 | Rafael | Repo created; Arduino cores, libraries, nodemon and REST Client installed | |
| Nov 19 | Rafael | Seeed nRF52 core build failed: it calls `python`, which macOS doesn't have | Added `platform.local.txt` in `~/Library/Arduino15/packages/Seeeduino/hardware/nrf52/1.1.13/` pointing the UF2 step at `/usr/bin/python3` (redo this if the core is reinstalled) |
| Nov 19 | Rafael | NimBLE-Arduino 2.5.2 doesn't compile with the ESP32 core 4.0.0 (`ble_npl_event` error) | Pinned the ESP32 core to 3.3.13; don't accept the IDE's update to 4.0.0 |
| Nov 19 | Rafael | AWS CLI install failed (old Intel Homebrew was being removed at the same time) | Homebrew couldn't reach its download server, so installed AWS CLI v2 from AWS's signed installer into ~/aws-cli (linked in ~/.local/bin) |
| Nov 19 | Rafael, Evan | `evan-setup.sh` stopped at `CreateLoginProfile`: Evan's account is in a university AWS Organization whose service control policy denies console passwords for IAM users | The script now gives Rafael an access key instead; `aws/console.sh` opens the console from that key (GetFederationToken sign-in link) |
| Nov 19 | Rafael, Evan | Decided Rafael won't have access to Evan's AWS account at all | Evan runs `aws/evan-aws.sh` in CloudShell with a bundle from `aws/make-evan-bundle.sh` (code, database secrets, the gateway's certificate request). He sends back `for-rafael.json` (endpoint, website, certificate; no secrets), which `aws/apply-evan-output.sh` applies. The IAM user `rafael` is deleted, and the earlier `evan-setup.sh`, `setup.sh` and `console.sh` were removed |
| Nov 19 | Rafael, Evan | `evan-aws.sh` stopped at DynamoDB `CreateTable`: another of the organization's service control policies denies it in us-east-1 | The script now checks each service's access first and stops before creating anything if one is blocked, takes `REGION=…` to use another region, falls back to on-demand billing if provisioned tables are blocked, and no longer tags the table, function or API |
| Nov 19 | Evan, Rafael | Region check in Evan's account: us-east-1, us-west-1 and us-west-2 are blocked for DynamoDB, IoT and Lambda; only us-east-2 works | Evan ran `REGION=us-east-2 bash irrigation/evan-aws.sh`; it finished with every check passing. Made us-east-2 the default everywhere. Rafael applied `for-rafael.json` (certificate checked: issued by AWS, matches the gateway's private key). The live site at https://l2hp5u0wmg.execute-api.us-east-2.amazonaws.com logs in and shows PLANT-01's test reading from DynamoDB; the gateway compiles with the real certificates |
| Nov 20 | Peter | First station upload failed with a DFU `ClearCommError`; the board turned out to be a nice!nano v2 (SoftDevice S140 6.1.1), not a XIAO (7.3.0) | Identified it from the bootloader's INFO_UF2.TXT; build as Adafruit Feather nRF52840 Express |
| Nov 20 | Peter | No soil sensor on hand; used a DHT temperature sensor for the milestone | New `temp`/`hum`/`tempMax` JSON fields; dashboard change to show them; TA confirmed it counts |
| Nov 20 | Peter | Failed DHT reads were sent as temp 0.0 | nRF52 cores build with -ffast-math, so `isnan()` is always false; check NaN bits directly and reject all-zero reads |
| Nov 20 | Peter | Gateway not detected by the PC | Charge-only USB-C cable; use a data cable |
| Nov 20 | Peter | nice!nano dropped into bootloader mode (no serial output) while rewiring | Reset pin touched/double-tapped; re-uploading (or one reset) brings the app back |
| Nov 20 | Rafael, Evan | Website updates needed Evan to run a bundle every time | GitHub Actions auto-deploy (`.github/workflows/deploy.yml`): Evan ran `aws/evan-github-deploy.sh` in CloudShell, which made an OIDC role that can only upload code to `irrigation-app` from `main`; its ARN is the repo variable `AWS_DEPLOY_ROLE_ARN`. No AWS keys in GitHub |
