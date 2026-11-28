const API = {
  geocoding: "https://geocoding-api.open-meteo.com/v1/search",
  forecast: "https://api.open-meteo.com/v1/forecast"
};

const WEATHER_CODES = {
  0: ["Clear sky", "☀️"], 1: ["Mainly clear", "🌤️"], 2: ["Partly cloudy", "⛅"],
  3: ["Overcast", "☁️"], 45: ["Fog", "🌫️"], 48: ["Depositing rime fog", "🌫️"],
  51: ["Light drizzle", "🌦️"], 53: ["Moderate drizzle", "🌦️"], 55: ["Dense drizzle", "🌧️"],
  56: ["Light freezing drizzle", "🌧️"], 57: ["Dense freezing drizzle", "🌧️"],
  61: ["Slight rain", "🌧️"], 63: ["Moderate rain", "🌧️"], 65: ["Heavy rain", "🌧️"],
  66: ["Light freezing rain", "🌧️"], 67: ["Heavy freezing rain", "🌧️"],
  71: ["Slight snowfall", "🌨️"], 73: ["Moderate snowfall", "🌨️"], 75: ["Heavy snowfall", "❄️"],
  77: ["Snow grains", "🌨️"], 80: ["Slight rain showers", "🌦️"], 81: ["Moderate rain showers", "🌧️"],
  82: ["Violent rain showers", "⛈️"], 85: ["Slight snow showers", "🌨️"], 86: ["Heavy snow showers", "❄️"],
  95: ["Thunderstorm", "⛈️"], 96: ["Thunderstorm with slight hail", "⛈️"],
  97: ["Heavy thunderstorm", "⛈️"], 99: ["Thunderstorm with heavy hail", "⛈️"]
};

const $ = (id) => document.getElementById(id);
const CACHE_STALE_AFTER_MS = 3 * 60 * 60 * 1000;
let isFahrenheit = false;
try {
  isFahrenheit = localStorage.getItem("skycast-unit") === "fahrenheit";
} catch {
  // Keep Celsius as the default if browser storage is unavailable.
}
let lastWeather = null;
let lastPlace = null;
let lastUpdatedAt = null;
let activeController = null;
let activeRequestId = 0;

function beginRequest() {
  if (activeController) activeController.abort();
  activeController = new AbortController();
  activeRequestId += 1;
  return { id: activeRequestId, signal: activeController.signal };
}

function isCurrentRequest(request) {
  return request.id === activeRequestId && !request.signal.aborted;
}

function finishRequest(request) {
  if (!isCurrentRequest(request)) return;
  activeController = null;
  setLoading(false);
}

function weatherInfo(code, isDay = true) {
  const info = WEATHER_CODES[code] || ["Conditions unavailable", "🌡️"];
  const nightIcons = { 0: "🌙", 1: "🌙", 2: "☁️" };
  const icon = isDay ? info[1] : (nightIcons[code] || info[1]);
  return [info[0], icon];
}

function temp(value) {
  if (!Number.isFinite(value)) return "—";
  const shown = isFahrenheit ? (value * 9 / 5) + 32 : value;
  return `${Math.round(shown)}°`;
}

function numberWithUnit(value, unit, digits = 0) {
  return Number.isFinite(value) ? `${value.toFixed(digits)}${unit}` : "—";
}

// Open-Meteo returns times in the searched location's timezone. Read the
// date/time text directly so the visitor's device timezone cannot shift it.
function formatWeatherTime(iso) {
  const match = String(iso || "").match(/T(\d{2}):(\d{2})/);
  if (!match) return "—";
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return "—";
  const clock = new Date(Date.UTC(2000, 0, 1, hour, minute));
  return new Intl.DateTimeFormat([], { hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(clock);
}

function formatWeatherDateTime(iso) {
  const match = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  const clock = formatWeatherTime(iso);
  if (!match || clock === "—") return "Local time unavailable";
  const [, year, month, day] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), 12));
  const weekday = new Intl.DateTimeFormat([], { weekday: "long", timeZone: "UTC" }).format(date);
  return `Local time · ${weekday}, ${clock}`;
}

