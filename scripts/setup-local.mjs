import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { mkdir, unlink } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { execFileSync } from "node:child_process";

async function install(name, url, expected) {
  const folder = ".local/" + name,
    archive = folder + ".archive";
  if (existsSync(folder + "/ready")) return;
  await mkdir(folder, { recursive: true });
  console.log("Downloading " + name);
  const response = await globalThis.fetch(url);
  if (!response.ok) throw Error("Download failed " + response.status);
  await pipeline(response.body, createWriteStream(archive));
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(archive)) hash.update(chunk);
  if (hash.digest("hex") !== expected)
    throw Error("Incorrect checksum for " + name);
  execFileSync(
    "tar",
    ["-xf", archive, "-C", folder, "--strip-components", "1"],
    { windowsHide: true },
  );
  await unlink(archive);
  await mkdir(folder + "/ready");
}
if (process.platform === "win32" && process.arch === "x64") {
  await install(
    "redis-7.4.11",
    "https://github.com/redis-windows/redis-windows/releases/download/7.4.11/Redis-7.4.11-Windows-x64-msys2.zip",
    "ec629971d76756dd040204297f1a92f43848e7a5f4862d39426beeafcca2a2a9",
  );
  execFileSync(
    "wsl.exe",
    [
      "-d",
      "Ubuntu",
      "--exec",
      "bash",
      "-c",
      `
    set -eu
    mkdir -p ~/.local/share/marketbridge/mongo-8.0.40
    cd ~/.local/share/marketbridge/mongo-8.0.40
    if ! test -x bin/mongod; then
      curl --retry 3 -fsSL https://fastdl.mongodb.org/linux/mongodb-linux-x86_64-ubuntu2404-8.0.40.tgz -o mongo.tgz
      echo edaa3ca6b02ee9f48b980fbd435b463701dc24a881bd071739241d4aadafa9fa mongo.tgz | sha256sum -c -
      tar -xzf mongo.tgz --strip-components=1
      unlink mongo.tgz
    fi
  `,
    ],
    { stdio: "inherit", windowsHide: true },
  );
} else if (process.platform === "linux" && process.arch === "x64") {
  await install(
    "mongo-8.0.40",
    "https://fastdl.mongodb.org/linux/mongodb-linux-x86_64-ubuntu2404-8.0.40.tgz",
    "edaa3ca6b02ee9f48b980fbd435b463701dc24a881bd071739241d4aadafa9fa",
  );
}
if (!existsSync(".env")) await import("./secrets.mjs");
