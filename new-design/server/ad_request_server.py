#!/usr/bin/env python3
"""Local-only ASNsearch advertising enquiry endpoint."""
import json, os, re, time, subprocess, tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Lock

KEY = os.environ.get('RESEND_API_KEY', '')
SENDER = os.environ.get('RESEND_FROM', 'ASNsearch <advertising@asnsearch.com>')
RECIPIENT = 'connect@asnads.com'
FIELDS = {'name': 100, 'email': 150, 'company': 150, 'website': 250, 'profile': 100, 'country': 100, 'agency': 150, 'target': 200, 'regulator': 200, 'campaign': 1500}
REQUIRED = ('name', 'email', 'company', 'profile', 'country', 'target', 'campaign')
requests = []
lock = Lock()

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass
    def respond(self, status, msg):
        body = json.dumps({'message': msg}).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def do_POST(self):
        if self.path != '/api/advertising-request':
            return self.respond(404, 'Not found.')
        if self.headers.get('Origin') not in ('https://asnsearch.com', 'https://www.asnsearch.com'):
            return self.respond(403, 'Invalid request origin.')
        if self.headers.get_content_type() != 'application/json':
            return self.respond(415, 'Invalid request format.')
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length <= 8192:
                raise ValueError()
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict) or any(not isinstance(data.get(k, ''), str) or len(data.get(k, '')) > v for k, v in FIELDS.items()):
                raise ValueError()
            data = {k: data.get(k, '').strip() for k in FIELDS}
            if any(not data[k] for k in REQUIRED) or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', data['email']):
                raise ValueError()
        except (ValueError, TypeError, json.JSONDecodeError):
            return self.respond(400, 'Please check the required fields.')
        if not KEY:
            return self.respond(503, 'Enquiries are temporarily unavailable. Please email connect@asnads.com.')
        now = time.monotonic()
        with lock:
            requests[:] = [t for t in requests if now - t < 3600]
            if len(requests) >= 30:
                return self.respond(429, 'Please try again later or email connect@asnads.com.')
            requests.append(now)
        text = '\n'.join(f'{k}: {v or "Not provided"}' for k, v in data.items())
        payload = json.dumps({'from': SENDER, 'to': [RECIPIENT], 'reply_to': data['email'], 'subject': 'ASNsearch advertising enquiry', 'text': text}).encode()
        try:
            with tempfile.TemporaryFile() as datafile:
                datafile.write(payload)
                datafile.seek(0)
                config = 'header = '+json.dumps('Authorization: Bearer '+KEY)+'\nheader = "Content-Type: application/json"\n'
                result = subprocess.run(['curl', '--silent', '--show-error', '--max-time', '10', '--output', '/dev/null', '--write-out', '%{http_code}', '--config', '-', '--data-binary', '@/proc/self/fd/'+str(datafile.fileno()), 'https://api.resend.com/emails'], input=config, text=True, capture_output=True, timeout=12, pass_fds=(datafile.fileno(),))
                if result.returncode != 0 or result.stdout != '200':
                    raise ValueError()
        except (OSError, subprocess.TimeoutExpired, ValueError):
            return self.respond(502, 'Could not send your enquiry. Please try again or email connect@asnads.com.')
        self.respond(200, 'Your enquiry was sent. We will contact you shortly.')

if __name__ == '__main__':
    ThreadingHTTPServer(('127.0.0.1', 18742), Handler).serve_forever()