function formatUpdateTime(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "Not updated yet";
  const time = new Intl.DateTimeFormat([], { hour: "numeric", minute: "2-digit" }).format(date);
  return `Last updated ${time}`;
}

function formatAge(date, now = Date.now()) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "unknown age";
  const minutes = Math.max(0, Math.floor((now - date.getTime()) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function isCacheStale(date) {
  return date instanceof Date && !Number.isNaN(date.getTime()) && Date.now() - date.getTime() > CACHE_STALE_AFTER_MS;
}

function formatSavedTime(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "Saved forecast · update time unknown";
  const clock = new Intl.DateTimeFormat([], { hour: "numeric", minute: "2-digit" }).format(date);
  return `Saved forecast · ${formatAge(date)} (${clock})`;
}

function updateUnitToggle() {
  const button = $("unit-toggle");
  button.setAttribute("aria-pressed", String(isFahrenheit));
  button.setAttribute("aria-label", isFahrenheit ? "Switch temperature unit to Celsius" : "Switch temperature unit to Fahrenheit");
  button.innerHTML = isFahrenheit ? "°F <span>/</span> °C" : "°C <span>/</span> °F";
}

function timeLabel(iso) {
  return formatWeatherTime(iso);
}

// Current conditions can be updated every 15 minutes, while the hourly
// forecast is grouped by the start of each hour. Match the same local hour
// instead of requiring the full timestamps to be identical.
function weatherHourKey(iso) {
  const match = String(iso || "").match(/^(\d{4}-\d{2}-\d{2}T\d{2})/);
  return match ? match[1] : null;
}

function findCurrentHourIndex(times, currentTime) {
  const currentHour = weatherHourKey(currentTime);
  if (currentHour) {
    const sameHourIndex = times.findIndex(time => weatherHourKey(time) === currentHour);
    if (sameHourIndex >= 0) return sameHourIndex;
  }
  return times.findIndex(time => typeof currentTime === "string" && time >= currentTime);
}

function dayLabel(iso, index) {
  if (index === 0) return "Today";
  const match = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return "—";
  const [, year, month, day] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), 12));
  return new Intl.DateTimeFormat([], { weekday: "short", timeZone: "UTC" }).format(date);
}

function setStatus(message, isError = false) {
  $("status").textContent = message;
  $("status").style.color = isError ? "#ffaaa7" : "";
}

function setLoading(loading) {
  $("search-button").disabled = loading;
  $("search-button").textContent = loading ? "Loading…" : "Search ↗";
  $("search-form").setAttribute("aria-busy", String(loading));
  $("location-button").disabled = loading;
  $("location-button").setAttribute("aria-busy", String(loading));
  $("refresh-button").disabled = loading || !lastPlace;
  $("refresh-button").setAttribute("aria-busy", String(loading));
}

function showEmpty(container, message) {
  container.replaceChildren();
  const note = document.createElement("p");
  note.className = "empty-state";
  note.textContent = message;
  container.append(note);
}

async function getJSON(url, parentSignal) {
  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 12000);
  const stopWithParent = () => controller.abort();

  if (parentSignal) {
    if (parentSignal.aborted) controller.abort();
    else parentSignal.addEventListener("abort", stopWithParent, { once: true });
  }

  try {
    let response;
    try {
      response = await fetch(url, { signal: controller.signal });
    } catch (error) {
      if (timedOut) throw new Error("The request took too long. Please try again.");
      if (parentSignal?.aborted || error.name === "AbortError") throw error;
      throw new Error("Could not connect to the weather service. Check your internet connection and try again.");
    }

    let data;
    try {
      data = await response.json();
    } catch (error) {
      if (timedOut) throw new Error("The request took too long. Please try again.");
      if (parentSignal?.aborted || error.name === "AbortError") throw error;
      throw new Error("The weather service sent an unreadable response. Please try again.");
    }

    if (!data || typeof data !== "object") {
      throw new Error("The weather service returned an empty response. Please try again.");
    }
    if (!response.ok || data.error) {
      throw new Error(data.reason || `The service is temporarily unavailable (HTTP ${response.status}). Please try again.`);
    }
    return data;
  } finally {
    clearTimeout(timeoutId);
    parentSignal?.removeEventListener("abort", stopWithParent);
  }
}

