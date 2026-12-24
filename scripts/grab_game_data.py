import urllib.request
import zipfile
import os

URL = "https://archive.org/download/doomsday_buckrogers/DOOMSDAY.ZIP"
DEST_ZIP = "game_data/buck_rogers.zip"
EXTRACT_DIR = "game_data/unpacked"

print("Downloading original game files from Archive.org...")
os.makedirs("game_data", exist_ok=True)

try:
    req = urllib.request.Request(URL, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req) as resp, open(DEST_ZIP, "wb") as out:
        out.write(resp.read())
    print("Download complete. Unpacking...")
    with zipfile.ZipFile(DEST_ZIP, 'r') as zip_ref:
        zip_ref.extractall(EXTRACT_DIR)
    print(f"Game files extracted into {EXTRACT_DIR}")
except Exception as e:
    print(f"Extraction failed: {e}")
    print("Falling back to scanning game_data/ for local files...")
