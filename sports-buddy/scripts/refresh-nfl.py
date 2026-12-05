"""Download the public NFL CSV and transactionally refresh local app artifacts."""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import sys
import tempfile
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from apps.nfl.model import build, winner

SOURCE = build.SOURCE_URL
MAX_BYTES = 10_000_000


def main() -> None:
    with tempfile.TemporaryDirectory(prefix="nfl-source-") as directory:
        source = Path(directory) / "games.csv"
        provenance = Path(directory) / "source-meta.json"
        with urlopen(Request(SOURCE, headers={"User-Agent": "SportsBuddy-local-results/1.0"}), timeout=30) as response:
            raw = response.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES or not raw.startswith(b"game_id,"):
            raise ValueError("Public NFL source returned an unexpected CSV; previous files are intact.")
        fetched_at = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        checksum = hashlib.sha256(raw).hexdigest()
        source.write_bytes(raw)
        provenance.write_text(json.dumps({"sourceUrl": SOURCE, "fetchedAt": fetched_at,
            "sha256": checksum}, indent=2) + "\n", encoding="utf-8")
        payload = winner.refresh_transaction(ROOT, source_path=source, provenance_path=provenance,
            now=datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"))
    print(f"NFL winner data refreshed through {payload['meta']['dataThrough']} ({payload['meta']['selectedModel']}).")
    print("Review generated artifacts before merging the update pull request.")


if __name__ == "__main__":
    main()
