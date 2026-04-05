const CHANNELS_JSON_PATH = "channels.json";
const STORAGE_KEY = "ppv.multiview.override";
const STORAGE_VERSION = 1;
const GRID_CHANNEL_COUNT = 9;
const VALID_STREAM_TYPES = new Set(["iframe", "hls", "mp4"]);

const state = {
  baseChannels: [],
  baseHash: "",
  channels: [],
  zoomedTile: null,
  cleanups: [],
  renderTimer: null,
  statusTimer: null
};

const refs = {
  grid: document.getElementById("multiviewGrid"),
  adminPanel: document.getElementById("adminPanel"),
  adminList: document.getElementById("adminList"),
  toggleAdminBtn: document.getElementById("toggleAdminBtn"),
  closeAdminBtn: document.getElementById("closeAdminBtn"),
  fullscreenBtn: document.getElementById("fullscreenBtn"),
  reloadJsonBtn: document.getElementById("reloadJsonBtn"),
  resetBtn: document.getElementById("resetBtn"),
  panelReloadBtn: document.getElementById("panelReloadBtn"),
  panelResetBtn: document.getElementById("panelResetBtn"),
  statusText: document.getElementById("statusText")
};

// Inicializa a pagina, busca o JSON e aplica override local (se existir).
document.addEventListener("DOMContentLoaded", () => {
  bindEvents();
  initialize();
});

async function initialize() {
  try {
    const channelsFromJson = normalizeChannels(await fetchChannelsJson());
    state.baseChannels = cloneChannels(channelsFromJson);
    state.baseHash = computeChannelsHash(channelsFromJson);

    const localOverride = readOverrideFromStorage(state.baseHash);
    state.channels = localOverride ? normalizeChannels(localOverride) : cloneChannels(channelsFromJson);

    renderAll();
    if (localOverride) {
      showStatus("Override local carregado.");
    }
  } catch (error) {
    console.error(error);
    showStatus("Falha ao carregar channels.json", true);
    state.baseChannels = normalizeChannels([]);
    state.channels = cloneChannels(state.baseChannels);
    renderAll();
  }
}

function bindEvents() {
  refs.toggleAdminBtn.addEventListener("click", () => toggleAdminPanel());
  refs.closeAdminBtn.addEventListener("click", () => toggleAdminPanel(false));

  refs.fullscreenBtn.addEventListener("click", async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch (error) {
      console.error(error);
      showStatus("Nao foi possivel alternar tela cheia", true);
    }
  });

  refs.reloadJsonBtn.addEventListener("click", () => reloadFromJson());
  refs.panelReloadBtn.addEventListener("click", () => reloadFromJson());

  refs.resetBtn.addEventListener("click", () => resetToBase());
  refs.panelResetBtn.addEventListener("click", () => resetToBase());

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeZoom();
    }
  });
}

async function reloadFromJson() {
  showStatus("Recarregando JSON...");
  try {
    const freshChannels = normalizeChannels(await fetchChannelsJson());
    state.baseChannels = cloneChannels(freshChannels);
    state.baseHash = computeChannelsHash(freshChannels);
    state.channels = cloneChannels(freshChannels);
    clearOverrideStorage();
    renderAll();
    showStatus("JSON recarregado com sucesso.");
  } catch (error) {
    console.error(error);
    showStatus("Erro ao recarregar channels.json", true);
  }
}

function resetToBase() {
  state.channels = cloneChannels(state.baseChannels);
  clearOverrideStorage();
  renderAll();
  showStatus("Alteracoes resetadas.");
}

async function fetchChannelsJson() {
  const response = await fetch(`${CHANNELS_JSON_PATH}?t=${Date.now()}`, {
    cache: "no-store"
  });

  if (!response.ok) {
    throw new Error(`Erro HTTP ${response.status}`);
  }

  return response.json();
}

function normalizeChannels(data) {
  const input = Array.isArray(data) ? data : [];
  const normalized = [];

  for (let i = 0; i < GRID_CHANNEL_COUNT; i += 1) {
    normalized.push(normalizeChannel(input[i], i));
  }

  return normalized;
}

