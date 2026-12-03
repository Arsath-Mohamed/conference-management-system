// ================= SHARED CONFIGURATION =================

const API_BASE_URL = `${window.location.origin}/api`;

// Helper function
async function apiCall(endpoint, options = {}) {
  const defaultOptions = {
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json"
    }
  };

  const mergedOptions = {
    ...defaultOptions,
    ...options,
    headers: {
      ...defaultOptions.headers,
      ...options.headers
    }
  };

  if (options.body instanceof FormData) {
    delete mergedOptions.headers["Content-Type"];
  }

  try {
    const response = await fetch(`${API_BASE_URL}${endpoint}`, mergedOptions);
    const json = await response.json();

    if (!response.ok || !json.success) {
      const errorMsg = json.message || `HTTP ${response.status}`;
      throw new Error(errorMsg);
    }

    return json.data || [];
  } catch (error) {
    console.error(`[API ERROR] ${endpoint}:`, error);
    const message = `Could not load data: ${error.message}`;
    if (window.Layout && typeof window.Layout.showToast === "function") {
      window.Layout.showToast(message, "error");
    } else {
      console.error(message);
    }
    throw error;
  }
}

// Safe User Parsing (Updated)
function getUser() {
  try {
    const raw = localStorage.getItem("user");
    if (!raw) return { name: "User", role: "" };
    const user = JSON.parse(raw) || {};
    return {
      ...user,
      name: user.name || "User"
    };
  } catch (e) {
    return { name: "User", role: "" };
  }
}

window.getUser = getUser;

// Global layout extensions
window.Layout = window.Layout || {};
if (!window.Layout.showToast) {
  window.Layout.showToast = (message, type = "success") => {
    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;
    toast.innerText = message;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 3000);
  };
}
