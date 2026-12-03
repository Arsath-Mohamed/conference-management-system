const statusElement = document.getElementById("workspace-status");

async function updateWorkspaceStatus() {
  try {
    const response = await fetch("/api/health");
    if (!response.ok) {
      throw new Error(`Workspace status request failed (${response.status}).`);
    }

    const result = await response.json();
    const connected = result.data && result.data.database === "connected";
    statusElement.dataset.state = connected ? "ready" : "preview";
    statusElement.lastElementChild.textContent = connected
      ? "Workspace services connected"
      : "Preview mode · connect a database to enable live workflows";
  } catch (error) {
    statusElement.dataset.state = "error";
    statusElement.lastElementChild.textContent = "Workspace status is currently unavailable";
    console.error("Could not check workspace status:", error);
  }
}

updateWorkspaceStatus();
