# Kudu Systems on the App Store and Google Play

This guide takes the Kudu Systems apps from this repository to the Apple App Store and Google Play. It is written for someone with a Windows PC and no Mac: every build runs in GitHub's cloud.

Steps marked **(you)** need your accounts, money or decisions and can't be done for you. Everything else is already in the repository.

---

## 1. What was built, and the honest trade-offs

### How the app works

The apps in [`mobile/`](../mobile) are a native shell made with [Capacitor](https://capacitorjs.com) 8. They open the live Kudu website (your Vercel address) inside the app, so:

- **One system.** The phones, the website and the office all use the same code and the same data. Company code + email + password sign-in works exactly as on the web, for every company.
- **Updates are instant.** Anything deployed to Vercel reaches the apps straight away, with no new store release. You only rebuild the apps when something in `mobile/` changes (new native feature, new icon, new version of Capacitor).

The native side adds what a website can't do by itself:

| Feature | Where |
| --- | --- |
| **Push notifications**: a technician gets "New job JC-0123 · Customer, date" when a job is assigned to them; "New task" / "Task is now yours"; "New query" / "Query is now yours". Tapping one opens that record. | `src/lib/push.ts`, `src/components/NativeApp.tsx`, `/api/devices` |
| **Printing and PDF** of quotations, job cards, invoices and documents. The **Print** buttons open the phone's print sheet, which also saves a PDF (iPhone: share → Save to Files; Android: "Save as PDF"). A plain website in an app can't print at all. | `KuduNative` plugin in `mobile/ios/App/App/AppDelegate.swift` and `mobile/android/.../KuduNativePlugin.java` |
| **Camera** for job-card before/after photos and expense receipts, with the permission text Apple requires. | `Info.plist` |
| **Offline work**: the existing *My jobs (offline)* mode works inside the app on both platforms (iPhone needed the "app-bound domain" setting, which is in place). | `capacitor.config.ts`, `Info.plist` |
| **"No connection" screen** in Kudu colours with a Try again button, built into the app, for when the site can't be reached. | `mobile/www/index.html` |
| Kudu icon and splash screen, status bar in Kudu charcoal, safe areas for the notch and Android's edge-to-edge screens. | `mobile/assets`, `globals.css` |

Website changes made for the apps:

- **Privacy policy** at `/privacy` and **support page** at `/support` (both stores require these links). Read the privacy policy and change anything that isn't true for Kudu before you submit; it is a draft, not legal advice.
- **"Sign in with Google" is hidden inside the app.** Google blocks its sign-in page inside apps, and Apple would then also demand "Sign in with Apple". Email + password is unaffected.
- Signing out on a phone stops that phone's notifications.

### The risks, plainly

1. **Apple may still reject it under guideline 4.2 ("minimum functionality").** Apple rejects apps that are "just a website in a wrapper". The native features above (push, native printing/PDF, camera, offline work with sync) are exactly what Apple looks for, and the review notes in step I8 point the reviewer to them. That makes approval likely, but no one can guarantee it. If it is rejected, the usual fix is one more native feature (for example Face ID sign-in or a home-screen widget) and resubmitting; tell me the rejection text and I will build what they ask for.
2. **Apple may say it's a business-only app.** If the reviewer thinks only Kudu's own staff can use it, they can ask you to use *Custom App distribution* (private, through Apple Business Manager) instead of the public store. The review notes explain that Kudu Systems is a multi-company product any service business can sign up for, which is the answer to that.
3. **Google Play's 14-day test for personal accounts.** A *personal* Google Play developer account created after November 2023 must run a closed test with at least 12 testers for 14 days before it may publish. An *organisation* account doesn't have to. That is why step 0 recommends organisation accounts.
4. **A few web features don't work inside the app:** connecting Gmail / Outlook mailboxes, Google Calendar and Google Ads. Google and Microsoft block those sign-ins inside apps. Do them once from a computer browser; after that they work for everyone, including on the phones. The support page says so.
5. **iPhone only, not iPad-specific.** The iOS app is set to iPhone, so you only need iPhone screenshots. It still runs on iPads (in a phone-sized window). A proper iPad version can be switched on later.
6. **Not tested on a real phone yet.** The GitHub workflows prove both apps build. The first real test is TestFlight (iPhone) and the APK/internal test (Android) in the steps below.

---

## 2. What it costs

| Item | Cost |
| --- | --- |
| Apple Developer Program | USD 99 per year (about R1,800) |
| Google Play developer account | USD 25 once (about R450) |
| D-U-N-S number (for organisation accounts) | Free |
| GitHub Actions builds | Free within your plan's minutes. Mac builds use minutes 10 times faster: the free plan's 2,000 minutes = about 200 Mac minutes a month, roughly 10 iPhone builds. Android builds are cheap. |
| Firebase (Android push) | Free |

---

## 3. Step 0: decisions and set-up before you start **(you)**

1. **App name in the stores.** Default: *Kudu Systems*. Apple needs the name to be unique on the App Store.
2. **App ID (bundle ID / package name).** Default: `za.co.kudusystems.crm`. It **can never change** once the app is in a store. If you want another one, set it as the GitHub variable `KUDU_APP_ID` (step 0.6) *before* the first build and use it everywhere this guide says `za.co.kudusystems.crm`.
3. **Organisation or personal developer accounts.** Recommended: **organisation**, in the name of the registered company (e.g. *Kudu Systems (Pty) Ltd*). The stores then show the company as the seller instead of your own name, and Google skips the 14-day test. You need:
   - a **D-U-N-S number** for the company: request it free at <https://developer.apple.com/enroll/duns-lookup/>. It can take **up to 5 business days** (sometimes longer), so start this first.
   - a company website and a company email address.
4. **Merge this pull request** and wait for Vercel to deploy it. Then open `https://<your site>/privacy` and `/support` to check they show.
5. **In Vercel → Settings → Environment Variables** add `SUPPORT_EMAIL` = the address customers and reviewers should write to (e.g. `support@...`). It shows on the privacy and support pages. Redeploy.
6. **In GitHub → the repository → Settings → Secrets and variables → Actions → Variables tab → New repository variable:**
   - `KUDU_APP_URL` = your live address, e.g. `https://crm.kudusystems.co.za` or your `https://….vercel.app` address. No slash at the end. **If this changes later, the apps must be rebuilt.** Use the final domain if you have one.
   - `KUDU_APP_ID` only if you chose a different app ID in step 2.
7. **A demo login for the reviewers.** Both stores need one, and it must keep working while they review. Best: in `/platform`, create a company with code `demo`, sign in to it, add a few sample customers, a quotation, a job card (with photos) and an invoice, and create a user such as `review@<your domain>` with a strong password and a role that can see job cards and do the sign-off. Don't give reviewers a login to real customer data.

---

## 4. Android (Google Play)

### A1. Google Play developer account **(you)**
1. Go to <https://play.google.com/console/signup>, sign in with the Google account that will own the app, choose **Organisation** (see step 0.3), and pay USD 25.
2. Complete identity verification (ID and, for organisations, the D-U-N-S number). This can take a few days.

### A2. Firebase, for push notifications on Android **(you, 15 minutes)**
Android notifications go through Google's Firebase. Without it the app works, just without notifications.
1. <https://console.firebase.google.com> → **Add project** → name it *Kudu Systems* → Google Analytics **off** → Create.
2. Click the **Android** icon to add an app. Package name: `za.co.kudusystems.crm`. Nickname: Kudu. Skip the SHA-1. **Register app**.
3. **Download `google-services.json`.** Skip the remaining steps (they are already done in the code).
4. Open the file in Notepad, copy everything, and in GitHub → Settings → Secrets and variables → Actions → **Secrets** tab → **New repository secret**: name `GOOGLE_SERVICES_JSON`, paste, save.
5. For the server to send notifications: Firebase → ⚙ **Project settings → Service accounts → Generate new private key** → it downloads a JSON file. Open it and copy three values into **Vercel → Environment Variables**:
   - `FCM_PROJECT_ID` = `project_id`
   - `FCM_CLIENT_EMAIL` = `client_email`
   - `FCM_PRIVATE_KEY` = `private_key` (the whole thing from `-----BEGIN PRIVATE KEY-----` to `-----END PRIVATE KEY-----\n`; the `\n`s are fine as they are)
   Then redeploy. Delete the downloaded file afterwards; it is a password.

### A3. The upload key **(you, 10 minutes, once)**
Google Play signs the published app with Google's own key ("Play App Signing"). You sign each upload with your **upload key**. If you ever lose it, Google can reset it, but keep it safe anyway.

On Windows:
1. Install **Eclipse Temurin JDK 21** from <https://adoptium.net> (gives you the `keytool` program).
2. Open **PowerShell** and run (change the passwords to your own strong password; use the same one for both):
   ```powershell
   cd $HOME\Documents
   keytool -genkeypair -v -keystore kudu-upload.jks -alias kudu-upload -keyalg RSA -keysize 2048 -validity 10000 -storepass "YOUR-STRONG-PASSWORD" -keypass "YOUR-STRONG-PASSWORD" -dname "CN=Kudu Systems, O=Kudu Systems, C=ZA"
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\Documents\kudu-upload.jks")) | Set-Clipboard
   ```
   The last line copies the key file, as text, to the clipboard.
3. GitHub → Settings → Secrets and variables → Actions → **Secrets** → add:
   - `ANDROID_UPLOAD_KEYSTORE_BASE64` = paste (from the clipboard)
   - `ANDROID_UPLOAD_KEYSTORE_PASSWORD` = your password
   - `ANDROID_UPLOAD_KEY_ALIAS` = `kudu-upload`
4. Back up `kudu-upload.jks` and the password somewhere safe (password manager). Never email them or put them in the repository.

### A4. Build the Android app
1. GitHub → **Actions** → **Mobile app: Android** → **Run workflow** → version `1.0.0` → **Run workflow**.
2. After about 5–10 minutes it turns green. Open the run, scroll to **Artifacts**, download **kudu-android-…** and unzip it. Inside:
   - `app-release.aab` – this is what you upload to Google Play.
   - `app-release.apk` – you can install this on an Android phone to try it first (copy it to the phone, open it, allow "install unknown apps").
3. For every later upload, run the workflow again with a higher version (e.g. `1.0.1`). The build number goes up by itself.

### A5. Create the app in Play Console **(you)**
1. Play Console → **Create app**: name *Kudu Systems*, default language English (United Kingdom) or (South Africa), **App**, **Free**, accept the declarations.
2. Work through **Dashboard → Set up your app**. Answers that fit Kudu:
   - **Privacy policy:** `https://<your site>/privacy`
   - **App access:** *All or some functionality is restricted* → add the demo login: company code `demo`, the email and password, plus the note: "Enter the company code, email and password on the sign-in screen."
   - **Ads:** No.
   - **Content rating:** fill in the questionnaire; category *Utility, Productivity, Communication or Other*; answer No to the violence/sexual/gambling questions. Result: Everyone / PEGI 3.
   - **Target audience:** 18 and over.
   - **News app:** No. **Government app:** No. **Financial features:** none of the listed ones (invoicing for your own business is not a financial service).
   - **Health apps:** No.
   - **Data safety:** Data collected: **Personal info → Name, Email address, Phone number** (collected, used for *App functionality* and *Account management*, not shared); **Photos and videos → Photos** (App functionality); **App activity → Other user-generated content** (job notes, signatures); **Device or other IDs** (the push token, App functionality). Encrypted in transit: **Yes**. Users can request deletion: **Yes** (via the support email). No data is sold or used for advertising.
3. **Main store listing:** app name, short description (80 characters), full description, the app icon (512×512, use `mobile/assets/icon-only.png` resized), a feature graphic (1024×500), and at least 2 phone screenshots (see section 6).
   Suggested short description: *Customers, quotes, job cards with photos & sign-off, invoices – on the go.*
4. **Release:** first go to **Testing → Internal testing → Create new release**, upload `app-release.aab`, add yourself as a tester, and install it from the link on your phone. When it works, **Production → Create new release** (or promote the internal release) → upload the same `.aab` → **Send for review**.
   - Personal account? You must use **Closed testing** with at least 12 testers for 14 days first; only then does Production unlock.
5. Google's review usually takes a few hours to 7 days for a new app.

---

## 5. iPhone (App Store)

### I1. Apple Developer Program **(you)**
1. On your iPhone, install the **Apple Developer** app, sign in with the Apple ID that will own the app (turn on two-factor authentication), and tap **Enroll Now**. Choose **Organisation** and enter the D-U-N-S number (step 0.3). Pay USD 99.
2. Apple checks the company (they may phone you). This usually takes 1–3 days, sometimes 2 weeks.
3. When it's done, note your **Team ID**: <https://developer.apple.com/account> → **Membership details**. Add it in GitHub as the secret `APPLE_TEAM_ID`.

### I2. Register the app ID **(you)**
<https://developer.apple.com/account/resources/identifiers/list> → **+** → **App IDs** → **App** → Description *Kudu Systems*, **Explicit** Bundle ID `za.co.kudusystems.crm` → under Capabilities tick **Push Notifications** → **Continue → Register**.

### I3. Push notification key for the server **(you)**
1. <https://developer.apple.com/account/resources/authkeys/list> → **+** → name *Kudu Push*, tick **Apple Push Notifications service (APNs)** → Configure → **Production and Sandbox** → Save → **Continue → Register → Download**. You get `AuthKey_XXXXXXXXXX.p8`. **It can only be downloaded once.** Keep a copy safe.
2. In **Vercel → Environment Variables** add:
   - `APNS_KEY_ID` = the 10-character Key ID shown on that page
   - `APNS_TEAM_ID` = your Team ID
   - `APNS_BUNDLE_ID` = `za.co.kudusystems.crm`
   - `APNS_PRIVATE_KEY` = open the `.p8` in Notepad and paste all of it, including the BEGIN and END lines
   Redeploy.

### I4. App Store Connect API key, so GitHub can sign and upload **(you)**
1. <https://appstoreconnect.apple.com/access/integrations/api> → (first time: **Request Access**) → **Team Keys → +** → name *GitHub builds*, Access **Admin** → Generate. (Admin is needed so the build can create the signing certificate and profile for you.)
2. Note the **Issuer ID** (top of the page) and the **Key ID**, and **Download** the `.p8` (also only once).
3. GitHub → Settings → Secrets and variables → Actions → **Secrets**:
   - `ASC_ISSUER_ID` = Issuer ID
   - `ASC_KEY_ID` = Key ID
   - `ASC_KEY_P8` = the whole contents of that `.p8` file (open in Notepad)

### I5. Create the app record **(you)**
<https://appstoreconnect.apple.com/apps> → **+ → New App**: platform iOS, name *Kudu Systems*, primary language English (U.K.), bundle ID `za.co.kudusystems.crm`, SKU `kudu-systems-ios`, User access: Full Access → Create.

### I6. Build and upload the iPhone app
1. GitHub → **Actions → Mobile app: iOS → Run workflow** → version `1.0.0` → **Run workflow**.
2. It takes about 10–20 minutes on GitHub's Mac. When green, the build appears in App Store Connect → your app → **TestFlight** after another 15–30 minutes of processing by Apple. (You also get an email.)
3. Each new upload needs a new build number; the workflow uses the run number, so just run it again. Bump the version (1.0.1, 1.1.0…) for each release to the store.

### I7. Test on your iPhone with TestFlight **(you)**
App Store Connect → TestFlight → **Internal Testing → +** → add yourself → install the **TestFlight** app on your iPhone → accept the invite → install Kudu Systems. Check: sign-in, a job card with camera photos, the client sign-off, Print on a quotation (try "Save to Files"), and that a notification arrives when someone assigns you a job.

### I8. The App Store page and submission **(you)**
In App Store Connect → your app → **iOS App 1.0**:
- **Screenshots:** 6.9-inch iPhone (1320 × 2868 or 1290 × 2796), at least 1, up to 10. Apple scales them for smaller phones. See section 6.
- **Promotional text / Description / Keywords:** e.g. keywords `crm,job card,quotation,invoice,field service,pest control,technician,service warranty`.
- **Support URL:** `https://<your site>/support`. **Marketing URL:** optional.
- **Build:** choose the TestFlight build.
- **App Review Information → Sign-in required:** company code `demo` goes in the notes; user name = the demo email; password = the demo password. Contact: your name, phone and email.
- **Notes for the reviewer** (copy and adjust):
  > Kudu Systems is a CRM and field-service product used by multiple service businesses. Each business signs in with its company code. Please sign in with company code **demo** and the account above.
  >
  > Native features in this app: push notifications when a job, task or query is assigned to the user (tap opens the record); native printing and PDF export of quotations, job cards and invoices through the iOS print sheet (open a quotation → Print); camera capture for job-card photos (open a job card → Edit → Add photo); and offline work: technicians' open jobs are stored on the device so job cards can be completed and signed with no signal and sync automatically later (menu → My jobs (offline)).
- **App Privacy** (left menu): **Data collection → Yes**. Choose: *Contact Info → Name, Email Address, Phone Number*; *User Content → Photos or Videos, Other User Content*; *Identifiers → User ID*. For each: used for **App Functionality**, **linked to the user**, **not used for tracking**. Add the privacy policy URL.
- **Age rating:** answer None to everything → 4+.
- **Pricing and Availability:** Free; choose the countries (at least South Africa).
- **Encryption:** already answered in the app (it only uses standard HTTPS), so Apple won't ask.
- **Add for Review → Submit.** First reviews usually take 1–3 days.

---

## 6. Screenshots

Each store needs phone screenshots of the real app. The easiest way:
1. Install the app (TestFlight / the APK) and sign in to the **demo** company so no real customer data is shown.
2. Take screenshots of: the dashboard, a customer profile, a quotation, a job card with photos, the client sign-off screen, and an invoice.
   - iPhone: side button + volume up. A 6.9-inch iPhone (Pro Max / Plus models) gives the right size directly. With another iPhone, ask me and I'll resize them.
   - Android: power + volume down.
3. Optional: put them on a coloured background with a caption (e.g. "Job cards with photos and client sign-off"). Ask me and I'll make store-ready images from your screenshots.

---

## 7. Later updates

- **Normal changes** (new screens, fixes) go to Vercel as before and appear in the apps immediately. No store submission.
- **Rebuild and resubmit** only when `mobile/` changes, `KUDU_APP_URL` changes, or about once a year to stay on the current Capacitor/Android/iOS versions (both stores raise their minimum versions yearly). Run both workflows with a higher version number, then submit the new build in each store.

## 8. Settings reference

| Where | Name | What |
| --- | --- | --- |
| GitHub variable | `KUDU_APP_URL` | Live site address the apps open |
| GitHub variable | `KUDU_APP_ID` | Optional; app ID if not `za.co.kudusystems.crm` |
| GitHub secret | `GOOGLE_SERVICES_JSON` | Firebase Android config (push) |
| GitHub secret | `ANDROID_UPLOAD_KEYSTORE_BASE64`, `ANDROID_UPLOAD_KEYSTORE_PASSWORD`, `ANDROID_UPLOAD_KEY_ALIAS`, `ANDROID_UPLOAD_KEY_PASSWORD` (optional) | Android upload key |
| GitHub secret | `APPLE_TEAM_ID`, `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8` | Apple signing and upload |
| Vercel | `SUPPORT_EMAIL` | Shown on /privacy and /support |
| Vercel | `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY` | Sending Android notifications |
| Vercel | `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_BUNDLE_ID`, `APNS_PRIVATE_KEY`, `APNS_SANDBOX` (only `true` for builds run from Xcode) | Sending iPhone notifications |

## 9. Working on the apps on a computer (developers)

```bash
cd mobile
npm install
KUDU_APP_URL=https://your-site npm run sync   # copy settings into ios/ and android/
npm run open:android                          # Android Studio
npm run open:ios                              # Xcode (Mac only)
npm run assets                                # regenerate icons/splash from mobile/assets/*.png
```
