const fs = require("fs/promises");
const path = require("path");

const uploadsDirectory = path.join(__dirname, "..", "..", "uploads");

async function removeUpload(filename) {
  if (!filename) return;

  const filePath = path.join(uploadsDirectory, path.basename(filename));
  try {
    await fs.unlink(filePath);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

module.exports = { uploadsDirectory, removeUpload };
