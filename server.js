require("dotenv").config();
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const { v4: uuidv4 } = require("uuid");
/* ✅ MULTER STORAGE - ADD RIGHT HERE */
const uploadDir = path.join(__dirname,"public/uploads");
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadDir); // saves uploads in public/uploads
  },
  filename: function (req, file, cb) {
  const ext = path.extname(file.originalname);
  const uniqueName = `${uuidv4()}${ext}`;
  cb(null, uniqueName);
}
});
/* ✅ VIDEO THUMBNAIL GENERATOR */

function getVideoThumbnail(file){
  return "/video/" + file; // frontend will use <video>
}
// 🔥 CLOUDINARY
const cloudinary = require("cloudinary").v2;

const app = express();
app.use(express.static(path.join(__dirname, "public")));

// ✅ SECURITY + LIMITS (ADD HERE)
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});
app.disable("x-powered-by"); // 🔥 SECURITY + SPEED
const server = http.createServer(app);
// 🔥 SERVER STABILITY BOOST
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

const io = new Server(server,{
  transports:["websocket","polling"], // 🔥 FORCE WEBSOCKET (FASTER)
  allowEIO3:true, // 🔥 BACKWARD COMPAT
  perMessageDeflate:{
    threshold:1024 // 🔥 REDUCE CPU LOAD
  },
  cors: {
  origin: [
    "http://localhost:3000",
    "https://deans-live-karaoke-party-chat.onrender.com"
  ]
},
  pingTimeout:60000,
  pingInterval:25000,
  maxHttpBufferSize:1e7
});

/* SETTINGS */
let overlaySettings={
  fontSize:18,
  chatFontSize:18,
  overlayFontSize:18,
  fontColor:"#ffffff",
  pinColor:"#ffffff",
  spotlightColor:"#ffffff",
  overlayOpacity:0.75,
  bubbleRadius:20,
  width:35,
  opacity:0.75,
  imageSize:180,
  chatImageSize:180,
  overlayImageSize:180,
  avatarSize:40,
  overlayAvatarSize:40,
spotlightBg:"rgba(0,0,0,0.5)",
pinBg:"rgba(0,0,0,0.5)",
};

let messages=[];
let selfieWallEnabled=false;

/* 🔥 ADMIN CONTROL */
let performanceAccess = {
  allowDownload: true,
  allowBrowse: true
};

const typingUsers={};
const userLastMessage={};
const userLastReaction={};
const rateLimitMap = {};

/* FOLDERS */

const stickerDir = path.join(__dirname,"public/stickers");
const performanceDir = path.join(__dirname,"public/performances");
const verticalDir = path.join(__dirname, "public/vertical");
const mainDir = path.join(__dirname, "public/main");


/* ✅ SAFE FOLDER CREATION */
[uploadDir, stickerDir, performanceDir, verticalDir, mainDir].forEach(dir=>{
  if(!fs.existsSync(dir)) fs.mkdirSync(dir,{recursive:true});
});

/* STATIC */

app.use("/uploads",express.static(uploadDir));
app.use("/performances",express.static(performanceDir));
app.get("/health", (req,res)=>{
  res.status(200).send("OK");
});
app.get("/video/:file", (req, res) => {
const file = path.basename(req.params.file);

if (!file || file.length > 120) {
  return res.sendStatus(400);
}

   const possiblePaths = [
    path.join(performanceDir, file),
    path.join(verticalDir, file),
    path.join(mainDir, file)
  ];

  let filePath = null;

  for (const p of possiblePaths) {
    if (fs.existsSync(p)) {
      filePath = p;
      break;
    }
  }

  if (!filePath) return res.sendStatus(404);

  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;

  const ext = path.extname(filePath);
  const contentType = ext === ".mkv" ? "video/x-matroska" : "video/mp4";

  if (range) {
    const parts = range.replace(/bytes=/, "").split("-");
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;

    const chunkSize = (end - start) + 1;
    const fileStream = fs.createReadStream(filePath, { start, end });

    res.writeHead(206, {
      "Content-Range": `bytes ${start}-${end}/${fileSize}`,
      "Accept-Ranges": "bytes",
      "Content-Length": chunkSize,
      "Content-Type": contentType
    });

    fileStream.pipe(res);

  } else {
    res.writeHead(200, {
      "Content-Length": fileSize,
      "Content-Type": contentType
    });

    fs.createReadStream(filePath).pipe(res);
  }
});
/* ROUTES */
app.get("/",(req,res)=>res.sendFile(path.join(__dirname,"public/chat.html")));
app.get("/control",(req,res)=>res.sendFile(path.join(__dirname,"public/control.html")));
app.get("/overlay",(req,res)=>res.sendFile(path.join(__dirname,"public/overlay.html")));