function normalizeChannel(raw, index) {
  const channel = raw && typeof raw === "object" ? raw : {};
  const fallbackId = index + 1;

  return {
    id: Number.isFinite(Number(channel.id)) ? Number(channel.id) : fallbackId,
    studio: toSafeString(channel.studio),
    camera: toSafeString(channel.camera),
    streamUrl: toSafeString(channel.streamUrl),
    streamType: normalizeStreamType(channel.streamType),
    image: toSafeString(channel.image),
    highlight: Boolean(channel.highlight)
  };
}

function normalizeStreamType(value) {
  const safeValue = toSafeString(value).toLowerCase().trim();
  return VALID_STREAM_TYPES.has(safeValue) ? safeValue : "";
}

function toSafeString(value) {
  if (typeof value === "string") {
    return value;
  }
  if (value === null || value === undefined) {
    return "";
  }
  return String(value);
}

function cloneChannels(channels) {
  return channels.map((channel) => ({ ...channel }));
}

function computeChannelsHash(channels) {
  const stableData = channels.map((channel) => ({
    id: channel.id,
    studio: channel.studio,
    camera: channel.camera,
    streamUrl: channel.streamUrl,
    streamType: channel.streamType,
    image: channel.image,
    highlight: channel.highlight
  }));

  const raw = JSON.stringify(stableData);
  let hash = 5381;
  for (let i = 0; i < raw.length; i += 1) {
    hash = (hash * 33) ^ raw.charCodeAt(i);
  }
  return (hash >>> 0).toString(16);
}

function readOverrideFromStorage(expectedBaseHash) {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return null;
    }

    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      // Formato legado: descarta para nao sobrescrever JSON mais novo.
      clearOverrideStorage();
      return null;
    }

    if (!parsed || typeof parsed !== "object") {
      return null;
    }

    const isValidVersion = parsed.version === STORAGE_VERSION;
    const isSameBase = parsed.baseHash === expectedBaseHash;
    const hasChannels = Array.isArray(parsed.channels);

    if (!isValidVersion || !isSameBase || !hasChannels) {
      clearOverrideStorage();
      return null;
    }

    return parsed.channels;
  } catch (error) {
    console.error(error);
    return null;
  }
}