function getPlaceDetails(place) {
  const seen = new Set([String(place.name || "").toLowerCase()]);
  return [place.admin4, place.admin3, place.admin2, place.admin1, place.country]
    .filter(value => {
      if (!value) return false;
      const key = String(value).toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .join(" · ");
}

function normalizeSearchText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function matchesLocationContext(place, contextParts) {
  if (!contextParts.length) return true;
  const administrativeAreas = [
    place.admin1, place.admin2, place.admin3, place.admin4,
    place.country, place.country_code
  ].map(normalizeSearchText).filter(Boolean);

  return contextParts.every(part => {
    const wanted = normalizeSearchText(part);
    return wanted && administrativeAreas.some(area => area.includes(wanted));
  });
}

async function requestLocations(searchName, signal) {
  const url = new URL(API.geocoding);
  url.search = new URLSearchParams({ name: searchName, count: "100", language: "en", format: "json" });
  const data = await getJSON(url, signal);
  return Array.isArray(data.results) ? data.results : [];
}

async function findCity(name, signal) {
  const cleanedName = name.trim();
  if (cleanedName.length < 2) throw new Error("Enter at least 2 characters to search for a place.");

  const parts = cleanedName.split(",").map(part => part.trim()).filter(Boolean);
  const placeName = parts[0];
  const apiQualifier = parts[1] || "";
  const extraContext = parts.slice(2);
  const qualifiedName = apiQualifier ? `${placeName}, ${apiQualifier}` : placeName;

  let places = await requestLocations(qualifiedName, signal);
  let matchingPlaces = places.filter(place => matchesLocationContext(place, extraContext));

  if (!matchingPlaces.length && parts.length > 1) {
    places = await requestLocations(placeName, signal);
    matchingPlaces = places.filter(place => matchesLocationContext(place, parts.slice(1)));
  }

  if (!matchingPlaces.length) {
    throw new Error("No matching location found. Try ‘Locality, State’ (for example, Beeramguda, Telangana), or search by PIN code. Some very small colonies may not be listed.");
  }
  return matchingPlaces;
}

function showPlaceResults(places) {
  const box = $("place-results");
  box.replaceChildren();
  places.forEach(place => {
    const button = document.createElement("button");
    button.type = "button";
    const name = document.createElement("strong");
    const details = document.createElement("small");
    name.textContent = place.name;
    details.textContent = getPlaceDetails(place) || "Location details not available";
    button.append(name, details);
    button.addEventListener("click", () => loadPlace(place));
    box.append(button);
  });

  if (places.length === 100) {
    const note = document.createElement("p");
    note.className = "result-note";
    note.textContent = "Showing 100 results (the maximum per search). Add a state or country to narrow the search.";
    box.append(note);
  }
  box.classList.add("show");
}

async function getForecast(place, signal) {
  const url = new URL(API.forecast);
  url.search = new URLSearchParams({
    latitude: place.latitude,
    longitude: place.longitude,
    current: "temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m",
    hourly: "temperature_2m,precipitation_probability,weather_code,is_day",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max",
    forecast_days: "7",
    timezone: "auto",
    wind_speed_unit: "kmh"
  });
  return getJSON(url, signal);
}

function validateForecast(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("The weather service returned an unexpected response. Please refresh and try again.");
  }
  const hasCurrent = data.current && typeof data.current === "object";
  const hasHourly = data.hourly && typeof data.hourly === "object";
  const hasDaily = data.daily && typeof data.daily === "object";
  if (!hasCurrent && !hasHourly && !hasDaily) {
    throw new Error("The weather service did not return forecast details for this location. Please try again.");
  }
}

function displayCurrent(data, place) {
  const current = data.current || {};
  const [description, icon] = weatherInfo(current.weather_code, current.is_day !== 0);
  $("location-name").textContent = [place.name, place.admin1, place.country].filter(Boolean).join(", ");
  $("local-time").textContent = formatWeatherDateTime(current.time);
  $("current-icon").textContent = icon;
  $("current-temp").textContent = temp(current.temperature_2m);
  $("current-description").textContent = Number.isFinite(current.weather_code) ? description : "Current conditions unavailable";
  $("feels-like").textContent = temp(current.apparent_temperature);
  $("humidity").textContent = numberWithUnit(current.relative_humidity_2m, "%");
  $("wind").textContent = Number.isFinite(current.wind_speed_10m) ? `${Math.round(current.wind_speed_10m)} km/h` : "—";

  const times = Array.isArray(data.hourly?.time) ? data.hourly.time : [];
  const probabilities = Array.isArray(data.hourly?.precipitation_probability) ? data.hourly.precipitation_probability : [];
  const nowIndex = findCurrentHourIndex(times, current.time);
  const rain = nowIndex >= 0 ? probabilities[nowIndex] : null;
  $("rain-chance").textContent = numberWithUnit(rain, "%");
}

function displayHourly(data) {
  const hourly = data.hourly || {};
  const times = Array.isArray(hourly.time) ? hourly.time : [];
  const temperatures = Array.isArray(hourly.temperature_2m) ? hourly.temperature_2m : [];
  const codes = Array.isArray(hourly.weather_code) ? hourly.weather_code : [];
  const dayFlags = Array.isArray(hourly.is_day) ? hourly.is_day : [];
  const rainProbabilities = Array.isArray(hourly.precipitation_probability) ? hourly.precipitation_probability : [];

  if (!times.length) {
    showEmpty($("hourly-list"), "Hourly forecast is unavailable for this location right now.");
    return;
  }

  let start = findCurrentHourIndex(times, data.current?.time);
  if (start < 0) start = 0;
  const items = times.slice(start, start + 8);
  if (!items.length) {
    showEmpty($("hourly-list"), "No upcoming hourly forecast is available.");
    return;
  }

  const list = $("hourly-list");
  list.replaceChildren();
  items.forEach((iso, offset) => {
    const index = start + offset;
    const isDay = dayFlags[index] !== 0;
    const [label, icon] = weatherInfo(codes[index], isDay);
    const card = document.createElement("div");
    card.className = "hour-card";
    const time = document.createElement("span");
    time.className = "hour-time";
    const isCurrentHour = weatherHourKey(iso) && weatherHourKey(iso) === weatherHourKey(data.current?.time);
    time.textContent = offset === 0 && isCurrentHour ? "Now" : timeLabel(iso);
    const symbol = document.createElement("span");
    symbol.className = "hour-icon";
    symbol.textContent = icon;
    symbol.title = label;
    const temperature = document.createElement("strong");
    temperature.textContent = temp(temperatures[index]);
    const rain = document.createElement("small");
    rain.textContent = Number.isFinite(rainProbabilities[index]) ? `${rainProbabilities[index]}% rain` : "Rain —";
    card.append(time, symbol, temperature, rain);
    list.append(card);
  });
}

function uvCategory(value) {
  if (!Number.isFinite(value)) return "Unavailable";
  if (value < 3) return "Low";
  if (value < 6) return "Moderate";
  if (value < 8) return "High";
  if (value < 11) return "Very high";
  return "Extreme";
}

function displaySunDetails(data) {
  const daily = data.daily || {};
  const sunrise = Array.isArray(daily.sunrise) ? daily.sunrise[0] : null;
  const sunset = Array.isArray(daily.sunset) ? daily.sunset[0] : null;
  const uvIndex = Array.isArray(daily.uv_index_max) ? daily.uv_index_max[0] : null;

  $("sunrise-time").textContent = sunrise ? formatWeatherTime(sunrise) : "—";
  $("sunset-time").textContent = sunset ? formatWeatherTime(sunset) : "—";
  $("uv-index").textContent = Number.isFinite(uvIndex) ? uvIndex.toFixed(1).replace(/\.0$/, "") : "—";
  $("uv-level").textContent = Number.isFinite(uvIndex) ? `${uvCategory(uvIndex)} · daily maximum` : "UV information unavailable";
}

function displayDaily(data) {
  const daily = data.daily || {};
  const times = Array.isArray(daily.time) ? daily.time : [];
  const codes = Array.isArray(daily.weather_code) ? daily.weather_code : [];
  const highs = Array.isArray(daily.temperature_2m_max) ? daily.temperature_2m_max : [];
  const lows = Array.isArray(daily.temperature_2m_min) ? daily.temperature_2m_min : [];

  if (!times.length) {
    showEmpty($("daily-list"), "The 7-day forecast is unavailable right now.");
    return;
  }

  const list = $("daily-list");
  list.replaceChildren();
  times.slice(0, 7).forEach((iso, index) => {
    const [label, icon] = weatherInfo(codes[index], true);
    const row = document.createElement("div");
    row.className = "day-row";
    const day = document.createElement("span");
    day.className = "day-name";
    day.textContent = dayLabel(iso, index);
    const symbol = document.createElement("span");
    symbol.className = "day-icon";
    symbol.textContent = icon;
    symbol.title = label;
    const high = document.createElement("span");
    high.className = "day-high";
    high.textContent = temp(highs[index]);
    const low = document.createElement("span");
    low.className = "day-low";
    low.textContent = temp(lows[index]);
    row.append(day, symbol, high, low);
    list.append(row);
  });
}

function renderWeather(data, place) {
  validateForecast(data);
  lastWeather = data;
  lastPlace = place;
  displayCurrent(data, place);
  displayHourly(data);
  displayDaily(data);
  displaySunDetails(data);
  $("last-updated").textContent = formatUpdateTime(lastUpdatedAt);
  $("refresh-button").disabled = false;
}

function readRecent() {
  try {
    const recent = JSON.parse(localStorage.getItem("skycast-recent") || "[]");
    return Array.isArray(recent) ? recent : [];
  } catch {
    return [];
  }
}

function saveWeatherCache(data, place, updatedAt) {
  const cache = {
    data,
    place,
    updatedAt: updatedAt instanceof Date ? updatedAt.toISOString() : null
  };
  try {
    localStorage.setItem("skycast-weather-cache", JSON.stringify(cache));
  } catch {
    // The app still works if storage is unavailable or full.
  }
}

function restoreWeatherCache() {
  try {
    const cache = JSON.parse(localStorage.getItem("skycast-weather-cache") || "null");
    const place = cache?.place;
    const data = cache?.data;
    const latitude = Number(place?.latitude);
    const longitude = Number(place?.longitude);
    if (!place || !place.name || !Number.isFinite(latitude) || !Number.isFinite(longitude) || !data) return null;

    validateForecast(data);
    place.latitude = latitude;
    place.longitude = longitude;
    const savedDate = cache.updatedAt ? new Date(cache.updatedAt) : null;
    lastUpdatedAt = savedDate && !Number.isNaN(savedDate.getTime()) ? savedDate : null;
    lastWeather = data;
    lastPlace = place;
    renderWeather(data, place);
    $("last-updated").textContent = formatSavedTime(lastUpdatedAt);
    const age = formatAge(lastUpdatedAt);
    setStatus(isCacheStale(lastUpdatedAt)
      ? `Showing a saved forecast for ${place.name} from ${age}. It may be out of date; checking for updates…`
      : `Showing saved weather for ${place.name} (${age}). Checking for updates…`);
    return place;
  } catch {
    // Ignore damaged or outdated cache data and fetch a fresh forecast instead.
    return null;
  }
}

function saveRecent(place) {
  const savedPlace = {
    id: place.id ?? null,
    name: place.name,
    latitude: place.latitude,
    longitude: place.longitude,
    admin1: place.admin1 || "",
    admin2: place.admin2 || "",
    admin3: place.admin3 || "",
    admin4: place.admin4 || "",
    country: place.country || ""
  };
  const key = savedPlace.id ?? `${savedPlace.latitude},${savedPlace.longitude}`;
  const recent = [savedPlace, ...readRecent().filter(item => {
    if (typeof item === "string") return item.toLowerCase() !== savedPlace.name.toLowerCase();
    const itemKey = item.id ?? `${item.latitude},${item.longitude}`;
    return itemKey !== key;
  })].slice(0, 4);

  try {
    localStorage.setItem("skycast-recent", JSON.stringify(recent));
  } catch {
    // Weather still works if browser storage is unavailable or full.
  }
  renderRecent();
}

function renderRecent() {
  const container = $("recent-searches");
  container.replaceChildren();
  readRecent().forEach(item => {
    const place = typeof item === "string" ? null : item;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = place ? place.name : item;
    if (place) button.title = getPlaceDetails(place) || (place.name === "Your location" ? "Saved browser coordinates" : place.name);
    button.addEventListener("click", () => place ? loadPlace(place) : loadCity(item));
    container.append(button);
  });
}

async function loadPlace(place, request = beginRequest(), isRefresh = false) {
  setLoading(true);
  $("place-results").classList.remove("show");
  setStatus(isRefresh ? `Refreshing weather for ${place.name}…` : `Getting weather for ${place.name}…`);

  try {
    const data = await getForecast(place, request.signal);
    if (!isCurrentRequest(request)) return;
    validateForecast(data);
    lastUpdatedAt = new Date();
    saveWeatherCache(data, place, lastUpdatedAt);
    renderWeather(data, place);
    saveRecent(place);

    const hasAllSections = Boolean(
      data.current && Array.isArray(data.hourly?.time) && data.hourly.time.length &&
      Array.isArray(data.daily?.time) && data.daily.time.length
    );
    setStatus(hasAllSections
      ? `${isRefresh ? "Weather refreshed" : "Weather updated"} for ${place.name}`
      : `Weather loaded for ${place.name}, but some details are unavailable.`);
    $("last-updated").textContent = formatUpdateTime(lastUpdatedAt);
    $("city-input").value = "";
  } catch (error) {
    if (!isCurrentRequest(request)) return;
    const reason = error.message || "Something went wrong. Please try again.";
    if (lastWeather && lastPlace) {
      const samePlace = Number(lastPlace.latitude) === Number(place.latitude) &&
        Number(lastPlace.longitude) === Number(place.longitude);
      if (samePlace) {
        const savedTime = lastUpdatedAt
          ? ` Last successful update: ${formatAge(lastUpdatedAt)}.`
          : " The update time is unknown.";
        const staleNote = isCacheStale(lastUpdatedAt) ? " It may be out of date." : "";
        $("last-updated").textContent = formatSavedTime(lastUpdatedAt);
        setStatus(`Couldn't refresh ${place.name}. The previous forecast is still displayed.${staleNote}${savedTime} ${reason}`, true);
      } else {
        setStatus(`Couldn't load ${place.name}. The previous forecast for ${lastPlace.name} is still displayed. ${reason}`, true);
      }
    } else {
      setStatus(reason, true);
    }
  } finally {
    finishRequest(request);
  }
}

async function loadCity(city) {
  const query = city.trim();
  if (query.length < 2) {
    setStatus("Enter at least 2 characters to search.", true);
    return;
  }

  const request = beginRequest();
  setLoading(true);
  setStatus(`Searching for ${query}…`);
  $("place-results").classList.remove("show");
  try {
    const places = await findCity(query, request.signal);
    if (!isCurrentRequest(request)) return;
    if (places.length === 1) {
      await loadPlace(places[0], request);
      return;
    }
    showPlaceResults(places);
    setStatus(`Found ${places.length} matches. Select the exact area below.`);
  } catch (error) {
    if (!isCurrentRequest(request)) return;
    setStatus(error.message || "Something went wrong. Please try again.", true);
  } finally {
    finishRequest(request);
  }
}

function getBrowserCoordinates() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("This browser does not support location access. Search for a city instead."));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      position => {
        const latitude = position.coords.latitude;
        const longitude = position.coords.longitude;
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
            latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
          reject(new Error("Your browser returned invalid coordinates. Please search for a city instead."));
          return;
        }
        resolve({ latitude, longitude });
      },
      error => {
        if (error.code === 1) {
          reject(new Error("Location permission was denied. Allow location access in your browser settings, or search for a city."));
        } else if (error.code === 2) {
          reject(new Error("Your location could not be determined. Check your device's location setting, or search for a city."));
        } else if (error.code === 3) {
          reject(new Error("Getting your location took too long. Please try again or search for a city."));
        } else {
          reject(new Error("Location access is unavailable. Please search for a city instead."));
        }
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
    );
  });
}

