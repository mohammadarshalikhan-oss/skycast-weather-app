# SkyCast Weather App

A responsive weather dashboard built with **HTML, CSS and vanilla JavaScript**. It uses the free Open-Meteo APIs and does not need an API key, framework or build step.

## Features

- Search cities, smaller listed localities and postal/PIN codes; choose between matching results
- Use the browser's current location (permission is requested only after tapping the button)
- Current temperature, feels-like temperature, humidity, wind and rain probability
- Eight upcoming hourly forecast cards and a 7-day forecast
- Weather-code descriptions and day/night icons
- Sunrise, sunset and daily maximum UV index
- Celsius/Fahrenheit switch remembered in browser storage
- Four recent locations and the last successful forecast saved in `localStorage`
- Offline fallback: the saved forecast appears when a refresh cannot reach the API; forecasts older than three hours are marked as potentially out of date
- Manual refresh, last-updated time, request cancellation, 12-second timeout and clear error/empty states
- Installable Progressive Web App (PWA) with a cached offline app shell
- Responsive layout, keyboard focus indicators and location-permission guidance

## Run locally

1. Download or clone this project.
2. Open the project folder in a terminal.
3. Start a local server:

   ```bash
   python -m http.server 8000
   ```

4. Visit `http://localhost:8000`.

A local server is recommended. The **Use my location** feature and service worker require a secure context: HTTPS on a deployed site or `localhost` during development. Opening the standalone HTML file directly still allows ordinary city search in browsers that permit its network requests, but service-worker/PWA features are not available from `file://`.

## Install SkyCast

- **Android / desktop Chromium browsers:** open the HTTPS site. When the browser says the app can be installed, an **Install app** button appears in SkyCast. You can also use the browser menu and choose **Install app** or **Add to Home screen**.
- **iPhone / iPad:** open the HTTPS site in Safari, tap **Share**, then choose **Add to Home Screen**. iOS does not expose the same `beforeinstallprompt` event, so SkyCast's in-page install button may not appear there.

The web app manifest provides the app name, display mode, theme colors and icons. The service worker caches only the local application shell (HTML, CSS, JavaScript, manifest and icons). **Weather API requests remain network-only.** The last successful forecast is stored separately in browser `localStorage`, so a forecast can still be shown offline after the app has loaded weather successfully at least once on that browser. Offline data is a saved snapshot, not live weather.

When you make a future release that changes the app-shell files, update the `CACHE_NAME` version in `service-worker.js` (for example, `skycast-shell-v2`). This tells the browser to create a fresh app-shell cache and remove the previous one after activation.

## Deploy with GitHub Pages

1. Create a GitHub repository and upload the complete project, including `manifest.webmanifest`, `service-worker.js`, `icon-192.png`, `icon-512.png` and `apple-touch-icon.png`.
2. Open **Settings → Pages** in the repository.
3. Under **Build and deployment**, choose **Deploy from a branch**.
4. Select the `main` branch and `/ (root)` folder, then save.
5. Wait for GitHub Pages to publish the site. Open the HTTPS URL shown in Pages settings.
6. Visit the published URL once while online so the service worker can install and cache the app shell.

Keep the project files together in the repository root (or preserve their relative paths) because the manifest and service worker use relative URLs. GitHub Pages project sites are supported because the service worker is registered relative to the current site path.

## APIs and attribution

- **Geocoding:** [Open-Meteo Geocoding API](https://open-meteo.com/en/docs/geocoding-api) converts a place name or postal code into coordinates. Its location database is based on GeoNames.
- **Forecast:** [Open-Meteo Forecast API](https://open-meteo.com/en/docs) provides current, hourly and daily weather data. SkyCast requests hourly `is_day` and daily `sunrise`, `sunset` and `uv_index_max` fields.
- UV labels follow the [WHO UV Index bands](https://www.who.int/news-room/questions-and-answers/item/radiation-the-ultraviolet-%28uv%29-index): Low (0–2), Moderate (3–5), High (6–7), Very high (8–10) and Extreme (11+).
- Weather attribution is displayed in the app footer. Review [Open-Meteo's terms](https://open-meteo.com/en/terms) before commercial use.

## Location privacy

SkyCast does not request device location on page load. It calls the browser Geolocation API only after the visitor taps **Use my location**. Coordinates are sent to Open-Meteo to retrieve the forecast and are stored locally in that visitor's browser for recent-search and saved-weather features. The app does not send them to a separate SkyCast server.

## How it works

1. The user searches for a place or chooses the current-location button.
2. JavaScript gets latitude and longitude from the geocoding result or browser Geolocation API.
3. The coordinates are sent to Open-Meteo's Forecast API.
4. JavaScript reads the returned JSON and updates current, hourly, daily and daylight sections.
5. The selected place, temperature unit and last successful forecast are saved in `localStorage`.
6. The service worker caches the app's local files so the interface can open offline; weather refreshes still need an internet connection.

## Quick test checklist

- Search for `Hyderabad` and select a matching result.
- Try `Madhapur, Hyderabad, Telangana` or a PIN code.
- On HTTPS or localhost, tap **Use my location**, allow permission and confirm the forecast loads.
- Deny location permission and confirm the app explains how to continue with a city search.
- Switch between °C and °F, reload, and confirm the selected unit is remembered.
- Check that hourly cards show the correct local times and day/night icons.
- Press **Refresh** and confirm the last-updated time changes after a successful response.
- Reload after a successful weather request with the network disabled; the saved forecast should appear, while the refresh reports a connection error.
- On the deployed HTTPS site, confirm the service worker is registered and the `skycast-shell-v1` cache contains the app-shell files.
- Install from the browser menu (or the in-page **Install app** button when supported), then open SkyCast from the home screen.
- Test narrow screens around 320–390 px and check that the page does not scroll horizontally.

## Project files

```text
skycast-weather-portfolio/
├── index.html
├── style.css
├── script.js
├── manifest.webmanifest
├── service-worker.js
├── icons/
│   ├── icon-192.png
│   ├── icon-512.png
│   └── apple-touch-icon.png
└── README.md
```