function saveOverrideToStorage() {
  try {
    const payload = {
      version: STORAGE_VERSION,
      baseHash: state.baseHash,
      updatedAt: Date.now(),
      channels: state.channels
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (error) {
    console.error(error);
    showStatus("Nao foi possivel salvar no localStorage", true);
  }
}

function clearOverrideStorage() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (error) {
    console.error(error);
  }
}

function renderAll() {
  renderGrid();
  renderAdminPanel();
}

function renderGrid() {
  closeZoom();
  runCleanups();
  refs.grid.innerHTML = "";

  state.channels.forEach((channel, index) => {
    const tile = buildChannelTile(channel, index);
    refs.grid.appendChild(tile);
  });

  applyAudioFocus();
}

function buildChannelTile(channel, index) {
  const tile = document.createElement("article");
  tile.className = `channel-tile${channel.highlight ? " is-highlight" : ""}`;
  tile.dataset.channelId = String(channel.id || index + 1);

  const mediaLayer = document.createElement("div");
  mediaLayer.className = "media-layer";

  const mediaDim = document.createElement("div");
  mediaDim.className = "media-dim";

  const status = document.createElement("span");
  status.className = "signal-status";

  const labels = getDisplayLabels(channel);

  const mainLabel = document.createElement("h3");
  mainLabel.className = "main-label";
  mainLabel.textContent = labels.main;

  const subLabel = document.createElement("p");
  subLabel.className = "sub-label";
  subLabel.textContent = labels.sub;

  const hitbox = document.createElement("button");
  hitbox.type = "button";
  hitbox.className = "zoom-hitbox";
  hitbox.setAttribute("aria-label", `Ampliar canal ${labels.main}`);
  hitbox.addEventListener("click", (event) => {
    event.stopPropagation();
    if (tile.classList.contains("is-zoomed")) {
      closeZoom();
      return;
    }
    openZoom(tile);
  });

  tile.appendChild(mediaLayer);
  tile.appendChild(mediaDim);
  tile.appendChild(mainLabel);
  tile.appendChild(subLabel);
  tile.appendChild(status);
  tile.appendChild(hitbox);

  renderChannelMedia(channel, tile, mediaLayer, status);
  return tile;
}

function getDisplayLabels(channel) {
  const studio = channel.studio.trim();
  const camera = channel.camera.trim();

  const main = studio || camera || "Sem nome";
  const sub = camera || "";

  return { main, sub };
}

function renderChannelMedia(channel, tile, mediaLayer, statusElement) {
  const streamUrl = channel.streamUrl.trim();
  const imageUrl = channel.image.trim();

  clearStatus(statusElement);
  mediaLayer.innerHTML = "";

  if (streamUrl) {
    const streamType = detectStreamType(channel);
    if (streamType === "hls") {
      renderHlsStream(channel, tile, mediaLayer, statusElement);
      return;
    }
    if (streamType === "mp4") {
      renderMp4Stream(channel, tile, mediaLayer, statusElement);
      return;
    }
    renderIframeStream(channel, tile, mediaLayer, statusElement);
    return;
  }

  if (imageUrl) {
    renderImage(mediaLayer, tile, statusElement, imageUrl);
    return;
  }

  updateMediaState(tile, mediaLayer);
}

function detectStreamType(channel) {
  const explicitType = normalizeStreamType(channel.streamType);
  if (explicitType) {
    return explicitType;
  }

  const url = channel.streamUrl.trim().toLowerCase();
  if (url.includes(".m3u8")) {
    return "hls";
  }
  if (url.includes(".mp4")) {
    return "mp4";
  }
  return "iframe";
}

function renderIframeStream(channel, tile, mediaLayer, statusElement) {
  const iframe = document.createElement("iframe");
  iframe.src = channel.streamUrl.trim();
  iframe.loading = "eager";
  iframe.referrerPolicy = "no-referrer";
  iframe.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
  iframe.setAttribute("allowfullscreen", "");

  mediaLayer.appendChild(iframe);
  updateMediaState(tile, mediaLayer);

  let concluded = false;

  const timeout = window.setTimeout(() => {
    if (concluded) {
      return;
    }
    concluded = true;
    setStatus(statusElement, "conteudo indisponivel");
    fallbackToImage(channel, tile, mediaLayer, statusElement);
  }, 9000);

  const markLoaded = () => {
    concluded = true;
    clearTimeout(timeout);
  };

  iframe.addEventListener("load", markLoaded, { once: true });
  iframe.addEventListener(
    "error",
    () => {
      concluded = true;
      clearTimeout(timeout);
      setStatus(statusElement, "sem sinal");
      fallbackToImage(channel, tile, mediaLayer, statusElement);
    },
    { once: true }
  );

  state.cleanups.push(() => clearTimeout(timeout));
}

function renderMp4Stream(channel, tile, mediaLayer, statusElement) {
  const video = createBaseVideoElement();
  video.src = channel.streamUrl.trim();

  mediaLayer.appendChild(video);
  updateMediaState(tile, mediaLayer);

  let ready = false;
  const timeout = window.setTimeout(() => {
    if (ready) {
      return;
    }
    setStatus(statusElement, "sem sinal");
    fallbackToImage(channel, tile, mediaLayer, statusElement);
  }, 10000);

  const onLoaded = () => {
    ready = true;
    clearTimeout(timeout);
    clearStatus(statusElement);
    safeVideoPlay(video);
  };

  const onError = () => {
    clearTimeout(timeout);
    setStatus(statusElement, "sem sinal");
    fallbackToImage(channel, tile, mediaLayer, statusElement);
  };

  video.addEventListener("loadeddata", onLoaded, { once: true });
  video.addEventListener("canplay", () => safeVideoPlay(video));
  video.addEventListener("error", onError, { once: true });

  safeVideoPlay(video);
  state.cleanups.push(() => clearTimeout(timeout));
}

function renderHlsStream(channel, tile, mediaLayer, statusElement) {
  const url = channel.streamUrl.trim();
  const video = createBaseVideoElement();

  mediaLayer.appendChild(video);
  updateMediaState(tile, mediaLayer);

  const timeout = window.setTimeout(() => {
    setStatus(statusElement, "sem sinal");
    fallbackToImage(channel, tile, mediaLayer, statusElement);
  }, 12000);

  const finalizeReady = () => {
    clearTimeout(timeout);
    clearStatus(statusElement);
    safeVideoPlay(video);
  };

  const handleFail = (message) => {
    clearTimeout(timeout);
    setStatus(statusElement, message || "sem sinal");
    fallbackToImage(channel, tile, mediaLayer, statusElement);
  };

  if (window.Hls && window.Hls.isSupported()) {
    const hls = new window.Hls({
      enableWorker: true,
      lowLatencyMode: true,
      backBufferLength: 30
    });

    hls.attachMedia(video);
    hls.on(window.Hls.Events.MEDIA_ATTACHED, () => {
      hls.loadSource(url);
    });

    hls.on(window.Hls.Events.MANIFEST_PARSED, finalizeReady);
    hls.on(window.Hls.Events.ERROR, (_event, data) => {
      if (data && data.fatal) {
        handleFail("sem sinal");
      }
    });

    state.cleanups.push(() => hls.destroy());
    state.cleanups.push(() => clearTimeout(timeout));
    return;
  }

  if (video.canPlayType("application/vnd.apple.mpegurl")) {
    video.src = url;
    video.addEventListener("loadedmetadata", finalizeReady, { once: true });
    video.addEventListener("error", () => handleFail("sem sinal"), { once: true });
    safeVideoPlay(video);
    state.cleanups.push(() => clearTimeout(timeout));
    return;
  }

  clearTimeout(timeout);
  handleFail("hls indisponivel");
}

function createBaseVideoElement() {
  const video = document.createElement("video");
  video.autoplay = true;
  video.muted = true;
  video.defaultMuted = true;
  video.volume = 0;
  video.loop = true;
  video.playsInline = true;
  video.controls = false;
  video.preload = "metadata";
  return video;
}

function safeVideoPlay(video) {
  const playPromise = video.play();
  if (playPromise && typeof playPromise.catch === "function") {
    playPromise.catch(() => {
      // Ignora bloqueios de autoplay pelo navegador.
    });
  }
}

function renderImage(mediaLayer, tile, statusElement, imageUrl) {
  const image = document.createElement("img");
  image.src = imageUrl;
  image.alt = "Placeholder do canal";
  image.loading = "lazy";
  image.referrerPolicy = "no-referrer";

  image.addEventListener(
    "error",
    () => {
      setStatus(statusElement, "sem sinal");
      mediaLayer.innerHTML = "";
      updateMediaState(tile, mediaLayer);
    },
    { once: true }
  );

  mediaLayer.innerHTML = "";
  mediaLayer.appendChild(image);
  updateMediaState(tile, mediaLayer);
}

function fallbackToImage(channel, tile, mediaLayer, statusElement) {
  const imageUrl = channel.image.trim();
  if (!imageUrl) {
    mediaLayer.innerHTML = "";
    updateMediaState(tile, mediaLayer);
    return;
  }
  renderImage(mediaLayer, tile, statusElement, imageUrl);
}

function updateMediaState(tile, mediaLayer) {
  tile.classList.toggle("has-media", mediaLayer.childElementCount > 0);
}

function setStatus(element, message) {
  element.textContent = message;
  element.classList.toggle("visible", Boolean(message));
}

function clearStatus(element) {
  setStatus(element, "");
}

function openZoom(tile) {
  closeZoom();
  state.zoomedTile = tile;
  tile.classList.add("is-zoomed");
  document.body.classList.add("zoom-active");
  applyAudioFocus();
}

function closeZoom() {
  if (!state.zoomedTile) {
    document.body.classList.remove("zoom-active");
    applyAudioFocus();
    return;
  }
  state.zoomedTile.classList.remove("is-zoomed");
  state.zoomedTile = null;
  document.body.classList.remove("zoom-active");
  applyAudioFocus();
}

// Libera audio apenas do canal ampliado. Todos os demais ficam mutados.
function applyAudioFocus() {
  const videos = refs.grid.querySelectorAll("video");
  videos.forEach((video) => {
    const tile = video.closest(".channel-tile");
    const isFocused = Boolean(state.zoomedTile && tile === state.zoomedTile);

    video.muted = !isFocused;
    video.defaultMuted = !isFocused;
    video.volume = isFocused ? 1 : 0;

    if (isFocused) {
      safeVideoPlay(video);
    }
  });
}

function runCleanups() {
  state.cleanups.forEach((cleanup) => {
    try {
      cleanup();
    } catch (error) {
      console.error(error);
    }
  });
  state.cleanups = [];
}

function toggleAdminPanel(forceState) {
  const shouldOpen =
    typeof forceState === "boolean" ? forceState : !refs.adminPanel.classList.contains("is-open");

  refs.adminPanel.classList.toggle("is-open", shouldOpen);
  refs.adminPanel.setAttribute("aria-hidden", String(!shouldOpen));
}

function renderAdminPanel() {
  refs.adminList.innerHTML = "";

  state.channels.forEach((channel, index) => {
    const card = document.createElement("article");
    card.className = "admin-item";

    const title = document.createElement("h3");
    title.textContent = `Canal ${index + 1} (ID ${channel.id})`;
    card.appendChild(title);

    const grid = document.createElement("div");
    grid.className = "admin-grid";

    grid.appendChild(
      createTextField({
        label: "Studio",
        value: channel.studio,
        full: false,
        onInput: (value) => updateChannel(index, "studio", value)
      })
    );

    grid.appendChild(
      createTextField({
        label: "Camera",
        value: channel.camera,
        full: false,
        onInput: (value) => updateChannel(index, "camera", value)
      })
    );

    grid.appendChild(
      createTextField({
        label: "Stream URL",
        value: channel.streamUrl,
        full: true,
        onInput: (value) => updateChannel(index, "streamUrl", value)
      })
    );

    grid.appendChild(
      createSelectField({
        label: "Stream Type",
        value: channel.streamType,
        full: false,
        options: [
          { value: "", text: "auto" },
          { value: "iframe", text: "iframe" },
          { value: "hls", text: "hls" },
          { value: "mp4", text: "mp4" }
        ],
        onChange: (value) => updateChannel(index, "streamType", value)
      })
    );

    grid.appendChild(
      createCheckboxField({
        label: "Highlight",
        checked: channel.highlight,
        full: false,
        onChange: (checked) => updateChannel(index, "highlight", checked)
      })
    );

    grid.appendChild(
      createTextField({
        label: "Image",
        value: channel.image,
        full: true,
        onInput: (value) => updateChannel(index, "image", value)
      })
    );

    card.appendChild(grid);
    refs.adminList.appendChild(card);
  });
}

function createTextField({ label, value, onInput, full }) {
  const wrapper = document.createElement("div");
  wrapper.className = `admin-field${full ? " admin-field-full" : ""}`;

  const labelElement = document.createElement("label");
  labelElement.textContent = label;

  const input = document.createElement("input");
  input.type = "text";
  input.value = value;

  input.addEventListener("input", () => {
    onInput(input.value);
  });

  wrapper.appendChild(labelElement);
  wrapper.appendChild(input);
  return wrapper;
}

function createSelectField({ label, value, onChange, options, full }) {
  const wrapper = document.createElement("div");
  wrapper.className = `admin-field${full ? " admin-field-full" : ""}`;

  const labelElement = document.createElement("label");
  labelElement.textContent = label;

  const select = document.createElement("select");
  options.forEach((option) => {
    const element = document.createElement("option");
    element.value = option.value;
    element.textContent = option.text;
    select.appendChild(element);
  });

  select.value = normalizeStreamType(value);
  if (!select.value) {
    select.value = "";
  }

  select.addEventListener("change", () => {
    onChange(select.value);
  });

  wrapper.appendChild(labelElement);
  wrapper.appendChild(select);
  return wrapper;
}

function createCheckboxField({ label, checked, onChange, full }) {
  const wrapper = document.createElement("div");
  wrapper.className = `admin-field${full ? " admin-field-full" : ""}`;

  const labelElement = document.createElement("label");
  labelElement.textContent = label;

  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = Boolean(checked);

  input.addEventListener("change", () => {
    onChange(input.checked);
  });

  wrapper.appendChild(labelElement);
  wrapper.appendChild(input);
  return wrapper;
}

function updateChannel(index, key, value) {
  // Toda edicao no painel atualiza a memoria e persiste no localStorage.
  state.channels[index][key] = value;
  saveOverrideToStorage();
  scheduleGridRender();
}

function scheduleGridRender() {
  if (state.renderTimer) {
    clearTimeout(state.renderTimer);
  }

  state.renderTimer = window.setTimeout(() => {
    state.renderTimer = null;
    renderGrid();
  }, 120);
}

function showStatus(message, isError = false) {
  refs.statusText.textContent = message;
  refs.statusText.style.color = isError ? "#ff9e9e" : "#ffffff";

  if (state.statusTimer) {
    clearTimeout(state.statusTimer);
  }

  if (!message) {
    return;
  }

  state.statusTimer = window.setTimeout(() => {
    refs.statusText.textContent = "";
  }, 3600);
}
