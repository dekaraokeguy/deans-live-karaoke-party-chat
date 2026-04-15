require("dotenv").config();
const fs = require("fs");
const path = require("path");
const cloudinary = require("cloudinary").v2;

// =====================
// CLOUDINARY CONFIG
// =====================
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

// =====================
// OBS FOLDER (CHANGE THIS)
// =====================
const OBS_FOLDER = "C:/OBS_RECORDINGS"; // <-- CHANGE THIS

// Track already uploaded files
const uploaded = new Set();

console.log("🎥 OBS Auto-Uploader Running...");

// =====================
// WATCH FOLDER
// =====================
fs.watch(OBS_FOLDER, async (eventType, filename) => {
  if (!filename) return;

  const filePath = path.join(OBS_FOLDER, filename);

  // Only video files
  if (!filename.match(/\.(mp4|mkv|mov)$/)) return;

  // Avoid double uploads
  if (uploaded.has(filename)) return;

  // Wait a few seconds (OBS finalizing file)
  setTimeout(async () => {
    try {
      if (!fs.existsSync(filePath)) return;

      console.log("⬆ Uploading:", filename);

      const result = await cloudinary.uploader.upload(filePath, {
        resource_type: "video",
        folder: "karaoke_performances"
      });

      console.log("✅ Uploaded:", result.secure_url);

      uploaded.add(filename);

      // OPTIONAL: delete local file after upload
      // fs.unlinkSync(filePath);

    } catch (err) {
      console.error("❌ Upload failed:", err.message);
    }
  }, 5000);
});