#!/bin/bash
set -e

echo "=== INITIALIZING BUCK ROGERS REMAKE PROJECT ==="

# 1. Create directory structure
mkdir -p .vault/chrome-flow-profile game_data reference/ticokh reference/brctd-port scripts src/engine src/render src/audio src/ui src/cutscenes public/hd_assets/cutscenes public/hd_assets/audio

# 2. Write package.json
cat << 'EOF' > package.json
{
  "name": "buck-rogers-countdown-to-doomsday-remake",
  "version": "1.0.0",
  "private": true,
  "scripts": {
    "dev": "vite",
    "build": "tsc && vite build",
    "preview": "vite preview",
    "setup:game": "python3 scripts/grab_game_data.py",
    "setup:parse": "python3 scripts/parse_dax.py",
    "flow:login": "playwright codegen --save-storage=.vault/chrome-flow-profile labs.google/fx/tools/flow",
    "flow:generate": "ts-node scripts/flow_worker.ts"
  },
  "dependencies": {
    "pixi.js": "^8.0.0",
    "tone": "^14.7.77"
  },
  "devDependencies": {
    "typescript": "^5.0.0",
    "vite": "^5.0.0",
    "playwright": "^1.40.0",
    "ts-node": "^10.9.1",
    "@types/node": "^20.0.0"
  }
}
EOF

# 3. Create grab_game_data.py script
cat << 'EOF' > scripts/grab_game_data.py
import urllib.request
import zipfile
import os

URL = "https://archive.org/download/buck-rogers-countdown-to-doomsday/buck-rogers-countdown-to-doomsday.zip"
DEST_ZIP = "game_data/buck_rogers.zip"
EXTRACT_DIR = "game_data/unpacked"

print("Downloading original game files from Archive.org...")
os.makedirs("game_data", exist_ok=True)

try:
    urllib.request.urlretrieve(URL, DEST_ZIP)
    print("Download complete. Unpacking...")
    with zipfile.ZipFile(DEST_ZIP, 'r') as zip_ref:
        zip_ref.extractall(EXTRACT_DIR)
    print(f"Game files extracted into {EXTRACT_DIR}")
except Exception as e:
    print(f"Extraction failed: {e}")
    print("Falling back to scanning game_data/ for local files...")
EOF

# 4. Initialize reference repositories
echo "Cloning reference repos for rule extraction..."
git clone https://github.com/TiCoKH/buck-rogers-countdown-to-doomsday.git reference/ticokh || true
git clone https://github.com/abnotus/brctd-port.git reference/brctd-port || true

# 5. Install Node packages
npm install

echo "=== BOOTSTRAP COMPLETE ==="
echo "Next steps:"
echo "1. Run 'npm run setup:game' to fetch the DOS game files."
echo "2. Run 'npm run flow:login' to authenticate Playwright for Google Flow."

