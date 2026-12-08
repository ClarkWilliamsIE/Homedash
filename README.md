
# 🏠 Family Harmony Dashboard - Deployment Guide

This dashboard is a Single Page Application (SPA) designed to be hosted on **GitHub Pages**. It uses Google Sheets as a database, Google Calendar for events, Google Drive for recipe photos, and Gemini AI for recipe scraping.

## 🚀 Quick Setup Instructions

### 1. Google Cloud Project Setup
1.  Go to the [Google Cloud Console](https://console.cloud.google.com/).
2.  Create a new project named "Family Dashboard".
3.  **Enable APIs**: Navigate to "APIs & Services > Library" and enable:
    *   `Google Sheets API`
    *   `Google Calendar API`
    *   `Google Drive API`
4.  **Configure OAuth Consent Screen**:
    *   Go to "APIs & Services > OAuth consent screen".
    *   Choose "External" (unless you have a Google Workspace).
    *   Add your email and the scope: `.../auth/drive.file`, `.../auth/spreadsheets`, and `.../auth/calendar`.
5.  **Create Credentials**:
    *   Go to "APIs & Services > Credentials".
    *   Click "Create Credentials > OAuth client ID".
    *   Select "Web application".
    *   **Authorized JavaScript Origins**: 
        *   `http://localhost:3000` (for local testing)
        *   `https://[YOUR_GITHUB_USERNAME].github.io` (for production)
    *   Copy your **Client ID**.

### 2. Prepare the Google Sheet
1.  Create a new Google Sheet.
2.  Rename the first tab to `Recipes`.
3.  Add the following headers in row 1:
    `Name`, `Ingredients`, `ImageURL`, `Tags`, `Instructions`, `ID`
4.  Create a second tab named `ShoppingList`.
5.  Add headers: `Date`, `Category`, `Item`.
6.  Copy the **Spreadsheet ID** from the URL: `https://docs.google.com/spreadsheets/d/[SPREADSHEET_ID]/edit`.

### 3. Update the Code
1.  Open `constants.tsx`.
2.  Replace `'YOUR_GOOGLE_CLIENT_ID...'` with your actual Client ID.
3.  Replace `'YOUR_GOOGLE_SHEET_ID'` with your Spreadsheet ID.

### 4. Deploy to GitHub Pages
1.  Push your code to a GitHub repository.
2.  Go to the repository **Settings > Pages**.
3.  Select the branch (usually `main`) and folder (`/root` or `/docs`).
4.  Once live, ensure your "Authorized JavaScript Origins" in Google Cloud matches your new `github.io` URL.

## 🛠 Features Included
*   **AI Recipe Scraper**: Uses Gemini to turn any food blog URL into a formatted recipe.
*   **Cook Mode**: Full-screen layout with checkboxes for ingredients.
*   **Photo Sync**: Recipe photos are uploaded to your Google Drive and linked in the Sheet.
*   **Smart Shopping**: Combines recipe ingredients with manual items (like milk/bread).
*   **Bin Notifier**: Automated alternating cycle for Rubbish vs Recycling/Glass.

## 🏠 Kitchen iPad: Homedash inside Home Assistant

The same app also runs **inside Home Assistant**, where it adds a Home screen (tonight's dinner, music moods, room lights), plus Lights and Music tabs. Everything else (planner, recipes, shopping list) is identical and saves to the same Google Sheet, so phones and the iPad stay in sync.

**How it works**
* `npm run build` builds the normal site *and* `dist/ha/homedash-panel.js` (via `scripts/build-ha.mjs`).
* Home Assistant loads that file from `https://<your-vercel-site>/ha/homedash-panel.js` as a dashboard resource, and shows it with a card of type `custom:homedash-panel` in a *panel* view.
* Inside Home Assistant the app uses your Home Assistant login for lights and music. The PIN login and recipe import still go to this site's `/api`, which allows calls from your home network (see the `applyCors` helper at the top of each API file; add other origins with an `ALLOWED_ORIGINS` env var).
* Entity names (light groups, speakers, music scripts) are in `home.config.ts`.

**Sync between devices**
* Changes are merged rather than overwritten: each device re-reads `SyncData` before saving and merges its edits with anything changed elsewhere (`lib/merge.ts`).
* Open screens pull changes every 30 seconds and whenever the app comes back to the front.
* Recipes are saved by re-reading the sheet first and applying just the one change.

**Recipe import**
* `api/importRecipe.ts` reads the recipe's structured data from the page (most recipe sites have it) and only falls back to Gemini if needed. The Gemini key is read from the `GEMINI_API_KEY` environment variable on Vercel and is no longer built into the website.

**Settings screen (inside Home Assistant)**
* Music moods: edit speakers, volumes and what plays, add or delete moods. Saving a mood rewrites its Home Assistant script (`script.profile_*`), which needs a Home Assistant **admin** login on that device.
* Lights on the home screen: rename, reorder, add or remove rooms (pick any light or light group).
* Start cooking: which mood plays, which lights, brightness and colour.
* Settings are stored in the Google Sheet (`SyncData`) alongside the meal plan, so every device shares them. Defaults live in `lib/settings.ts`.

**Kitchen extras**
* *Dinner's ready* (Home screen, next to tonight's dinner): announces a message on every speaker through Music Assistant and flashes chosen lights. Message, volume and lights are in Settings.
* *Timers*: times in a recipe's method ("simmer 20 minutes") are tap-to-start; the Timer button (bottom-right) has quick timers. Finished timers chime on screen and can be announced on a speaker (Settings → Timers). Timers live on the device that started them.
* *Family calendar*: today's and tomorrow's events from Google Calendar show on the Home screen (and in Today's Agenda on the website). Pick calendars in Settings. Uses the same Google login as the Sheet, so that login needs calendar permission.
* *Night mode*: between the set times, after a few idle minutes, the kitchen screen shows a dim clock. Any touch wakes it.
* *Full screen*: Settings → This device hides Home Assistant's top bar and side menu on that device only (remembered in that browser).

**Browse music** (Music screen): search Spotify and your Music Assistant library (playlists, recently played, albums, artists, radio) and play on any speaker or the kitchen & family room group, or add to the queue. Uses Music Assistant's `search` / `get_library` services, so it works on non-admin logins too.

## Get a new show or movie (TV screen → Sonarr / Radarr)

The TV screen has **Get a new show** and **Get a movie** buttons: search by name, tap **Get this show**
(then pick *Whole show*, *Season 1 only* or *Latest season*) or **Get this movie**, and Sonarr (TV) or
Radarr (films) finds and downloads it. Episodes appear
under All shows (from Jellyfin) as each one finishes. Shows you already have say so, with how many
episodes are in.

Homedash talks to Sonarr and Radarr through Home Assistant REST commands, so their API keys stay in
Home Assistant and never reaches the browser. One-time setup:

1. In Sonarr and in Radarr, go to Settings → General and copy each **API Key**.
2. In Home Assistant's `secrets.yaml` (File editor or Studio Code Server add-on), add:
   ```yaml
   sonarr_api_key: PASTE_THE_SONARR_KEY_HERE
   radarr_api_key: PASTE_THE_RADARR_KEY_HERE
   ```
3. In `configuration.yaml`, add:
   ```yaml
   rest_command:
     sonarr_get:
       url: "http://localhost:8989/sonarr/api/v3/{{ path }}"
       method: get
       headers:
         X-Api-Key: !secret sonarr_api_key
       timeout: 30
     sonarr_post:
       url: "http://localhost:8989/sonarr/api/v3/{{ path }}"
       method: post
       headers:
         X-Api-Key: !secret sonarr_api_key
       content_type: "application/json"
       payload: "{{ body | tojson }}"
       timeout: 30
     radarr_get:
       url: "http://localhost:7878/radarr/api/v3/{{ path }}"
       method: get
       headers:
         X-Api-Key: !secret radarr_api_key
       timeout: 30
     radarr_post:
       url: "http://localhost:7878/radarr/api/v3/{{ path }}"
       method: post
       headers:
         X-Api-Key: !secret radarr_api_key
       content_type: "application/json"
       payload: "{{ body | tojson }}"
       timeout: 30
   ```
   (If you already have a `rest_command:` section, add the two entries under it.)
4. Developer Tools → YAML → **Check configuration**, then **Restart**.

**Choosing the download.** After a show or film is added, Homedash lists what the download sites have
(best first, with language, size, quality and how many people are sharing it) and you pick one. Ones
that don't fit the settings (not in English, too big, no one sharing) are tucked away below and can
still be picked on purpose, and **Let Sonarr/Radarr choose for me** hands it back to the app. Shows and
films already added have a **Choose a download** button too. Sonarr and Radarr reject releases with no
English soundtrack and avoid dual/multi-language ones (custom formats "Not English" and "Dual /
multi-language" in their quality profiles).

New shows go into Sonarr's TV folder (`/share/jellyfin/tv`) and films into Radarr's (`/share/jellyfin/movies`),
at the quality you use most.

## Alexa: add to the shopping list by voice

"Alexa, ask Homedash to add milk and bread" (or "Alexa, ask Homedash what's on the list") works on any
Alexa speaker on your Amazon account, including the Sonos. It's a private skill that only your account can use.

1. Sign in at developer.amazon.com/alexa/console/ask with the Amazon account your Alexa uses.
2. Create skill → name "Homedash", locale English (NZ) (also add English (AU/US) if your speakers use them),
   model "Custom", hosting "Provision your own", template "Start from scratch".
3. Build → JSON Editor: paste `alexa/interaction-model.json`, Save, Build skill.
4. Build → Endpoint: HTTPS, default region `https://<your-vercel-site>/api/alexa`, certificate
   "My development endpoint is a sub-domain of a domain that has a wildcard certificate". Save.
5. Copy the Skill ID (amzn1.ask.skill.…) and add it in Vercel as the environment variable `ALEXA_SKILL_ID`, then redeploy.
6. Test tab → set "Skill testing is enabled in" to Development. It now works on your speakers.

## Siri: "Hey Siri, add to Homedash"

`api/addItem` adds to the shopping list (POST JSON `{ "pin": "<family PIN>", "text": "milk and bread" }`).
On each iPhone, make a Shortcut called "Add to Homedash": Dictate Text → Get Contents of URL
(`https://<your-vercel-site>/api/addItem`, Method POST, Request Body JSON: `pin` = your PIN, `text` = Dictated Text)
→ Get Dictionary Value `message` → Speak Text.

## New World / PAK'nSAVE: prices on the list, and filling your trolley

A switch at the top of the Shopping list chooses **New World Kapiti** or **PAK'nSAVE Kapiti** (remembered on
each device). Both are Foodstuffs stores with the same product codes, so the products you've picked carry
across, and the card shows what the same items would cost at the other store. If the other store doesn't
sell your usual product, a stand-in is picked and the trolley says so. The stores are set in `STORES` at the
top of `lib/newworld.ts` (and `NW_STORE_ID` / `PNS_STORE_ID` on Vercel for the API's defaults).


The Shopping screen shows a New World product and price beside each item and an estimated total.
**Fill my trolley** opens the whole shop already filled in: scroll through, tap another option to swap a
product, change amounts with + and -, then **Send to New World** puts it in your online trolley.

**How it works**
* *Prices* come from `api/newworld.ts`, which uses the same guest access the New World website gives any
  visitor who isn't logged in. No New World login is involved. The store is set at the top of
  `lib/newworld.ts` (and `NW_STORE_ID` on Vercel if you want the API's default to match).
* *What gets picked*: your remembered choice if you've made one, otherwise New World's most popular match
  ("Most popular"), or the cheapest per 100 g / litre among the closest matches ("Best value"). The switch
  is at the top of the trolley and is remembered on that device.
* *Choosing products*: tap the product on a row to pick the one you usually buy. Homedash remembers it
  for that item on every device (saved in `SyncData` as `nwChoices`). Items in italics are New World's
  top search result, not something you've picked.
* *The trolley* needs your New World login, which Homedash never has. So **Send to New World** opens
  newworld.co.nz with the list attached to the address, and a bookmark you tap there (in your own
  logged-in tab) adds everything to the trolley. Things already in the trolley are left alone, and
  nothing is ordered: you pick a time and pay on New World as usual.

**One-time setup, in each browser you shop from**: Shopping → *Set up New World*. Either install the
Homedash userscript (`/homedash-newworld.user.js`, needs the Userscripts or Tampermonkey extension), after
which the trolley fills by itself when New World or PAK'nSAVE opens (reinstall it if you installed it before
PAK'nSAVE was added), or save the bookmark and tap it each time.

**Good to know**
* Things only sold by weight (mince, deli) go in as 500 g. Change the amount in the trolley.
* Loose produce priced per kg (bananas) goes in as one each and isn't counted in the estimate.
* This uses New World's own website API, which isn't a published one. If they change it, prices stop
  showing (the list itself keeps working) and the bookmark reports what it couldn't add.
* If prices never appear on the deployed site, New World may be refusing requests from Vercel's
  servers. The fallback is to route lookups through Home Assistant, like Sonarr and Radarr.
* The bookmark and the userscript are the same code, `scripts/nw-bookmarklet.js`. After editing it run
  `npm run build:bookmark`, which rewrites `lib/nwBookmarklet.ts` and `public/homedash-newworld.user.js`.