async function loadBrowserLocation() {
  const request = beginRequest();
  setLoading(true);
  $("place-results").classList.remove("show");
  setStatus("Waiting for browser location permission…");

  try {
    const coordinates = await getBrowserCoordinates();
    if (!isCurrentRequest(request)) return;
    const place = {
      name: "Your location",
      latitude: coordinates.latitude,
      longitude: coordinates.longitude,
      admin1: "",
      country: ""
    };
    await loadPlace(place, request);
  } catch (error) {
    if (!isCurrentRequest(request)) return;
    setStatus(error.message || "Could not get your location. Please search for a city instead.", true);
  } finally {
    finishRequest(request);
  }
}

function refreshWeather() {
  if (!lastPlace) {
    setStatus("Search for a location before refreshing.", true);
    return;
  }
  loadPlace(lastPlace, beginRequest(), true);
}

$("search-form").addEventListener("submit", event => {
  event.preventDefault();
  loadCity($("city-input").value);
});

$("refresh-button").addEventListener("click", refreshWeather);
$("location-button").addEventListener("click", loadBrowserLocation);

$("city-input").addEventListener("input", () => {
  $("place-results").classList.remove("show");
  if (activeController) {
    activeController.abort();
    activeController = null;
    activeRequestId += 1;
    setLoading(false);
    setStatus("Search text changed. Press Search to look up this location.");
  }
});