/* STICKERS */
app.get("/stickers",(req,res)=>{
  fs.readdir(stickerDir,(err,files)=>{
    if(err) return res.json([]);
    res.json(files.filter(f=>/\.(png|jpg|jpeg|gif|webp)$/i.test(f)));
  });
});


const upload=multer({
  storage,
  limits:{fileSize:100*1024*1024} // 🔥 100MB videos
});

// 🔥 VIDEO UPLOAD (CLOUDINARY)
app.post("/upload-video", upload.single("video"), async (req,res)=>{
  if(!req.file) return res.status(400).json({error:"No video"});

  try{
    const filePath = req.file.path;

    const result = await cloudinary.uploader.upload(filePath,{
      resource_type: "video",
      folder: "karaoke_videos"
    });

// ✅ SAFE DELETE LOCAL FILE
if (fs.existsSync(filePath)) {
  fs.unlinkSync(filePath);
}    

    return res.json({
      videoUrl: result.secure_url,
      thumbnail: `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/video/upload/so_2/${result.public_id}.jpg`
    });

  }catch(err){
    console.error("Video upload error:",err);
    return res.status(500).json({error:"Upload failed"});
  }
});
app.post("/upload",upload.single("image"),async (req,res)=>{
  if(!req.file) return res.status(400).json({error:"No file"});

  try{

    // 🔥 LOCAL FILE PATH
    const filePath = req.file.path;

    // 🔥 UPLOAD TO CLOUDINARY
    const result = await cloudinary.uploader.upload(filePath,{
      folder:"karaoke_uploads"
    });

    // 🔥 DELETE LOCAL FILE AFTER UPLOAD (SAVES SPACE)
    fs.unlink(filePath, (err) => {
  if (err) console.log("Delete failed:", err.message);
});

    // 🔥 RETURN CDN URL
    return res.json({imageUrl: result.secure_url});

  }catch(err){
    console.error("Cloudinary error:",err);

    // 🔥 FALLBACK TO LOCAL (NO BREAK)
    return res.status(500).json({ error: "Upload failed" });
  }
});

/* 🔥 OBS FOLDERS (LOCAL ONLY SAFE CHECK) */




/* 🔥 LIST FILES */
app.get("/list-performances",(req,res)=>{
  if(!performanceAccess.allowBrowse) return res.json([]);

  try{
    let files=[];

    const collectFiles = (dir, route)=>{
      if(fs.existsSync(dir)){
        return fs.readdirSync(dir)
          .filter(f=>/\.(mp4|mkv)$/i.test(f))
          .map(f=>{
  const fullPath = path.join(dir,f);

  return {
    name: f,
    path: "/video/" + f,
    thumbnail: null, // 🔥 ADD THIS
    time: fs.statSync(fullPath).ctime.toISOString()
  };
});
      }
      return [];
    };

    files = [
      ...collectFiles(verticalDir,"/vertical"),
      ...collectFiles(mainDir,"/main"),
      ...collectFiles(performanceDir,"/performances")
    ];

    files.sort((a,b)=>new Date(b.time) - new Date(a.time));

    res.json(files);

  }catch(e){
    console.error(e);
    res.json([]);
  }
});

