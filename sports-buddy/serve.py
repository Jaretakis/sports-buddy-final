"""Serve Sports Buddy on loopback, with an optional live local NFL news digest."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent
NEWS_ROUTE = '/apps/nfl/data/news-insights.json'
LIVE_NEWS_CANDIDATES = tuple(
    parent / 'nfl-buddy-local' / 'data' / 'news-insights.json'
    for parent in (ROOT.parent, ROOT.parent.parent)
)
PUBLIC_DIRS = {'src', 'data', 'apps'}


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        super().end_headers()

    def send_head(self):
        path = unquote(urlsplit(self.path).path)
        parts = Path(path).parts
        # Never expose Git, dependencies, environment files or adjacent projects.
        if '..' in parts or any(part.startswith('.') for part in parts if part != '/'):
            self.send_error(404)
            return None
        live_news = next((candidate for candidate in LIVE_NEWS_CANDIDATES if candidate.is_file()), None) if path == NEWS_ROUTE else None
        if live_news is not None:
            try:
                stream = live_news.open('rb')
            except OSError:
                pass  # A standalone clone keeps working from its checked-in snapshot.
            else:
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(live_news.stat().st_size))
                self.send_header('X-Sports-Buddy-News', 'local-weekly-feed')
                self.end_headers()
                return stream
        relative = path.lstrip('/') or 'index.html'
        target = (ROOT / relative).resolve()
        if ROOT not in target.parents or (relative != 'index.html' and parts[1] not in PUBLIC_DIRS):
            self.send_error(404)
            return None
        if target.is_dir():
            target = target / 'index.html'
            if not target.is_file():
                self.send_error(404)
                return None
        return super().send_head()


if __name__ == '__main__':
    server = ThreadingHTTPServer(('127.0.0.1', 5190), partial(Handler, directory=str(ROOT)))
    print('Sports Buddy: http://127.0.0.1:5190/', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
