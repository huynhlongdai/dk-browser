/**
 * DK Browser — popup/popup.js
 * Manages profile↔window assignments via chrome.storage and messaging.
 */

const PROFILE_COLORS = [
  "#6366f1", "#22c55e", "#f59e0b", "#ef4444",
  "#8b5cf6", "#06b6d4", "#ec4899", "#14b8a6",
];

let profiles = [];
let windowStatus = { windows: [] };

// ─── Storage Helpers ──────────────────────────────────────────────────────────

async function loadProfiles() {
  const data = await chrome.storage.local.get("dk_profiles");
  profiles = data["dk_profiles"] ?? [];
}

async function loadStatus() {
  const data = await chrome.storage.local.get("dk_status");
  windowStatus = data["dk_status"] ?? { windows: [] };
}

async function saveProfiles() {
  await chrome.storage.local.set({ dk_profiles: profiles });
}

// ─── Profile Management ───────────────────────────────────────────────────────

function addProfile(id, name) {
  if (!id || !name) return;
  if (profiles.find((p) => p.id === id)) {
    alert(`Profile "${id}" already exists`);
    return;
  }
  const color = PROFILE_COLORS[profiles.length % PROFILE_COLORS.length];
  profiles.push({ id, name, color, windowId: null });
  saveProfiles();
}

async function assignWindowToProfile(windowId, profileId) {
  const profile = profiles.find((p) => p.id === profileId);
  if (!profile && profileId !== "") return;

  // Remove this window from any previous assignment
  for (const p of profiles) {
    if (p.windowId === windowId) p.windowId = null;
  }

  if (profile) {
    profile.windowId = windowId;
    const [tab] = await chrome.tabs.query({ active: true, windowId });
    const tabId = tab?.id;

    chrome.runtime.sendMessage({
      type: "assign_profile",
      windowId,
      profile: { id: profile.id, name: profile.name, color: profile.color },
    });

    if (tabId) {
      chrome.runtime.sendMessage({
        type: "show_overlay",
        tabId,
        profileName: profile.name,
        color: profile.color,
      });
    }
  } else {
    chrome.runtime.sendMessage({ type: "assign_profile", windowId, profile: null });
    const [tab] = await chrome.tabs.query({ active: true, windowId });
    if (tab?.id) {
      chrome.runtime.sendMessage({ type: "hide_overlay", tabId: tab.id });
    }
  }

  await saveProfiles();
  await render();
}

// ─── Rendering ────────────────────────────────────────────────────────────────

async function render() {
  await loadProfiles();
  await loadStatus();

  const windows = windowStatus.windows ?? [];
  const statusDot = document.getElementById("status-dot");
  const statusText = document.getElementById("status-text");
  const windowCount = document.getElementById("window-count");
  const list = document.getElementById("window-list");

  windowCount.textContent = `${windows.length} window${windows.length !== 1 ? "s" : ""}`;

  if (windows.length > 0) {
    statusDot.classList.add("connected");
    statusText.textContent = "Chrome detected";
  } else {
    statusDot.classList.remove("connected");
    statusText.textContent = "No Chrome windows found";
  }

  if (windows.length === 0) {
    list.innerHTML = '<div class="empty-state">Open a Chrome window to begin</div>';
    return;
  }

  list.innerHTML = windows
    .map((w) => {
      const assignedProfile = profiles.find((p) => p.windowId === w.id);
      const colorDot = assignedProfile
        ? `background:${assignedProfile.color}`
        : "background:#2a2a3a;border:1px solid #3a3a4a";

      const profileOptions = [
        `<option value="">— unassigned —</option>`,
        ...profiles.map(
          (p) =>
            `<option value="${p.id}" ${p.id === assignedProfile?.id ? "selected" : ""}>${p.name} (${p.id})</option>`
        ),
      ].join("");

      const label = assignedProfile
        ? assignedProfile.name
        : `Window ${w.id}`;

      const meta = w.activeTab
        ? w.activeTab.replace(/^https?:\/\//, "").slice(0, 40)
        : `${w.tabCount} tab${w.tabCount !== 1 ? "s" : ""}`;

      return `
        <div class="window-item">
          <div class="window-color" style="${colorDot}"></div>
          <div class="window-info">
            <div class="window-label">${label}</div>
            <div class="window-meta">${meta}</div>
          </div>
          <select class="profile-select" data-window-id="${w.id}">
            ${profileOptions}
          </select>
        </div>
      `;
    })
    .join("");

  list.querySelectorAll(".profile-select").forEach((sel) => {
    sel.addEventListener("change", (e) => {
      const windowId = parseInt(e.target.dataset.windowId, 10);
      const profileId = e.target.value;
      assignWindowToProfile(windowId, profileId);
    });
  });
}

// ─── Event Listeners ──────────────────────────────────────────────────────────

document.getElementById("btn-add").addEventListener("click", async () => {
  const idInput = document.getElementById("profile-id");
  const nameInput = document.getElementById("profile-name");
  addProfile(idInput.value.trim().toLowerCase().replace(/\s+/g, "-"), nameInput.value.trim());
  idInput.value = "";
  nameInput.value = "";
  await render();
});

document.getElementById("btn-refresh").addEventListener("click", render);

document.getElementById("profile-name").addEventListener("keydown", (e) => {
  if (e.key === "Enter") document.getElementById("btn-add").click();
});

// ─── Bridge Status ────────────────────────────────────────────────────────────

async function renderBridgeStatus() {
  const data = await chrome.storage.local.get("dk_bridge_connected");
  const connected = data["dk_bridge_connected"] === true;
  const dot = document.getElementById("status-dot");
  const text = document.getElementById("status-text");
  if (connected) {
    dot.classList.add("connected");
    text.textContent = "MCP bridge connected ✓";
  } else {
    dot.classList.remove("connected");
    text.textContent = "MCP bridge disconnected — start MCP server";
  }
}

// ─── Auto-refresh ─────────────────────────────────────────────────────────────

chrome.storage.onChanged.addListener((changes) => {
  if (changes["dk_status"] || changes["dk_profiles"]) render();
  if (changes["dk_bridge_connected"]) renderBridgeStatus();
});

render();
renderBridgeStatus();