/* SOCKET */
io.on("connection",(socket)=>{
socket.on("error", (err) => {
  console.log("Socket error:", err);
});

socket.on("disconnecting",()=>{});

  socket.emit("message history",messages);
  socket.emit("settings update",overlaySettings);
// 🔥 ENSURE CLIENT ALWAYS SYNCED AFTER CONNECT
setTimeout(()=>{
  socket.emit("settings update",overlaySettings);
},100);
socket.on("request settings",()=>{
  socket.emit("settings update",overlaySettings);
});
  socket.emit("selfie wall",selfieWallEnabled?"on":"off");
  socket.emit("performance access",performanceAccess);
socket.on("join", (name) => {
  if (!name) return;

  socket.username = name;

  // DO NOT mark as typing on join
  delete typingUsers[socket.id];

  io.emit("typing users", Object.values(typingUsers));
});

  socket.on("performance access update",(data)=>{
  performanceAccess = {...performanceAccess,...data};

  // 🔥 FORCE SYNC
  io.sockets.emit("performance access",performanceAccess);
});

  socket.on("chat message", (data) => {

  const now = Date.now();

  if (!rateLimitMap[socket.id]) {
    rateLimitMap[socket.id] = { last: 0 };
  }

  if (now - rateLimitMap[socket.id].last < 800) return;

  rateLimitMap[socket.id].last = now;

  messages.push(data);

  const MAX_MESSAGES = 150;

  if (messages.length > MAX_MESSAGES) {
    messages = messages.slice(-MAX_MESSAGES);
  }

  io.emit("chat message", data);
});

  socket.on("typing",(name)=>{
    typingUsers[socket.id]=name;
    io.emit("typing users",Object.values(typingUsers));
  });

  socket.on("stop typing",()=>{
    delete typingUsers[socket.id];
    io.emit("typing users",Object.values(typingUsers));
  });

  socket.on("reaction",(emoji)=>{
    const now=Date.now();
    if(userLastReaction[socket.id] && now-userLastReaction[socket.id]<400) return;
    userLastReaction[socket.id]=now;
    io.emit("reaction",emoji);
  });

  socket.on("spotlight singer",(n)=>io.emit("spotlight singer",n));
  socket.on("spotlight timed",(d)=>io.emit("spotlight timed",d));
  socket.on("clear spotlight",()=>io.emit("clear spotlight"));
  socket.on("pin message",(m)=>{if(m) io.emit("pin message",m);});
// 🔥 FIX: CLEAR CHAT
socket.on("clear chat",()=>{
  messages = [];
  io.emit("clear chat");
});
  socket.on("clear pin",()=>io.emit("clear pin"));
// 🔥 FIX: FORWARD OVERLAY POSITION CONTROLS
socket.on("overlay layout",(layout)=>{
// 🔥 FORCE IMMEDIATE FLUSH (REALTIME SYNC FIX)
socket.broadcast.emit("overlay layout", layout);
  io.emit("overlay layout", layout);
});
  socket.on("settings update",(s)=>{
  overlaySettings={...overlaySettings,...s};

  // 🔥 FORCE SEND TO ALL CLIENTS RELIABLY
  io.sockets.emit("settings update",overlaySettings);
});

  socket.on("disconnect",()=>{
    delete typingUsers[socket.id];
    delete userLastMessage[socket.id];
    delete userLastReaction[socket.id];
    io.emit("typing users",Object.values(typingUsers));
  });

});

const PORT = process.env.PORT || 3000;

server.listen(PORT, ()=>{
  console.log("Server running on port " + PORT);
});
process.on("uncaughtException", (err) => {
  console.log("UNCAUGHT:", err);
});

process.on("unhandledRejection", (err) => {
  console.log("UNHANDLED:", err);
});