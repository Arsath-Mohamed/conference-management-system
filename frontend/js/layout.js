// ================= LAYOUT MANAGER (FIXED) =================

(function() {
  let activePdfUrl = null;

  // Theme Management
  function initTheme() {
    const savedTheme = localStorage.getItem("theme") || "light";
    document.documentElement.setAttribute("data-theme", savedTheme);
    updateThemeIcons(savedTheme);
  }

  function toggleTheme() {
    const currentTheme = document.documentElement.getAttribute("data-theme");
    const newTheme = currentTheme === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", newTheme);
    localStorage.setItem("theme", newTheme);
    updateThemeIcons(newTheme);
  }

  function updateThemeIcons(theme) {
    const sunIcon = document.getElementById("theme-icon-sun");
    const moonIcon = document.getElementById("theme-icon-moon");
    if (!sunIcon || !moonIcon) return;

    if (theme === "light") {
      sunIcon.style.display = "none";
      moonIcon.style.display = "block";
    } else {
      sunIcon.style.display = "block";
      moonIcon.style.display = "none";
    }
  }

  // Component Injection (if containers exist)
  async function loadComponents() {
    const headerContainer = document.getElementById("header-container");
    const sidebarContainer = document.getElementById("sidebar-container");

    if (headerContainer) {
      const resp = await fetch("../layout/header.html");
      headerContainer.innerHTML = await resp.text();
    }

    if (sidebarContainer) {
      const resp = await fetch("../layout/sidebar.html");
      sidebarContainer.innerHTML = await resp.text();
    }

    // Re-initialize UI details after injection
    loadUserInfo();
    setupNavigation();
    initTheme();
    
    // Add theme toggle listener
    const themeBtn = document.getElementById("theme-toggle");
    if (themeBtn) {
      themeBtn.addEventListener("click", toggleTheme);
    }
    
    // Notification Init
    const bell = document.getElementById("notification-trigger");
    const dropdown = document.getElementById("notification-dropdown");
    if (bell && dropdown) {
      bell.addEventListener("click", (e) => {
        e.stopPropagation();
        dropdown.classList.toggle("active");
      });
      document.addEventListener("click", () => dropdown.classList.remove("active"));
    }
    
    fetchNotifications();
    setInterval(fetchNotifications, 60000); // Check every minute
  }

  function loadUserInfo() {
    const user = window.getUser();
    if (user && user.name) {
      document.querySelectorAll(".user-name").forEach(el => {
        el.innerText = user.name || "User";
      });
      document.querySelectorAll(".user-role").forEach(el => {
        el.innerText = formatRole(user.role);
      });
      const initial = user.name ? user.name.charAt(0).toUpperCase() : "U";
      document.querySelectorAll(".user-initial").forEach(el => {
        el.innerText = initial;
      });
    }
  }
  
  function formatRole(role) {
    const roles = {
      author: "Author",
      reviewer: "Reviewer",
      chair: "Conference Chair",
      admin: "Administrator"
    };
    return roles[role] || role;
  }
  
  function setupNavigation() {
    const currentPage = window.location.pathname.split("/").pop().replace(".html", "");
    document.querySelectorAll(".nav-item").forEach(item => {
      const href = item.getAttribute("href");
      if (href && href.includes(currentPage)) {
        item.classList.add("active");
      } else {
        item.classList.remove("active");
      }
    });
    
    const user = window.getUser();
    const role = user?.role;
    
    // Role-based visibility
    const usersNav = document.querySelector('a[href="users.html"]');
    if (usersNav) {
      usersNav.style.display = role === "admin" ? "flex" : "none";
    }
    
    const reviewsNav = document.querySelector('a[href="reviews.html"]');
    if (reviewsNav) {
      reviewsNav.style.display = role === "reviewer" ? "flex" : "none";
    }

    const confsNav = document.querySelector('a[href="conferences.html"]');
    if (confsNav) {
      confsNav.style.display = (role === "admin" || role === "chair") ? "flex" : "none";
    }
  }
  
  function showToast(message, type = "success") {
    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;
    toast.innerText = message;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 3000);
  }

  async function openPdfPreview(paperId, variant = "paper", title = "Document Preview") {
    try {
      const url = `${API_BASE_URL}/papers/${encodeURIComponent(paperId)}/file/${encodeURIComponent(variant)}`;
      const response = await fetch(url, {
        credentials: "same-origin",
        headers: { Accept: "application/pdf" }
      });
      if (!response.ok) throw new Error(`Document request failed (${response.status}).`);

      const previewUrl = URL.createObjectURL(await response.blob());
      closePdfPreview();
      activePdfUrl = previewUrl;

      const overlay = document.createElement("div");
      overlay.className = "modal-overlay";
      overlay.id = "pdf-preview-modal";

      const modal = document.createElement("div");
      modal.className = "modal-content";
      const header = document.createElement("div");
      header.className = "modal-header";
      const heading = document.createElement("h4");
      heading.style.margin = "0";
      heading.textContent = title;
      const closeButton = document.createElement("button");
      closeButton.className = "btn btn-outline btn-sm";
      closeButton.textContent = "✕ Close";
      closeButton.addEventListener("click", closePdfPreview);
      header.append(heading, closeButton);

      const body = document.createElement("div");
      body.className = "modal-body";
      const frame = document.createElement("iframe");
      frame.src = activePdfUrl;
      frame.title = title;
      frame.width = "100%";
      frame.height = "100%";
      frame.style.border = "none";
      body.appendChild(frame);
      modal.append(header, body);
      overlay.appendChild(modal);

      document.body.appendChild(overlay);
      document.body.style.overflow = "hidden";
      overlay.addEventListener("click", event => {
        if (event.target === overlay) closePdfPreview();
      });
    } catch (error) {
      console.error("Document preview failed.", error);
      showToast("Could not load this document.", "error");
    }
  }

  function closePdfPreview() {
    const modal = document.getElementById("pdf-preview-modal");
    if (modal) modal.remove();
    if (activePdfUrl) {
      URL.revokeObjectURL(activePdfUrl);
      activePdfUrl = null;
    }
    document.body.style.overflow = "auto";
  }

  async function fetchNotifications() {
    try {
      const notes = await apiCall("/notifications");
      const badge = document.getElementById("notification-badge");
      const list = document.getElementById("notification-list");
      
      const unreadCount = notes.filter(n => !n.read).length;
      if (unreadCount > 0) {
        badge.style.display = "flex";
        badge.innerText = unreadCount;
      } else {
        badge.style.display = "none";
      }

      if (!list) return;
      if (notes.length === 0) {
        list.innerHTML = `<div style="padding: 20px; text-align: center; color: var(--text-muted); font-size: 12px;">No notifications yet</div>`;
        return;
      }

      list.innerHTML = notes.map(n => `
        <div class="notification-item ${n.read ? '' : 'unread'}" data-notification-id="${escapeHtml(n._id)}" data-notification-link="${escapeHtml(n.link || '')}">
          <div style="margin-bottom: 4px;">${escapeHtml(n.message)}</div>
          <div style="font-size: 10px; color: var(--text-muted);">${new Date(n.createdAt).toLocaleString()}</div>
        </div>
      `).join('');
      list.querySelectorAll("[data-notification-id]").forEach(item => {
        item.addEventListener("click", () => markAsRead(item.dataset.notificationId, item.dataset.notificationLink));
      });
    } catch (err) { console.error("Notes fetch error:", err); }
  }

  async function markAsRead(id, link) {
    try {
      await apiCall(`/notifications/${id}/read`, { method: 'PUT' });
      if (link) {
        const destination = new URL(link, window.location.origin);
        if (destination.origin !== window.location.origin) {
          throw new Error("Notification link must stay within this site.");
        }
        window.location.assign(destination.href);
      } else {
        fetchNotifications();
      }
    } catch (err) {
      showToast("Could not open this notification.", "error");
    }
  }

  async function clearNotifications(e) {
    e.stopPropagation();
    if (!confirm("Clear all alerts?")) return;
    try {
      await apiCall("/notifications", { method: 'DELETE' });
      fetchNotifications();
    } catch (err) {
      showToast("Could not clear notifications.", "error");
    }
  }
  
  function escapeHtml(str) {
    if (!str) return "";
    return String(str).replace(/[&<>"']/g, m => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[m]));
  }
  
  // Start the layout process
  document.addEventListener("DOMContentLoaded", () => {
    // If we have containers, load them; otherwise just init theme/info
    if (document.getElementById("header-container") || document.getElementById("sidebar-container")) {
      loadComponents();
    } else {
      loadUserInfo();
      setupNavigation();
      initTheme();
      const themeBtn = document.getElementById("theme-toggle");
      if (themeBtn) {
        themeBtn.addEventListener("click", toggleTheme);
      }
    }
  });
  
  function logout() {
    fetch(`${API_BASE_URL}/auth/logout`, {
      method: "POST",
      credentials: "same-origin"
    }).catch(error => {
      console.error("Logout request failed.", error);
    }).finally(() => {
      localStorage.removeItem("token");
      localStorage.removeItem("user");
      const isInsidePages = window.location.pathname.includes("/pages/");
      window.location.href = isInsidePages ? "../login.html" : "login.html";
    });
  }
  
  window.Layout = { showToast, openPdfPreview, closePdfPreview, fetchNotifications, markAsRead, clearNotifications };
  window.logout = logout;
})();