"""
Who may call this backend, and how often.

Only the website's own server may use it: every request except /health must
carry the private token (NOVA_API_TOKEN) as "Authorization: Bearer <token>".
Without a configured token nothing is served: it fails closed.

Rate limits are kept in memory: they reset on restart and are not shared
between worker processes, so run one worker. The website's server sends
X-Nova-Visitor, a one-way hash of the visitor's network address; it is only
trusted because the caller has already proved it holds the token.
"""

import hmac
import os
import re
import time
from collections import OrderedDict, deque
from threading import Lock

MIN_TOKEN_LENGTH = 32
VISITOR = re.compile(r"[a-f0-9]{32}")

# (requests, seconds). "visitor" applies to each visitor, "all" to everyone
# together, which holds even if a visitor manages to change their address.
# 15 enquiries a minute keeps within Google's own limit for reading the sheet
# (about 60 a minute; each enquiry makes 3 or 4 reads).
LIMITS = {
    "chat": {"visitor": [(10, 60), (100, 3600)], "all": [(30, 60)]},
    "leads": {"visitor": [(10, 600)], "all": [(15, 60), (200, 3600)]},
}
MAX_VISITORS = 5000  # tracked at once, oldest forgotten first


def token_state(authorization: str | None) -> str:
    """'ok', 'denied', or 'unconfigured' when no usable token is set."""
    expected = (os.getenv("NOVA_API_TOKEN") or "").strip()
    if len(expected) < MIN_TOKEN_LENGTH:
        return "unconfigured"
    scheme, _, given = (authorization or "").partition(" ")
    if scheme.lower() != "bearer":
        return "denied"
    # Compared as bytes in constant time; works for any characters sent.
    same = hmac.compare_digest(given.strip().encode(), expected.encode())
    return "ok" if same else "denied"


class RateLimiter:
    """Sliding windows per key. A refused request is not counted."""

    def __init__(self, limits: dict, clock=time.monotonic):
        self.limits = limits
        self.clock = clock
        self._hits: "OrderedDict[str, deque]" = OrderedDict()
        self._lock = Lock()

    def clear(self) -> None:
        with self._lock:
            self._hits.clear()

    def check(self, action: str, visitor: str | None) -> int:
        """Count one request. 0 when allowed, else seconds to wait."""
        rules = self.limits[action]
        # Without a valid visitor id, only the limit for everyone applies.
        keys = [(f"{action}:all", rules["all"])]
        if visitor and VISITOR.fullmatch(visitor):
            keys.append((f"{action}:{visitor}", rules["visitor"]))

        now = self.clock()
        with self._lock:
            wait = 0.0
            for key, windows in keys:
                hits = self._hits.get(key)
                if not hits:
                    continue
                longest = max(seconds for _, seconds in windows)
                while hits and now - hits[0] >= longest:
                    hits.popleft()
                for allowed, seconds in windows:
                    if len(hits) >= allowed and now - hits[-allowed] < seconds:
                        wait = max(wait, seconds - (now - hits[-allowed]))
            if wait > 0:
                return int(wait) + 1
            for key, _ in reversed(keys):  # "all" last, so never the oldest
                self._hits.setdefault(key, deque()).append(now)
                self._hits.move_to_end(key)
            while len(self._hits) > MAX_VISITORS:
                # Never forget a limit for everyone, however quiet it has been.
                oldest = next(k for k in self._hits if not k.endswith(":all"))
                del self._hits[oldest]
            return 0


limiter = RateLimiter(LIMITS)