$("unit-toggle").addEventListener("click", () => {
  isFahrenheit = !isFahrenheit;
  updateUnitToggle();
  try {
    localStorage.setItem("skycast-unit", isFahrenheit ? "fahrenheit" : "celsius");
  } catch {
    // The unit still changes for this visit if storage is unavailable.
  }
  if (lastWeather && lastPlace) renderWeather(lastWeather, lastPlace);
});

let deferredInstallPrompt = null;

function setupInstallPrompt() {
  const installButton = $("install-button");
  if (!installButton) return;

  // Keep an install option visible. Chromium supplies a native prompt when
  // the browser considers the PWA installable; otherwise show manual steps.
  installButton.hidden = false;
  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    deferredInstallPrompt = event;
    installButton.textContent = "⇩ Install app";
  });

  installButton.addEventListener("click", async () => {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      return;
    }
    const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const instructions = isIOS
      ? "To install SkyCast: open this page in Safari, tap Share, then choose Add to Home Screen."
      : "To install SkyCast: open this page in Chrome, tap ⋮ (three dots), then choose Install app or Add to Home screen. If that option is missing, refresh the page and try again after a few moments.";
    window.alert(instructions);
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    installButton.hidden = true;
  });
}

async function registerServiceWorker() {
  const secureHost = location.protocol === "https:" ||
    location.hostname === "localhost" || location.hostname === "127.0.0.1";
  if (!secureHost || !("serviceWorker" in navigator)) return;

  try {
    await navigator.serviceWorker.register("./service-worker.js");
  } catch (error) {
    // Weather search still works if service workers are unavailable.
    console.warn("SkyCast offline app shell could not be registered:", error);
  }
}

setupInstallPrompt();
registerServiceWorker();
updateUnitToggle();
renderRecent();
setLoading(false);
const cachedPlace = restoreWeatherCache();
if (cachedPlace) {
  loadPlace(cachedPlace, beginRequest(), true);
} else {
  loadCity("Hyderabad");
}
