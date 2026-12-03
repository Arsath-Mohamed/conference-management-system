function setAuthMessage(message, type = "error") {
  const messageElement = document.getElementById("auth-message");
  if (!messageElement) {
    console.error("Authentication message container is missing.");
    return;
  }

  messageElement.textContent = message;
  messageElement.hidden = false;
  messageElement.classList.toggle("auth-message-error", type === "error");
  messageElement.classList.toggle("auth-message-success", type === "success");
  messageElement.setAttribute("role", type === "success" ? "status" : "alert");
  messageElement.setAttribute("aria-live", type === "success" ? "polite" : "assertive");
}

function clearAuthMessage() {
  const messageElement = document.getElementById("auth-message");
  if (!messageElement) {
    console.error("Authentication message container is missing.");
    return;
  }

  messageElement.textContent = "";
  messageElement.hidden = true;
  messageElement.classList.remove("auth-message-error", "auth-message-success");
}

async function login() {
  clearAuthMessage();
  const email = document.getElementById("email").value;
  const password = document.getElementById("password").value;

  try {
    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, roleGroup: "user" })
    });

    const json = await response.json();
    if (!response.ok || !json.success) {
      setAuthMessage(json.message || "Login failed.");
      return;
    }

    const data = json.data;
    localStorage.removeItem("token");
    localStorage.setItem("user", JSON.stringify(data.user));
    window.location.href = "pages/dashboard.html";
  } catch (error) {
    console.error("Login error:", error);
    setAuthMessage("Server error. Please try again.");
  }
}

async function adminLogin() {
  clearAuthMessage();
  const email = document.getElementById("email").value;
  const password = document.getElementById("password").value;
  const submitBtn = document.getElementById("login-btn-text");

  try {
    if (submitBtn) submitBtn.innerText = "Verifying admin...";
    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, roleGroup: "admin" })
    });

    const json = await response.json();
    if (!response.ok || !json.success) {
      setAuthMessage(json.message || "Login failed.");
      if (submitBtn) submitBtn.innerText = "Sign in to Dashboard";
      return;
    }

    const data = json.data;
    if (data.user.role !== "admin" && data.user.role !== "chair") {
      setAuthMessage("You are not authorized for the Admin Portal.");
      if (submitBtn) submitBtn.innerText = "Sign in to Dashboard";
      return;
    }

    localStorage.removeItem("token");
    localStorage.setItem("user", JSON.stringify(data.user));
    window.location.href = "pages/dashboard.html";
  } catch (error) {
    console.error("Admin Login error:", error);
    setAuthMessage("Server error. Please try again.");
    if (submitBtn) submitBtn.innerText = "Sign in to Dashboard";
  }
}

async function register() {
  clearAuthMessage();
  const name = document.getElementById("name").value;
  const email = document.getElementById("email").value;
  const password = document.getElementById("password").value;
  const role = document.getElementById("role").value;

  if (!name || !email || !password) {
    setAuthMessage("Please fill in all fields.");
    return;
  }

  try {
    const response = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, password, role })
    });

    const json = await response.json();
    if (!response.ok || !json.success) {
      setAuthMessage(json.message || "Registration failed.");
      return;
    }

    setAuthMessage("Registration successful. Redirecting to sign in...", "success");
    window.setTimeout(() => {
      window.location.href = "login.html?registered=1";
    }, 900);
  } catch (error) {
    console.error("Register error:", error);
    setAuthMessage("Server error. Please try again.");
  }
}

function togglePassword() {
  const pass = document.getElementById("password");
  const btn = event.target;
  if (pass.type === "password") {
    pass.type = "text";
    btn.textContent = "Hide";
  } else {
    pass.type = "password";
    btn.textContent = "Show";
  }
}

if (new URLSearchParams(window.location.search).get("registered") === "1") {
  setAuthMessage("Your account is ready. Sign in to continue.", "success");
}
