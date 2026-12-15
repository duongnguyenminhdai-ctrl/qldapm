const assert = require("assert");
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const jwt = require("jsonwebtoken");

const backendRoot = path.resolve(__dirname, "..");

function collectJsFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectJsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      results.push(fullPath);
    }
  }
  return results;
}

// 1. Syntax check across server.js and all backend/src/**/*.js
const jsFiles = [
  path.join(backendRoot, "server.js"),
  ...collectJsFiles(path.join(backendRoot, "src")),
];
for (const file of jsFiles) {
  execFileSync(process.execPath, ["-c", file], { stdio: "pipe" });
}
console.log(`[Smoke] Syntax check passed for ${jsFiles.length} backend JS files.`);

// 2. Cloudinary asset ownership extraction
process.env.CLOUDINARY_CLOUD_NAME = "demo_cloud";
const { extractCloudinaryInfo } = require(path.join(backendRoot, "src/utils/roomCleanup"));
assert.deepStrictEqual(
  extractCloudinaryInfo(
    "https://res.cloudinary.com/demo_cloud/image/upload/v12345/virtual_study_room/test_pic.png"
  ),
  { resourceType: "image", publicId: "virtual_study_room/test_pic" }
);
assert.strictEqual(
  extractCloudinaryInfo(
    "https://res.cloudinary.com/other_tenant/image/upload/v1/virtual_study_room/pic.png"
  ),
  null
);
assert.strictEqual(
  extractCloudinaryInfo(
    "https://res.cloudinary.com/demo_cloud/image/upload/v1/other_folder/pic.png"
  ),
  null
);
assert.strictEqual(
  extractCloudinaryInfo("https://evil.example.com/image/upload/virtual_study_room/pic.png"),
  null
);

// 3. JWT secret resolution & tokenVersion claim
delete process.env.JWT_SECRET;
process.env.NODE_ENV = "test";
const { getJwtSecret, generateToken } = require(path.join(
  backendRoot,
  "src/middlewares/authMiddleware"
));
const secret = getJwtSecret();
assert(typeof secret === "string" && secret.length >= 32);
assert.notStrictEqual(secret, "virtual-study-room-secure-jwt-secret-key-32chars");

const token = generateToken("507f1f77bcf86cd799439011", 3);
const decoded = jwt.verify(token, secret, { algorithms: ["HS256"] });
assert.strictEqual(decoded.id, "507f1f77bcf86cd799439011");
assert.strictEqual(decoded.tv, 3);

// 4. Legacy /api/auth/register disabled (410)
const authController = require(path.join(backendRoot, "src/controllers/authController"));
let registerStatus = null;
let registerBody = null;
authController.register(
  {},
  {
    status: (code) => {
      registerStatus = code;
      return {
        json: (body) => {
          registerBody = body;
        },
      };
    },
  }
);
assert.strictEqual(registerStatus, 410);
assert.strictEqual(registerBody.code, "OTP_REGISTRATION_REQUIRED");

// 5. Streak monotonic maxStreak preservation
const { TITLE_MILESTONES } = require(path.join(backendRoot, "src/constants/titles"));
const {
  calculateStreakUpdate,
  resolveEffectiveMaxStreak,
  getVietnamDateString,
} = require(path.join(backendRoot, "src/utils/streakHelper"));
const streakMilestone = TITLE_MILESTONES.find((m) => m.category === "STREAK" && m.minStreak > 1);
assert(streakMilestone && streakMilestone.titles.length > 0);
assert.strictEqual(
  resolveEffectiveMaxStreak({
    streak: 1,
    maxStreak: 1,
    unlockedTitleIds: [streakMilestone.titles[0].id],
  }) >= streakMilestone.minStreak,
  true
);
const resetResult = calculateStreakUpdate({
  streak: 10,
  maxStreak: 10,
  lastActiveDate: "2020-01-01",
  unlockedTitleIds: [],
});
assert.strictEqual(resetResult.shouldUpdate, true);
assert.strictEqual(resetResult.streak, 1);
assert.strictEqual(resetResult.maxStreak, 10);
assert.strictEqual(resetResult.lastActiveDate, getVietnamDateString());

// 6. Module load check across routes, controllers, sockets, and seeder
const modulesToLoad = [
  "src/routes/index.js",
  "src/controllers/friend.controller.js",
  "src/controllers/room.controller.js",
  "src/controllers/upload.controller.js",
  "src/controllers/message.controller.js",
  "src/controllers/livekit.controller.js",
  "src/controllers/notification.controller.js",
  "src/controllers/admin.controller.js",
  "src/controllers/card.controller.js",
  "src/controllers/payment.controller.js",
  "src/controllers/title.controller.js",
  "src/sockets/index.js",
  "src/utils/seedAdmin.js",
];
for (const rel of modulesToLoad) {
  require(path.join(backendRoot, rel));
}

console.log("[Smoke] All backend smoke assertions passed.");
process.exit(0);
